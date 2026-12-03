/**
 * House data table (table rules): one place that decides how every list
 * behaves, so alignment, borders, sticky headers and system states never
 * drift page to page.
 *
 * - First load → skeleton rows shaped like the real columns (no centre spinner).
 * - Refetch with rows on screen → rows stay, a 2px indeterminate bar rides the
 *   top edge. Nothing jumps.
 * - Zero rows → `EmptyState` with an explanation and, where the user can act,
 *   the action that creates the first row.
 * - Header sticks to the viewport while the page scrolls; on the compact shell
 *   it offsets below the 56px mobile bar.
 * - Long cells truncate with a native title tooltip (`ellipsis` on the column).
 * - Narrow *containers* switch to a semantic record list (see RecordList). The
 *   table is unmounted in that mode, so no duplicate interactive elements and
 *   no hidden columns behind a horizontal scroll strip.
 */
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import { Table } from 'antd'
import type { TableProps } from 'antd'
import { useTranslation } from 'react-i18next'
import EmptyState from './EmptyState'
import RecordList from './RecordList'
import './data-table.css'

export interface DataTableProps<Row extends object> extends Omit<TableProps<Row>, 'loading'> {
  /** First load is a skeleton; later loads keep the rows and show a top bar. */
  loading?: boolean
  /** Shown when the load finished with zero rows. */
  empty?: ReactNode
  /** Skeleton row count on first load. */
  skeletonRows?: number
  /** Column key to use as the card title; defaults to the first column. */
  mobilePrimary?: string
  /** Deterministic container width for tests/SSR. Bypasses measurement. */
  containerWidth?: number
}

/** Container threshold for the card representation (plan §2.1 `record`). */
export const RECORD_BREAKPOINT = 880

const COMPACT_QUERY = '(max-width: 1024px)'
const MOBILE_BAR_HEIGHT = 56

/** Sticky header offset: clear the mobile bar when the rail becomes a drawer. */
function useStickyOffset(): number {
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const query = window.matchMedia(COMPACT_QUERY)
    const sync = () => setCompact(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  return compact ? MOBILE_BAR_HEIGHT : 0
}

/**
 * Container width measured on `.kv-table`. Initialised to `window.innerWidth`
 * so SSR and jsdom (1024) stay in table mode; jsdom's ResizeObserver is a no-op,
 * so `update()` also runs once on mount and falls back to innerWidth when the
 * measured clientWidth is 0.
 */
function useContainerWidth(ref: RefObject<HTMLDivElement | null>, override?: number): number {
  const [width, setWidth] = useState(() =>
    typeof window === 'undefined' ? RECORD_BREAKPOINT : window.innerWidth,
  )

  useEffect(() => {
    if (override !== undefined) return
    const update = () => {
      const measured = ref.current?.clientWidth ?? 0
      setWidth(measured > 0 ? measured : window.innerWidth)
    }
    update()
    if (typeof ResizeObserver === 'undefined' || !ref.current) return
    const observer = new ResizeObserver(update)
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref, override])

  return override ?? width
}

function SkeletonTable<Row extends object>({
  columns,
  rows,
  label,
}: {
  columns?: TableProps<Row>['columns']
  rows: number
  label: string
}) {
  const headings = columns && columns.length > 0 ? columns : null
  const count = headings?.length ?? 5
  // Cells copy the real column's width and alignment so the placeholder reads
  // as the same table, not a generic bar stack.
  const cellStyle = (index: number): CSSProperties | undefined => {
    const column = headings?.[index]
    if (!column) return undefined
    const style: CSSProperties = {}
    if (typeof column.width === 'number') style.flex = `0 0 ${column.width}px`
    if (column.align === 'right') {
      style.display = 'flex'
      style.justifyContent = 'flex-end'
    }
    return style
  }
  return (
    <div className="kv-table-skeleton" role="status" aria-live="polite" aria-busy="true">
      <span className="kv-sr-only">{label}</span>
      <div className="kv-table-skeleton__row kv-table-skeleton__row--head" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <span className="kv-table-skeleton__cell" key={`head-${index}`} style={cellStyle(index)}>
            {headings?.[index]?.title as ReactNode}
          </span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <div className="kv-table-skeleton__row" key={`row-${rowIndex}`} aria-hidden="true">
          {Array.from({ length: count }, (_, index) => (
            <span
              className="kv-table-skeleton__cell"
              key={`cell-${rowIndex}-${index}`}
              style={cellStyle(index)}
            >
              <span
                className="kv-skel"
                style={{ width: `${[92, 66, 78, 54, 84, 72][(rowIndex + index) % 6]}%` }}
              />
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

export default function DataTable<Row extends object>({
  loading = false,
  empty,
  skeletonRows = 6,
  columns,
  dataSource,
  locale,
  sticky = true,
  size = 'small',
  mobilePrimary,
  containerWidth,
  ...rest
}: DataTableProps<Row>) {
  const { t, i18n } = useTranslation('common')
  const offsetHeader = useStickyOffset()
  const containerRef = useRef<HTMLDivElement>(null)
  const measuredWidth = useContainerWidth(containerRef, containerWidth)
  const isRecord = measuredWidth < RECORD_BREAKPOINT
  const indonesian = i18n.language?.toLowerCase().startsWith('id') ?? false
  const rows = dataSource ?? []
  const booting = loading && rows.length === 0

  // Screen readers get a polite notice when the representation changes.
  const [announcement, setAnnouncement] = useState('')
  const previousRecord = useRef(isRecord)
  useEffect(() => {
    if (previousRecord.current === isRecord) return
    previousRecord.current = isRecord
    setAnnouncement(
      isRecord
        ? t('view.cardList', { defaultValue: indonesian ? 'Tampilan daftar kartu' : 'Card list view' })
        : t('view.table', { defaultValue: indonesian ? 'Tampilan tabel' : 'Table view' }),
    )
  }, [isRecord, indonesian, t])

  const loadingLabel = t('actions.loading')

  return (
    <div className={isRecord ? 'kv-table kv-table--records' : 'kv-table'} ref={containerRef}>
      <span className="kv-sr-only" aria-live="polite">
        {announcement}
      </span>
      {isRecord ? (
        <>
          {loading ? (
            <span className="kv-table__refetch" role="status" aria-label={loadingLabel} />
          ) : null}
          <RecordList<Row>
            columns={columns}
            rows={rows}
            rowKey={rest.rowKey}
            rowSelection={rest.rowSelection}
            onRow={rest.onRow}
            onChange={rest.onChange}
            pagination={rest.pagination}
            primaryKey={mobilePrimary}
            empty={empty ?? <EmptyState title={t('empty')} />}
            skeleton={booting}
            skeletonRows={skeletonRows}
            label={loadingLabel}
            sortLabel={indonesian ? 'Urutkan' : 'Sort'}
            selectAllLabel={indonesian ? 'Pilih semua' : 'Select all'}
          />
        </>
      ) : booting ? (
        <SkeletonTable<Row> columns={columns} rows={skeletonRows} label={loadingLabel} />
      ) : (
        <>
          {loading ? (
            <span className="kv-table__refetch" role="status" aria-label={loadingLabel} />
          ) : null}
          <Table<Row>
            size={size}
            columns={columns}
            dataSource={rows}
            sticky={sticky === true ? { offsetHeader } : sticky}
            locale={{
              emptyText: empty ?? <EmptyState title={t('empty')} />,
              ...locale,
            }}
            {...rest}
          />
        </>
      )}
    </div>
  )
}
