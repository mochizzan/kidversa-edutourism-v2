/**
 * AI narrative block (F-11 / FL-12) for one child+topic (prefix P).
 * Generate/Regenerate → `POST P/narrative/stream` (SSE: `delta` chunks fill the
 * textarea live, `done` carries the auto-saved narrative, `error` is terminal).
 * Manual edit → `PATCH P/narrative {text}` (≤2000). NOTHING_TO_NARRATE and
 * AI_FAILED show INLINE (AI_FAILED keeps the old text — the button is the
 * retry affordance). SSE `narrative.changed` refetches (own-200 also
 * refetches), but the dirty ref keeps streaming/unsaved edits from being
 * clobbered.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Alert, App as AntApp, Button, Card, Flex, Input, Space, Typography } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, errorCode } from '../../lib/api'
import { useFeedback } from '../../lib/feedback'
import { useEventRefetch } from '../../lib/list'
import { MAX_NOTE } from '../../lib/validation'
import type { NarrativeItem } from '../../lib/session-contracts'
import './reports-panels-touch.css'
import './narrative-panel.css'

export default function NarrativePanel({ prefix }: { prefix: string }) {
  const { t } = useTranslation('session')
  const { t: tc } = useTranslation('common')
  const { message } = AntApp.useApp()
  const feedback = useFeedback()
  const countId = useId()
  const [narrative, setNarrative] = useState<NarrativeItem | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [inlineError, setInlineError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const dirtyRef = useRef(false)

  const load = useCallback(() => {
    api.get<NarrativeItem | null>(`${prefix}/narrative`).then(
      (data) => {
        setNarrative(data)
        setLoaded(true)
        if (!dirtyRef.current) setText(data?.text ?? '')
      },
      () => setLoaded(true),
    )
  }, [prefix])

  useEffect(() => {
    dirtyRef.current = false
    setInlineError(null)
    setSaveError(null)
    setText('')
    load()
  }, [load])

  useEventRefetch(['narrative.changed'], load)

  // Render-safe derived dirty: ref (handler-only) keeps SSE refetches from
  // clobbering unsaved edits; this comparison drives the UI.
  const dirty = (narrative?.text ?? '') !== text

  const showServerError = (failure: unknown, fallbackSetter: (message: string) => void) => {
    const code = errorCode(failure)
    if (code === 'NOTHING_TO_NARRATE' || code === 'AI_FAILED') setInlineError(tc(`errors.${code}`))
    else fallbackSetter(tc(`errors.${code}`))
  }

  const generate = async () => {
    const previousText = text
    setBusy(true)
    setInlineError(null)
    setSaveError(null)
    // Dirty from the first delta until `done`: a `narrative.changed` signal
    // that lands mid-stream must not refetch over the streamed text.
    dirtyRef.current = true
    try {
      const data = await api.streamPost<NarrativeItem>(
        `${prefix}/narrative/stream`,
        {
          onDelta(chunk) {
            setText((current) => current + chunk)
            dirtyRef.current = true
          },
        },
      )
      // The server has already saved it: adopt its stored text as the new
      // clean baseline so neither the counter nor the dirty state goes stale.
      setNarrative(data)
      setText(data.text)
      dirtyRef.current = false
      // Generation takes seconds and can finish while the facilitator looks
      // elsewhere: a card (not a 3-second toast) is the right weight here.
      feedback.heavy(t('reports.narrativeReady'), t('reports.narrativeReadyAutoSaved'))
    } catch (failure: unknown) {
      // Never leave a half-streamed draft behind on failure — the previous
      // text is the retry affordance (and preserves unsaved manual edits).
      setText(previousText)
      dirtyRef.current = previousText !== (narrative?.text ?? '')
      showServerError(failure, setSaveError)
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    setBusy(true)
    setSaveError(null)
    try {
      const data = await api.patch<NarrativeItem>(`${prefix}/narrative`, { text: text.trim() })
      setNarrative(data)
      // Re-sync the editor from the response: the server's stored text (trimmed
      // / normalised) becomes both the value and the dirty baseline.
      setText(data.text)
      dirtyRef.current = false
      message.success(t('reports.narrativeSaved'))
    } catch (failure: unknown) {
      showServerError(failure, setSaveError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="kv-report-panel kv-narrative-panel" style={{ marginBottom: 16 }}>
      <Flex
        className="kv-report-panel__head"
        justify="space-between"
        align="flex-start"
        gap="middle"
        wrap
        style={{ marginBottom: 8 }}
      >
        <Typography.Title level={2} className="kv-card-title">
          {t('reports.narrative')}
        </Typography.Title>
        <Space size={4}>
          <span className="kv-narrative-panel__status" aria-live="polite">
            {busy
              ? t('reports.narrativeStreaming')
              : loaded && narrative === null && !inlineError && !saveError
                ? t('reports.narrativeEmpty')
                : null}
          </span>
          <Button size="small" loading={busy} onClick={() => void generate()}>
            {narrative ? t('reports.narrativeRegenerate') : t('reports.narrativeGenerate')}
          </Button>
        </Space>
      </Flex>
      <Input.TextArea
        rows={5}
        maxLength={MAX_NOTE}
        aria-label={t('reports.narrative')}
        aria-describedby={countId}
        disabled={busy}
        placeholder={t('reports.narrativePlaceholder')}
        value={text}
        onChange={(event) => {
          dirtyRef.current = true
          setText(event.target.value)
        }}
      />
      <Flex
        className="kv-narrative-panel__footer"
        justify="space-between"
        align="center"
        gap="small"
        wrap
      >
        <span id={countId} className="kv-narrative-panel__count" aria-live="polite">
          {text.length}/{MAX_NOTE}
        </span>
        <Button
          className="kv-narrative-panel__save"
          size="small"
          type="primary"
          loading={busy}
          disabled={busy || !dirty || text.trim().length === 0}
          onClick={() => void save()}
        >
          {t('reports.narrativeSave')}
        </Button>
      </Flex>
      <div className="kv-narrative-panel__errors">
        {inlineError ? <Alert type="warning" showIcon message={inlineError} /> : null}
        {saveError ? <Alert type="error" showIcon message={saveError} /> : null}
      </div>
    </Card>
  )
}
