/**
 * Mission picker (F-12 / FL-13): current picks `GET P/missions`, available
 * bank `GET /api/missions?topic_id=` (master topic), replace-set
 * `PUT P/missions {mission_ids}` — ≤4 client-blocked (5th checkbox disabled)
 * and `MISSION_LIMIT` still handled server-side. Modal opens lazily; SSE
 * `mission-pick.changed` refetches picks, `mission.changed` refetches the
 * OPEN bank (a closed one reloads lazily on the next open).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckSquareOutlined, RobotOutlined } from '@ant-design/icons'
import { Alert, App as AntApp, Button, Card, Checkbox, Flex, Modal, Space, Spin, Typography } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, errorCode } from '../../lib/api'
import { useEventRefetch } from '../../lib/list'
import { fmtDateTime } from '../../lib/session-contracts'
import type { MissionSuggestionResult, PickedMission } from '../../lib/session-contracts'
import './reports-panels-touch.css'
import './mission-panel.css'

interface MissionRow {
  id: number
  name: string
}

const MAX_MISSIONS = 4

export default function MissionPanel({
  prefix,
  masterTopicId,
}: {
  prefix: string
  masterTopicId: number
}) {
  const { t } = useTranslation('session')
  const { t: tc } = useTranslation('common')
  const { message } = AntApp.useApp()
  const [picked, setPicked] = useState<PickedMission[] | null>(null)
  const [open, setOpen] = useState(false)
  const [available, setAvailable] = useState<MissionRow[] | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState<unknown>(null)
  const [aiResult, setAiResult] = useState<MissionSuggestionResult | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)
  const aiListRef = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    api.get<PickedMission[]>(`${prefix}/missions`).then(
      (data) => {
        setPicked(data)
        setError(null)
      },
      (failure: unknown) => setError(failure),
    )
  }, [prefix])

  useEffect(() => {
    setPicked(null)
    setAiResult(null)
    setAiOpen(false)
    setAiError(null)
    load()
  }, [load])

  useEventRefetch(['mission-pick.changed'], load)

  const loadBank = useCallback(
    (seedSelection: boolean) => {
      api.get<MissionRow[]>('/api/missions', { topic_id: masterTopicId, page: 1, per_page: 1000 }).then(
        (rows) => {
          setAvailable(rows)
          if (seedSelection) setSelected((picked ?? []).map((mission) => mission.mission_id))
        },
        (failure: unknown) => setError(failure),
      )
    },
    [masterTopicId, picked],
  )

  const openPicker = () => {
    setOpen(true)
    setAvailable(null)
    setError(null)
    loadBank(true)
  }

  // 02§2c: a bank edit elsewhere refreshes the OPEN picker only — a closed
  // one reloads lazily on the next open, and the refresh must never clobber
  // the in-progress selection (seedSelection=false).
  useEventRefetch(['mission.changed'], () => {
    if (open) loadBank(false)
  })

  const toggle = (missionId: number) => {
    setSelected((current) => {
      if (current.includes(missionId)) return current.filter((id) => id !== missionId)
      if (current.length >= MAX_MISSIONS) return current // client pre-blocks the 5th
      return [...current, missionId]
    })
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.put(`${prefix}/missions`, { mission_ids: selected })
      message.success(t('reports.missionsSaved'))
      setOpen(false)
      load() // own-200 refetch (+ `mission-pick.changed` for other tabs)
    } catch (failure: unknown) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  // AI-assisted picks are auto-saved by the server. Only refetch the picks —
  // issuing our own PUT here would race the save and clobber the AI result.
  const suggest = async () => {
    setAiBusy(true)
    setAiError(null)
    try {
      const result = await api.post<MissionSuggestionResult>(`${prefix}/missions/suggest`, {})
      load()
      setAiResult(result)
      setAiOpen(true)
    } catch (failure: unknown) {
      setAiError(failure)
    } finally {
      setAiBusy(false)
    }
  }

  // Picked missions that no longer link the topic stay selectable (shown even
  // when absent from the bank list).
  const bankRows: MissionRow[] = [
    ...(available ?? []),
    ...(picked ?? [])
      .filter((mission) => !(available ?? []).some((row) => row.id === mission.mission_id))
      .map((mission) => ({ id: mission.mission_id, name: mission.name })),
  ]

  // Focus the labelled picker once the dialog is visible: keyboard and screen
  // reader users land on the list with its title, not on a bare checkbox.
  const focusPicker = useCallback((visible: boolean) => {
    if (visible) pickerRef.current?.focus()
  }, [])

  // Same affordance for the results dialog: land on the labelled result list
  // rather than on an unlabelled modal frame.
  const focusAiList = useCallback((visible: boolean) => {
    if (visible) aiListRef.current?.focus()
  }, [])

  return (
    <Card className="kv-report-panel kv-mission-panel" style={{ marginBottom: 16 }}>
      <Flex
        className="kv-report-panel__head"
        justify="space-between"
        align="flex-start"
        gap="middle"
        wrap
        style={{ marginBottom: 8 }}
      >
        <Typography.Title level={2} className="kv-card-title">
          {t('reports.missions')}
        </Typography.Title>
        <Space size={4}>
          {picked !== null ? (
            <Typography.Text
              type="secondary"
              className="kv-mission-panel__count kv-num"
              aria-label={`${t('reports.missionsTitle')} ${picked.length}/${MAX_MISSIONS}`}
              aria-live={open ? 'off' : 'polite'}
            >
              {picked.length}/{MAX_MISSIONS}
            </Typography.Text>
          ) : null}
          <Button
            size="small"
            icon={<RobotOutlined aria-hidden="true" />}
            loading={aiBusy}
            disabled={aiBusy}
            aria-label={t('reports.missionsAiButton')}
            onClick={() => void suggest()}
          >
            {t('reports.missionsAiButton')}
          </Button>
          <Button
            size="small"
            onClick={openPicker}
            aria-describedby={picked?.length === 0 ? 'kv-mission-empty' : undefined}
          >
            {t('reports.missionsEdit')}
          </Button>
          <span className="kv-mission-panel__ai-status" role="status" aria-live="polite">
            {aiBusy ? t('reports.missionsAiLoading') : null}
          </span>
        </Space>
      </Flex>
      {picked === null ? (
        <div role="status" aria-label={t('reports.missions')}>
          <Spin size="small" />
        </div>
      ) : picked.length === 0 ? (
        <div id="kv-mission-empty" className="kv-mission-empty">
          <CheckSquareOutlined aria-hidden="true" />
          <Typography.Text type="secondary">{t('reports.missionsEmpty')}</Typography.Text>
        </div>
      ) : (
        <ol className="kv-mission-picks" role="list" aria-label={t('reports.missions')}>
          {picked.map((mission, index) => (
            <li className="kv-mission-picks__item" key={mission.mission_id}>
              <span className="kv-mission-picks__index kv-num" aria-hidden="true">
                {index + 1}
              </span>
              <Typography.Text className="kv-mission-picks__name">{mission.name}</Typography.Text>
            </li>
          ))}
        </ol>
      )}
      {error && !open ? (
        <Alert
          style={{ marginTop: 8 }}
          type="error"
          showIcon
          message={tc(`errors.${errorCode(error)}`)}
        />
      ) : null}
      {aiError ? (
        <Alert
          style={{ marginTop: 8 }}
          type="error"
          showIcon
          message={tc(`errors.${errorCode(aiError)}`)}
        />
      ) : null}

      <Modal
        className="kv-mission-modal"
        open={open}
        title={t('reports.missionsTitle')}
        okText={tc('actions.save')}
        cancelText={tc('actions.cancel')}
        okButtonProps={{ disabled: selected.length > MAX_MISSIONS }}
        confirmLoading={busy}
        maskClosable={!busy}
        afterOpenChange={focusPicker}
        onOk={() => void save()}
        onCancel={() => setOpen(false)}
      >
        <div
          ref={pickerRef}
          className="kv-mission-picker"
          role="group"
          aria-label={t('reports.missionsTitle')}
          tabIndex={-1}
        >
          <div
            id="kv-mission-picker-count"
            className="kv-mission-picker__count"
            role="status"
            aria-live="polite"
            aria-label={`${t('reports.missionsTitle')} ${selected.length}/${MAX_MISSIONS}`}
          >
            <Typography.Text type="secondary" className="kv-num">
              {selected.length}/{MAX_MISSIONS}
            </Typography.Text>
          </div>
          {available === null ? (
            <div role="status" aria-label={t('reports.missions')}>
              <Spin size="small" />
            </div>
          ) : (
            <div className="kv-mission-picker__list" role="group" aria-label={t('reports.missionsTitle')}>
              {bankRows.map((mission) => {
                const checked = selected.includes(mission.id)
                const disabled = !checked && selected.length >= MAX_MISSIONS
                return (
                  <Checkbox
                    key={mission.id}
                    className={`kv-mission-picker__row${disabled ? ' is-disabled' : ''}`}
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(mission.id)}
                    aria-describedby={disabled ? 'kv-mission-picker-count' : undefined}
                  >
                    <span className="kv-mission-picker__name">{mission.name}</span>
                    {disabled ? (
                      <span className="kv-mission-picker__limit kv-num" aria-hidden="true">
                        ({selected.length}/{MAX_MISSIONS})
                      </span>
                    ) : null}
                  </Checkbox>
                )
              })}
            </div>
          )}
          {error ? <Alert type="error" showIcon message={tc(`errors.${errorCode(error)}`)} /> : null}
        </div>
      </Modal>

      <Modal
        className="kv-mission-ai-modal"
        open={aiOpen}
        title={t('reports.missionsAiTitle')}
        footer={null}
        afterOpenChange={focusAiList}
        onCancel={() => setAiOpen(false)}
      >
        <div
          ref={aiListRef}
          className="kv-mission-ai"
          role="status"
          aria-live="polite"
          tabIndex={-1}
        >
          <Typography.Text className="kv-mission-ai__intro">
            {t('reports.missionsAiIntro')}
          </Typography.Text>
          {aiResult && aiResult.missions.length > 0 ? (
            <div className="kv-mission-ai__list" role="list" aria-label={t('reports.missionsAiTitle')}>
              <div className="kv-mission-ai__head" role="presentation">
                <span>{t('reports.missionsAiName')}</span>
                <span className="kv-mission-ai__probability">{t('reports.missionsAiProbability')}</span>
              </div>
              {aiResult.missions.map((mission) => (
                <div className="kv-mission-ai__item" role="listitem" key={mission.mission_id}>
                  <Typography.Text className="kv-mission-ai__name">{mission.name}</Typography.Text>
                  <Typography.Text className="kv-mission-ai__probability kv-num">
                    {mission.probability}%
                  </Typography.Text>
                </div>
              ))}
            </div>
          ) : (
            <Typography.Text className="kv-mission-ai__empty">
              {t('reports.missionsAiEmpty')}
            </Typography.Text>
          )}
          {aiResult ? (
            <Typography.Text className="kv-mission-ai__meta">
              {aiResult.model
                ? `${aiResult.model} · ${fmtDateTime(aiResult.generated_at)}`
                : t('reports.missionsAiNoModel')}
            </Typography.Text>
          ) : null}
          <div className="kv-mission-ai__actions">
            <Button onClick={() => setAiOpen(false)}>{t('reports.missionsAiClose')}</Button>
          </div>
        </div>
      </Modal>
    </Card>
  )
}
