/**
 * Session reports matrix + batch actions (F-12 / FL-13).
 *
 * Matrix: `GET /api/sessions/:sid/reports` (full array — the ops matrix is
 * not paged), refetched on every event that can change a cell
 * (`report-link/assessment/narrative/mission-pick/photo.changed`). Passing
 * `stid` scopes the matrix to one topic (the participant table); the row
 * action opens the focused single-child report page. Group filter (REQ7):
 * `useSessionDetail` powers the Select — choosing a group narrows the matrix
 * to that group's members (`child_id` membership).
 *
 * Toolbar: one Actions menu holds every batch operation — Send, AI (narrative
 * / mission picks), and Revoke Link (gallery / report). Re-sending a failure
 * means re-selecting its row and choosing Send again: there is no retry button.
 *
 * Send: pick rows → client chunks ≤10 per request → sequential `POST
 * /api/sessions/:sid/batch-send` (server jitters 3–10 s between sends); each
 * response merges per-item `{session_topic_id, child_id, status, code?}` into
 * the results list (SENT/FAILED + translated code). An item set that never got
 * a per-item response (whole-chunk envelope failure / crash) replays under its
 * ORIGINAL idempotency key (06§3 same-key replay — the key is held per item
 * set, sessionStorage-persisted for crash survival), while never-posted item
 * sets mint fresh keys.
 *
 * AI: batch operations over all selected rows; the server owns rate limiting.
 * Revoke: parallel per-token POSTs to the existing internal revoke endpoint,
 * enabled only when EVERY selected row carries that link kind.
 *
 * WA_FAILED rows expose the copy-URL fallback straight from the matrix.
 * REPORT_INCOMPLETE arrives per item and never blocks the other items.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, App as AntApp, Button, Card, Flex, Select, Space, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import {
  CopyOutlined,
  EditOutlined,
  FileTextOutlined,
  LinkOutlined,
  RobotOutlined,
  SendOutlined,
  StopOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import ActionsMenu, { type ActionsMenuItem } from '../../components/ActionsMenu/ActionsMenu'
import {
  batchGenerateNarrative,
  batchRevokeLinks,
  batchSuggestMissions,
  tokenFromUrl,
  type BatchActionItemResult,
} from '../../lib/batch-actions'
import { api, errorCode } from '../../lib/api'
import { useFeedback } from '../../lib/feedback'
import { useEventRefetch } from '../../lib/list'
import DataTable from '../../components/DataTable'
import EmptyState from '../../components/EmptyState'
import { RowAction, RowActions } from '../../components/RowActions'
import StatusPill from '../../components/StatusPill'
import { useSessionDetail } from '../sessions/shared'
import { copyText, type ReportsRow } from '../../lib/session-contracts'
import './reports-panels-touch.css'

const CHUNK_SIZE = 10

type ItemStatus = 'SENT' | 'FAILED' | 'GENERATED' | 'SUGGESTED' | 'REVOKED'
type ActionKind = 'send' | 'ai' | 'revoke'

interface ItemResult {
  status: ItemStatus
  code?: string
  /** Keeps the send-only summary banner honest after AI / revoke results. */
  kind?: ActionKind
}

interface BatchItem {
  child_id: number
  session_topic_id: number
}

function resultKey(item: BatchItem): string {
  return `${item.child_id}:${item.session_topic_id}`
}

/** sessionStorage prefix for the pending per-chunk idem map (06§3 crash survival). */
const IDEM_STORE_PREFIX = 'kv-batch-idem:'

/** Persist the pending (never-completed) chunk keys; an unusable store degrades to fresh keys. */
function persistIdemMap(sid: string, map: Map<string, string>): void {
  try {
    sessionStorage.setItem(IDEM_STORE_PREFIX + sid, JSON.stringify([...map]))
  } catch {
    // Storage unavailable/full → the next run mints fresh keys (old behavior).
  }
}

export default function BatchSendPanel({ sid, stid }: { sid: string; stid?: number }) {
  const { t } = useTranslation('session')
  const { t: tc } = useTranslation('common')
  const { message } = AntApp.useApp()
  const feedback = useFeedback()
  const navigate = useNavigate()
  const [rows, setRows] = useState<ReportsRow[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  /**
   * Deterministic settle flag for the DataTable's `loading` prop: set exactly
   * once the request completes (success OR failure), so the skeleton never
   * outlives the request. `rows === null` below stays the sentinel for "no
   * successful fetch yet" (it drives the pre-card error alert).
   */
  const [settled, setSettled] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  /** REQ7: the group filter — `null` shows every row. */
  const [groupId, setGroupId] = useState<number | null>(null)
  const { detail } = useSessionDetail(sid)
  const [results, setResults] = useState<Record<string, ItemResult>>({})
  const [busy, setBusy] = useState(false)
  const [chunkError, setChunkError] = useState<unknown>(null)
  /** Pending per-chunk idem keys (item sets with NO per-item response yet). */
  const idemMapRef = useRef<Map<string, string> | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await api.get<ReportsRow[]>(`/api/sessions/${sid}/reports`)
      // Normalize empty/`null` payloads to [] — the skeleton unmounts and the
      // DataTable renders its empty state instead of loading forever.
      setRows(Array.isArray(data) ? data : [])
      setError(null)
    } catch (failure: unknown) {
      setError(failure)
    } finally {
      setSettled(true)
    }
  }, [sid])

  useEffect(() => {
    setRows(null)
    setSettled(false)
    void load()
  }, [load])

  // 06§3: pending chunk keys survive a reload (crash survival); a corrupt or
  // missing store starts empty → fresh keys (old behavior).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(IDEM_STORE_PREFIX + sid)
      const entries: [string, string][] = raw === null ? [] : JSON.parse(raw)
      idemMapRef.current = new Map(entries)
    } catch {
      idemMapRef.current = new Map()
    }
  }, [sid])

  useEventRefetch(
    ['report-link.changed', 'assessment.changed', 'narrative.changed', 'mission-pick.changed', 'photo.changed'],
    load,
  )

  const rowKey = (row: ReportsRow) => `${row.child_id}:${row.session_topic_id}`

  const groups = detail?.groups ?? []
  const selectedGroup = groups.find((group) => group.gid === groupId)
  /** FAS reduced foreign groups expose no members, so selecting one keeps all rows. */
  const memberIds = selectedGroup?.members
    ? new Set(selectedGroup.members.map((member) => member.child_id))
    : null
  /** One topic (participant page) narrows the matrix before the group filter. */
  const topicRows =
    stid === undefined ? (rows ?? []) : (rows ?? []).filter((row) => row.session_topic_id === stid)
  /** The matrix rows the panel operates on: topic + group filter + raw matrix. */
  const displayedRows = memberIds ? topicRows.filter((row) => memberIds.has(row.child_id)) : topicRows
  // Actions follow the FULL selection, not just rows visible under the group
  // filter — the toolbar count and the acted-on set must agree.
  const selectedRows = (rows ?? []).filter((row) => selectedKeys.includes(rowKey(row)))

  const sendItems = async (items: BatchItem[]) => {
    setBusy(true)
    setChunkError(null)
    let sent = 0
    let failed = 0
    try {
      for (let index = 0; index < items.length; index += CHUNK_SIZE) {
        const chunk = items.slice(index, index + CHUNK_SIZE)
        // 06§3 same-key replay: an item set that never got a per-item response
        // (whole-chunk failure / crash) re-posts under its ORIGINAL key — the
        // server replays or re-executes instead of double-sending; only NEW
        // item sets mint fresh keys. Identity = the set's sorted items.
        const canonical = chunk.map(resultKey).sort().join('|')
        const idemMap = idemMapRef.current ?? (idemMapRef.current = new Map())
        let idemKey = idemMap.get(canonical)
        if (idemKey === undefined) {
          idemKey = crypto.randomUUID()
          idemMap.set(canonical, idemKey)
          persistIdemMap(sid, idemMap)
        }
        try {
          const response = await api.post<{ items: (BatchItem & ItemResult)[] }>(
            `/api/sessions/${sid}/batch-send`,
            { items: chunk },
            { idempotencyKey: idemKey },
          )
          // Per-item response → the key is consumed server-side; drop it so a
          // later send of the same set is a fresh, intentional run.
          idemMap.delete(canonical)
          persistIdemMap(sid, idemMap)
          // Count OUTSIDE the state updater: React may run an updater twice in
          // StrictMode, which would double the totals in the result card.
          for (const item of response.items) {
            if (item.status === 'SENT') sent += 1
            else failed += 1
          }
          setResults((current) => {
            const next = { ...current }
            for (const item of response.items) {
              next[resultKey(item)] = { status: item.status, code: item.code, kind: 'send' }
            }
            return next
          })
        } catch (failure: unknown) {
          // Whole-chunk envelope failure (RATE_LIMITED / INTERNAL / …): mark the
          // chunk items FAILED and stop — later chunks would fail the same way.
          // The set's key STAYS stored: re-selecting these rows and sending
          // again replays it under the same key (no per-item response arrived).
          const code = errorCode(failure)
          failed += chunk.length
          setResults((current) => {
            const next = { ...current }
            for (const item of chunk) {
              next[resultKey(item)] = { status: 'FAILED', code, kind: 'send' }
            }
            return next
          })
          setChunkError(failure)
          break
        }
      }
    } finally {
      setBusy(false)
      if (sent + failed > 0) {
        feedback.heavy(
          t('reports.batchDoneTitle'),
          t('reports.batchDone', { sent, failed }),
        )
      }
    }
  }

  /** AI batch actions process every selected row; the server owns throttling. */
  const runAiAction = async (mode: 'narrative' | 'mission') => {
    const items: BatchItem[] = selectedRows.map((row) => ({
      child_id: row.child_id,
      session_topic_id: row.session_topic_id,
    }))
    if (items.length === 0) return
    const successStatus: ItemStatus = mode === 'narrative' ? 'GENERATED' : 'SUGGESTED'
    setBusy(true)
    setChunkError(null)
    let done = 0
    let failed = 0
    try {
      const returned: BatchActionItemResult[] =
        mode === 'narrative'
          ? await batchGenerateNarrative(sid, items)
          : await batchSuggestMissions(sid, items)
      const byKey = new Map(returned.map((item) => [resultKey(item), item]))
      done = items.filter((item) => byKey.get(resultKey(item))?.status === successStatus).length
      failed = items.length - done
      setResults((current) => {
        const next = { ...current }
        for (const item of items) {
          const response = byKey.get(resultKey(item))
          const ok = response?.status === successStatus
          next[resultKey(item)] = {
            status: ok ? successStatus : 'FAILED',
            code: ok ? undefined : (response?.code ?? 'INTERNAL'),
            kind: 'ai',
          }
        }
        return next
      })
    } catch (failure: unknown) {
      const code = errorCode(failure)
      failed = items.length
      setResults((current) => {
        const next = { ...current }
        for (const item of items) {
          next[resultKey(item)] = { status: 'FAILED', code, kind: 'ai' }
        }
        return next
      })
      setChunkError(failure)
    } finally {
      setBusy(false)
      feedback.heavy(t('reports.actionsAi'), t('reports.batchAiDone', { done, failed }))
    }
  }

  /** Parallel revoke of one link kind; gating guarantees every row has it. */
  const revokeLinks = async (field: 'report_url' | 'gallery_url') => {
    const targets = selectedRows.flatMap((row) => {
      const token = tokenFromUrl(row[field] ?? '')
      return token === null ? [] : [{ key: rowKey(row), token }]
    })
    setBusy(true)
    setChunkError(null)
    let done = 0
    let failed = 0
    try {
      const settled = await batchRevokeLinks(targets)
      const byKey = new Map(settled.map((item) => [item.key, item]))
      done = targets.filter((target) => byKey.get(target.key)?.ok === true).length
      failed = selectedRows.length - done
      setResults((current) => {
        const next = { ...current }
        for (const row of selectedRows) {
          const key = rowKey(row)
          const response = byKey.get(key)
          const ok = response?.ok === true
          next[key] = {
            status: ok ? 'REVOKED' : 'FAILED',
            code: ok ? undefined : (response?.code ?? 'INTERNAL'),
            kind: 'revoke',
          }
        }
        return next
      })
    } catch (failure: unknown) {
      const code = errorCode(failure)
      failed = selectedRows.length
      setResults((current) => {
        const next = { ...current }
        for (const row of selectedRows) {
          next[rowKey(row)] = { status: 'FAILED', code, kind: 'revoke' }
        }
        return next
      })
      setChunkError(failure)
    } finally {
      setBusy(false)
      // The revoke signal is emitted by the server; refetch once afterwards.
      await load()
      feedback.heavy(
        t('reports.actionsRevokeLink'),
        t('reports.batchRevokeDone', { done, failed }),
      )
    }
  }

  const resultRows = displayedRows.filter((row) => results[rowKey(row)] !== undefined)
  /** The send summary still describes sends only, not AI / revoke rows. */
  const sendResultRows = resultRows.filter((row) => {
    const kind = results[rowKey(row)].kind
    return kind === undefined || kind === 'send'
  })
  const sentCount = sendResultRows.filter((row) => results[rowKey(row)].status === 'SENT').length
  const failedCount = sendResultRows.filter((row) => results[rowKey(row)].status === 'FAILED').length

  const copyUrl = (url: string) => {
    void copyText(url).then((ok) =>
      ok ? message.success(tc('actions.copied')) : message.error(tc('errors.INTERNAL')),
    )
  }

  const noSelectionReason = t('reports.actionsDisabledNoSelection')
  // Gate on usable tokens, not just a non-empty URL: a malformed link must
  // disable the action instead of failing silently after the click.
  const reportGate =
    selectedRows.length > 0 && selectedRows.every((row) => tokenFromUrl(row.report_url ?? '') !== null)
  const galleryGate =
    selectedRows.length > 0 && selectedRows.every((row) => tokenFromUrl(row.gallery_url ?? '') !== null)
  const actions: ActionsMenuItem[] = [
    {
      key: 'send',
      label: t('reports.actionsSend'),
      icon: <SendOutlined />,
      disabled: selectedRows.length === 0,
      disabledReason: noSelectionReason,
      onClick: () =>
        void sendItems(
          selectedRows.map((row) => ({
            child_id: row.child_id,
            session_topic_id: row.session_topic_id,
          })),
        ),
    },
    {
      key: 'ai',
      label: t('reports.actionsAi'),
      icon: <RobotOutlined />,
      children: [
        {
          key: 'ai-narrative',
          label: t('reports.actionsAiNarrative'),
          icon: <EditOutlined />,
          disabled: selectedRows.length === 0,
          disabledReason: noSelectionReason,
          onClick: () => void runAiAction('narrative'),
        },
        {
          key: 'ai-mission',
          label: t('reports.actionsAiMission'),
          icon: <ThunderboltOutlined />,
          disabled: selectedRows.length === 0,
          disabledReason: noSelectionReason,
          onClick: () => void runAiAction('mission'),
        },
      ],
    },
    {
      key: 'revoke',
      label: t('reports.actionsRevokeLink'),
      icon: <LinkOutlined />,
      children: [
        {
          key: 'revoke-gallery',
          label: t('reports.actionsRevokeGallery'),
          icon: <StopOutlined />,
          disabled: !galleryGate,
          disabledReason: t('reports.actionsDisabledNoGalleryLink'),
          onClick: () => void revokeLinks('gallery_url'),
        },
        {
          key: 'revoke-report',
          label: t('reports.actionsRevokeReport'),
          icon: <StopOutlined />,
          disabled: !reportGate,
          disabledReason: t('reports.actionsDisabledNoReportLink'),
          onClick: () => void revokeLinks('report_url'),
        },
      ],
    },
  ]

  const topicColumn: ColumnsType<ReportsRow>[number] = {
    title: t('reports.colTopic'),
    dataIndex: 'topic_name',
  }

  const matrixColumns: ColumnsType<ReportsRow> = [
    { title: t('reports.colChild'), dataIndex: 'child_name' },
    ...(stid === undefined ? [topicColumn] : []),
    {
      title: t('reports.colComplete'),
      dataIndex: 'complete',
      width: 100,
      render: (value: boolean) =>
        value ? (
          <StatusPill tone="positive">{t('readiness.complete')}</StatusPill>
        ) : (
          <StatusPill>{t('reports.no')}</StatusPill>
        ),
    },
    {
      title: t('reports.colNarrative'),
      dataIndex: 'narrative',
      width: 90,
      render: (value: boolean) => (value ? t('reports.yes') : t('reports.no')),
    },
    { title: t('reports.colMissions'), dataIndex: 'missions', width: 80, align: 'right' },
    {
      title: t('reports.colPhoto'),
      dataIndex: 'candidate_photo',
      width: 90,
      render: (value: boolean | null) => (value === null ? '—' : value ? t('reports.yes') : t('reports.no')),
    },
    {
      title: t('reports.colLinks'),
      key: 'links',
      width: 140,
      render: (_, row) => (
        <Space size={2}>
          {row.report_url ? <StatusPill tone="info">R</StatusPill> : null}
          {row.gallery_url ? <StatusPill>G</StatusPill> : null}
          {!row.report_url && !row.gallery_url ? '—' : null}
        </Space>
      ),
    },
    {
      title: tc('columns.actions'),
      key: 'actions',
      width: 92,
      fixed: 'right',
      render: (_, row) => (
        <RowActions>
          <RowAction
            label={t('reports.openReport')}
            icon={<FileTextOutlined />}
            onClick={() =>
              navigate(
                `/reports/${sid}/topics/${row.session_topic_id}/children/${row.child_id}`,
              )
            }
          />
        </RowActions>
      ),
    },
  ]

  const statusLabels: Record<ItemStatus, string> = {
    SENT: t('reports.sent'),
    GENERATED: t('reports.statusGenerated'),
    SUGGESTED: t('reports.statusSuggested'),
    REVOKED: t('reports.statusRevoked'),
    FAILED: t('reports.statusFailed'),
  }
  const positiveStatuses: ItemStatus[] = ['SENT', 'GENERATED', 'SUGGESTED', 'REVOKED']

  const resultColumns: ColumnsType<ReportsRow> = [
    { title: t('reports.colChild'), dataIndex: 'child_name' },
    ...(stid === undefined ? [topicColumn] : []),
    {
      title: t('list.status'),
      key: 'status',
      width: 320,
      render: (_, row) => {
        const result = results[rowKey(row)]
        if (!result) return null
        return (
          <Space size={4} wrap>
            <StatusPill
              tone={positiveStatuses.includes(result.status) ? 'positive' : 'attention'}
            >
              {statusLabels[result.status]}
            </StatusPill>
            {result.status === 'FAILED' || result.code ? (
              <Typography.Text type="secondary">
                {tc(`errors.${result.code ?? 'WA_FAILED'}`)}
              </Typography.Text>
            ) : null}
            {result.status === 'FAILED' ? (
              <RowActions>
                {row.report_url ? (
                  <RowAction
                    label={t('reports.copyReportUrl')}
                    icon={<CopyOutlined />}
                    onClick={() => copyUrl(row.report_url ?? '')}
                  />
                ) : null}
                {row.gallery_url ? (
                  <RowAction
                    label={t('reports.copyGalleryUrl')}
                    icon={<CopyOutlined />}
                    onClick={() => copyUrl(row.gallery_url ?? '')}
                  />
                ) : null}
              </RowActions>
            ) : null}
          </Space>
        )
      },
    },
  ]

  if (error && rows === null) {
    return (
      <Alert
        type="error"
        showIcon
        message={tc(`errors.${errorCode(error)}`)}
        action={<Button onClick={load}>{tc('actions.retry')}</Button>}
      />
    )
  }

  return (
    <Card className="kv-report-panel kv-batch-send" style={{ marginBottom: 16 }}>
      <Flex
        className="kv-report-panel__head"
        justify="space-between"
        align="flex-start"
        gap="middle"
        wrap
        style={{ marginBottom: 8 }}
      >
        <div>
          <Typography.Title level={2} className="kv-card-title">
            {t('reports.batchTitle')}
          </Typography.Title>
          <Typography.Text type="secondary">{t('reports.batchHint')}</Typography.Text>
        </div>
        <Space className="kv-batch-send__toolbar" wrap>
          <Typography.Text type="secondary">
            {selectedKeys.length > 0
              ? t('reports.batchSelected', { count: selectedKeys.length })
              : t('reports.batchEmpty')}
          </Typography.Text>
          <ActionsMenu label={t('reports.actions')} items={actions} loading={busy} />
          {busy ? (
            <Typography.Text type="secondary">
              {t('reports.actionsProcessing', { count: selectedRows.length })}
            </Typography.Text>
          ) : null}
          <Select
            placeholder={t('reports.groupFilter')}
            aria-label={t('reports.groupFilter')}
            value={groupId ?? undefined}
            onChange={(value) => setGroupId(value)}
            options={groups.map((group) => ({ value: group.gid, label: group.name }))}
          />
        </Space>
      </Flex>

      <DataTable<ReportsRow>
        rowKey={rowKey}
        loading={!settled}
        columns={matrixColumns}
        dataSource={displayedRows}
        pagination={false}
        scroll={{ x: 720 }}
        rowSelection={{
          type: 'checkbox',
          selectedRowKeys: selectedKeys,
          onChange: (keys) => setSelectedKeys(keys.map(String)),
          getCheckboxProps: () => ({ disabled: busy }),
        }}
        empty={
          <EmptyState
            title={t('reports.participantsEmpty')}
            description={tc('emptyState.hint')}
          />
        }
      />

      {chunkError ? (
        <Alert
          style={{ marginTop: 12 }}
          type="error"
          showIcon
          message={tc(
            `errors.${errorCode(chunkError)}`,
          )}
        />
      ) : null}

      {resultRows.length > 0 ? (
        <>
          {sentCount + failedCount > 0 ? (
            <Alert
              style={{ marginTop: 12 }}
              type={failedCount > 0 ? 'warning' : 'success'}
              showIcon
              message={t('reports.batchDone', { sent: sentCount, failed: failedCount })}
            />
          ) : null}
          <div className="kv-batch-send__result" style={{ marginTop: 8 }}>
            <DataTable<ReportsRow>
              rowKey={rowKey}
              columns={resultColumns}
              dataSource={resultRows}
              pagination={false}
              scroll={{ x: 640 }}
            />
          </div>
        </>
      ) : null}
    </Card>
  )
}
