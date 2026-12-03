/**
 * Public report view (spec F-12, FL-15): `/view/report?token=` — no auth.
 * Fetches `GET /public/report?token=`, renders the A4 `ReportView` as a
 * scaled preview, and offers client-only PNG/PDF export. A page-level public
 * SSE stream refetches on `report.changed`; `link.revoked` (or any
 * `TOKEN_INVALID`) is terminal: the identical "link invalid" view renders and
 * the stream closes (cleanup on the `invalid` state flip). No polling.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Result } from 'antd'
import PageHeader from '../../components/PageHeader'
import PageSkeleton from '../../components/PageSkeleton'
import { api, ApiError } from '../../lib/api'
import { usePublicStream } from '../../lib/list'
import ReportPreview from '../../report/ReportPreview'
import type { ReportData } from '../../report/types'

export default function ReportPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const token = params.get('token')

  const [data, setData] = useState<ReportData | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const revokedRef = useRef(false)

  const load = useCallback(async () => {
    try {
      const report = await api.get<ReportData>('/public/report', { token })
      if (revokedRef.current) return
      setData(report)
      setError(null)
    } catch (e) {
      if (revokedRef.current) return
      const err = e instanceof ApiError ? e : new ApiError('INTERNAL', String(e))
      if (err.code === 'TOKEN_INVALID') {
        revokedRef.current = true
        setInvalid(true)
      } else {
        setError(err) // keep stale data (if any) — a later signal retries
      }
    }
  }, [token])

  useEffect(() => {
    if (token) void load()
  }, [token, load])

  usePublicStream(
    invalid ? null : token,
    { 'report.changed': () => void load() },
    () => {
      revokedRef.current = true
      setInvalid(true) // flips the token arg → the hook closes the stream
    },
  )

  // Export errors keep the page's inline Alert presentation; the shared
  // preview owns the buttons, busy state and the exportReport call itself.
  const onExportError = (error: unknown) => {
    setExportError(
      error instanceof ApiError
        ? t(`errors.${error.code}`, { defaultValue: error.message })
        : t('errors.INTERNAL'),
    )
  }

  if (!token || invalid) {
    return <Result status="404" title={t('report:public.invalidLink')} />
  }

  if (!data) {
    if (error) {
      return (
        <Result
          status="error"
          title={t(`errors.${error.code}`, { defaultValue: error.message })}
          extra={
            <Button onClick={() => { setError(null); void load() }}>{t('actions.retry')}</Button>
          }
        />
      )
    }
    return <PageSkeleton variant="document" />
  }

  return (
    <div className="kv-content" style={{ maxWidth: 960, margin: '0 auto' }}>
      <PageHeader
        title={t('report:public.reportTitle', { child: data.child.name })}
        description={`${data.session.name} · ${data.session.date}`}
      />
      {exportError && (
        <Alert type="error" showIcon message={exportError} closable style={{ marginBottom: 16 }} />
      )}
      <ReportPreview
        data={data}
        exportMeta={{
          childName: data.child.name,
          topicName: data.topic.name,
          sessionDate: data.session.date,
        }}
        labels={{ png: t('report:export.png'), pdf: t('report:export.pdf') }}
        onExportError={onExportError}
      />
    </div>
  )
}
