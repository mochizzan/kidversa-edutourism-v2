/**
 * Shared on-screen preview for the fixed A4 report card (spec F-12 / FL-13,
 * responsive plan §2.5). This component is the ONE place that owns the
 * scale-to-fit wrapper and the PNG/PDF export controls, so two pages cannot
 * drift again.
 *
 * Hard constraint: `#report-a4` stays a non-responsive 210 × 297 mm page.
 * Only this wrapper scales, uniformly, via a transform on an ANCESTOR of the
 * export node. Never put the preview transform on `#report-a4` itself —
 * `export.ts` captures that node and ancestor transforms are not inherited
 * into the html-to-image clone. `ReportView` keeps its own internal
 * content-fit transform (that one is deliberately part of the export).
 */
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import ReportView from './ReportView'
import { exportReport } from './export'
import type { ReportData } from './types'
import './report-preview.css'

/** CSS 1mm = 96/25.4px — matches the fixed 210×297mm page box exactly. */
const MM = 96 / 25.4
const PAGE_W = 210 * MM
const PAGE_H = 297 * MM

export interface ExportMeta {
  childName: string
  topicName: string
  sessionDate: string
}

export interface ReportPreviewProps {
  data: ReportData
  /** Filename inputs. Omit only when `showExport={false}`. */
  exportMeta?: ExportMeta
  /** Built-in PNG/PDF controls. Default true. */
  showExport?: boolean
  /** Accessible labels so each page keeps its i18n keys. */
  labels?: { png: string; pdf: string }
  /**
   * Optional controlled busy state for the built-in controls. When omitted the
   * component tracks its own export (public page keeps its loading spinners).
   */
  exporting?: 'png' | 'pdf' | null
  /** Page decides toast vs inline Alert; the component owns the export call. */
  onExportError?: (error: unknown) => void
  /** Optional slot above the sheet (title / extra controls). */
  header?: ReactNode
  className?: string
}

export default function ReportPreview({
  data,
  exportMeta,
  showExport = true,
  labels,
  exporting,
  onExportError,
  header,
  className,
}: ReportPreviewProps) {
  const { t } = useTranslation('report')
  const boxRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [internalBusy, setInternalBusy] = useState<'png' | 'pdf' | null>(null)
  // Scale-to-fit warning is preview chrome, NEVER part of #report-a4 (export.ts
  // captures that node), so it lives here — outside the mat and the sheet.
  const [overflow, setOverflow] = useState(false)
  const handleOverflowChange = useCallback((value: boolean) => setOverflow(value), [])

  // The outer box width is parent-driven; the scaled stage never exceeds it,
  // so this observer cannot feed back into itself. jsdom reports clientWidth
  // 0 and installs a no-op ResizeObserver, so: (a) call measure() once on
  // mount, and (b) fall back to window.innerWidth for a non-zero sheet.
  const measure = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const measured = box.clientWidth
    const width =
      measured > 0 ? measured : typeof window !== 'undefined' ? window.innerWidth : PAGE_W
    if (width <= 0) return
    setScale(Math.min(1, width / PAGE_W)) // no floor: whole sheet must fit
  }, [])

  useLayoutEffect(() => {
    measure()
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure)
      if (boxRef.current) observer.observe(boxRef.current)
    }
    // Cheap safety net for stub observers that never invoke their callback.
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure])

  const busy = exporting !== undefined ? exporting : internalBusy

  const run = async (kind: 'png' | 'pdf') => {
    if (busy !== null) return
    setInternalBusy(kind)
    try {
      await exportReport(kind, {
        childName: exportMeta?.childName ?? '',
        topicName: exportMeta?.topicName ?? '',
        sessionDate: exportMeta?.sessionDate ?? '',
      })
    } catch (error) {
      onExportError?.(error)
    } finally {
      setInternalBusy(null)
    }
  }

  return (
    <div className={`rp-preview${className ? ` ${className}` : ''}`} data-report-preview>
      <header className="rp-preview__head">
        {header !== undefined && <div className="rp-preview__title">{header}</div>}
        {showExport && (
          <div
            className="rp-preview__actions"
            role="group"
            aria-label={labels ? `${labels.png}, ${labels.pdf}` : undefined}
            aria-busy={busy !== null}
          >
            <Button
              icon={<DownloadOutlined />}
              aria-label={labels?.png ?? 'Unduh PNG'}
              disabled={busy !== null}
              loading={busy === 'png'}
              onClick={() => void run('png')}
            >
              {labels?.png ?? 'Unduh PNG'}
            </Button>
            <Button
              icon={<DownloadOutlined />}
              aria-label={labels?.pdf ?? 'Unduh PDF'}
              disabled={busy !== null}
              loading={busy === 'pdf'}
              onClick={() => void run('pdf')}
            >
              {labels?.pdf ?? 'Unduh PDF'}
            </Button>
          </div>
        )}
      </header>
      <div className="rp-preview__frame" ref={boxRef}>
        <div
          className="rp-preview__stage"
          style={{ width: PAGE_W * scale, height: PAGE_H * scale }}
        >
          <div
            className="rp-preview__scaler"
            style={{ width: PAGE_W, transform: `scale(${scale})`, transformOrigin: 'top left' }}
          >
            <ReportView data={data} onOverflowChange={handleOverflowChange} />
          </div>
        </div>
      </div>
      {overflow ? (
        <p className="rp-preview__notice" role="status">
          {t('export.overflow')}
        </p>
      ) : null}
    </div>
  )
}
