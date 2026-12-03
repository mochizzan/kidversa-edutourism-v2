/**
 * Responsive record list: the card form of a DataTable below the container
 * threshold. Every column is re-presented, never hidden — the card body is a
 * semantic list so touch and keyboard users can reach values that a wide
 * `scroll.x` table would push off-screen.
 *
 * - The primary column (first, or `primaryKey`) becomes the card title; its
 *   own `render` is used so antd links/pills/popconfirms survive. It is never
 *   repeated in the facts list.
 * - `key === 'actions'` columns land in the footer. Other columns — including
 *   nested RowActions inside a cell render — land in `<dl>` facts; the CSS
 *   descendant selectors enlarge those buttons too.
 * - `rowSelection` and `onRow` are forwarded with the same semantics as the
 *   antd table, and sortable columns get a toolbar that calls `onChange` with
 *   the table's own signature.
 */
import { isValidElement, useState, type HTMLAttributes, type Key, type ReactNode } from 'react'
import { Button, Checkbox } from 'antd'
import type { TableProps } from 'antd'
import type {
  ColumnType,
  FilterValue,
  SorterResult,
  SortOrder,
  TableCurrentDataSource,
  TablePaginationConfig,
} from 'antd/es/table/interface'
import './record-list.css'

type Columns<Row extends object> = TableProps<Row>['columns']
type RowKey<Row extends object> = TableProps<Row>['rowKey']
type RowSelection<Row extends object> = TableProps<Row>['rowSelection']
type OnRow<Row extends object> = TableProps<Row>['onRow']
type OnChange<Row extends object> = TableProps<Row>['onChange']
type Pagination = TableProps<object>['pagination']

export interface RecordListProps<Row extends object> {
  columns?: Columns<Row>
  rows: readonly Row[]
  rowKey?: RowKey<Row>
  rowSelection?: RowSelection<Row>
  onRow?: OnRow<Row>
  onChange?: OnChange<Row>
  pagination?: Pagination
  /** Column key to use as the card title instead of the first column. */
  primaryKey?: string
  empty?: ReactNode
  /** First-load card-shaped skeleton slots. */
  skeleton?: boolean
  skeletonRows?: number
  label: string
  /** Visible name of the sortable-column toolbar. */
  sortLabel?: string
  selectAllLabel?: string
}

const SORT_DIRECTIONS: SortOrder[] = ['ascend', 'descend', null]

function flattenColumns<Row extends object>(columns?: Columns<Row>): ColumnType<Row>[] {
  const flat: ColumnType<Row>[] = []
  for (const column of columns ?? []) {
    if ('children' in column && column.children) {
      flat.push(...flattenColumns(column.children as Columns<Row>))
    } else {
      flat.push(column as ColumnType<Row>)
    }
  }
  return flat
}

function keyOfColumn<Row extends object>(column: ColumnType<Row>, index: number): string {
  if (column.key !== undefined) return String(column.key)
  if (column.dataIndex !== undefined) {
    return (Array.isArray(column.dataIndex) ? column.dataIndex : [column.dataIndex])
      .map((part) => String(part))
      .join('.')
  }
  return String(index)
}

function titleText<Row extends object>(title: ColumnType<Row>['title']): string {
  if (typeof title === 'string') return title
  if (typeof title === 'number') return String(title)
  if (typeof title === 'function') {
    const rendered = title({ sortColumns: [] } as never)
    return typeof rendered === 'string' ? rendered : ''
  }
  return ''
}

function valueAt<Row extends object>(
  row: Row,
  dataIndex: ColumnType<Row>['dataIndex'] | undefined,
): unknown {
  if (dataIndex === undefined) return undefined
  const path = Array.isArray(dataIndex) ? dataIndex : [dataIndex]
  let current: unknown = row
  for (const part of path) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined
    current = (current as Record<PropertyKey, unknown>)[part as PropertyKey]
  }
  return current
}

function cellContent<Row extends object>(
  column: ColumnType<Row>,
  row: Row,
  index: number,
): ReactNode {
  const value = valueAt(row, column.dataIndex)
  const rendered = column.render ? column.render(value, row, index) : (value as ReactNode)
  // antd allows a render to return a RenderedCell descriptor, not just a node.
  if (rendered && typeof rendered === 'object' && !isValidElement(rendered) && 'children' in rendered) {
    return (rendered as { children?: ReactNode }).children ?? null
  }
  return rendered as ReactNode
}

function keyOfRow<Row extends object>(
  row: Row,
  index: number,
  rowKey: RowKey<Row> | undefined,
): Key {
  if (typeof rowKey === 'function') return rowKey(row, index)
  if (rowKey !== undefined) {
    const value = (row as Record<PropertyKey, unknown>)[rowKey as PropertyKey]
    if (value !== undefined && value !== null) return value as Key
  }
  return index
}

function nextOrder(order: SortOrder): SortOrder {
  const at = SORT_DIRECTIONS.indexOf(order)
  return at === -1 || at === SORT_DIRECTIONS.length - 1
    ? SORT_DIRECTIONS[0]
    : SORT_DIRECTIONS[at + 1]
}

/** Mirror antd's onChange payload so pages keep their server-side sorting. */
function sortPayload<Row extends object>(
  column: ColumnType<Row>,
  columnKey: string,
  order: SortOrder,
  columns: ColumnType<Row>[],
  rows: readonly Row[],
  pagination: Pagination,
): Parameters<NonNullable<OnChange<Row>>> {
  const field = column.dataIndex ?? columnKey
  const filters: Record<string, FilterValue | null> = {}
  for (const item of columns) {
    const key = keyOfColumn(item, 0)
    const value = item.filteredValue ?? item.defaultFilteredValue ?? null
    if (value !== null) filters[key] = value
  }
  const pageConfig: TablePaginationConfig =
    pagination === false || pagination === undefined
      ? { current: 1, pageSize: 10, total: rows.length }
      : { ...pagination }
  const sorter: SorterResult<Row> = {
    column,
    order,
    field: Array.isArray(field) ? field.map(String) : String(field),
    columnKey,
  }
  const extra: TableCurrentDataSource<Row> = { currentDataSource: [...rows], action: 'sort' }
  return [pageConfig, filters, sorter, extra]
}

export default function RecordList<Row extends object>({
  columns,
  rows,
  rowKey,
  rowSelection,
  onRow,
  onChange,
  pagination,
  primaryKey,
  empty,
  skeleton = false,
  skeletonRows = 6,
  label,
  sortLabel = 'Sort',
  selectAllLabel = 'Select all',
}: RecordListProps<Row>) {
  const [orders, setOrders] = useState<Record<string, SortOrder>>({})

  const allColumns = flattenColumns(columns)
  const primaryIndex = primaryKey
    ? Math.max(
        0,
        allColumns.findIndex((column) => keyOfColumn(column, 0) === primaryKey),
      )
    : 0
  const primary = allColumns[primaryIndex]
  const facts = allColumns.filter((_, index) => index !== primaryIndex && keyOfColumn(_, index) !== 'actions')
  const actions = allColumns.filter((column) => keyOfColumn(column, 0) === 'actions')
  const sortable = allColumns.filter((column) => column.sorter)
  const keys = rows.map((row, index) => keyOfRow(row, index, rowKey))
  const selected = rowSelection?.selectedRowKeys ?? []
  const disabledKeys = new Set<Key>()
  rows.forEach((row, index) => {
    if (rowSelection?.getCheckboxProps?.(row)?.disabled === true) disabledKeys.add(keys[index])
  })
  const selectableKeys = keys.filter((key) => !disabledKeys.has(key))
  const allSelected = selectableKeys.length > 0 && selectableKeys.every((key) => selected.includes(key))
  const someSelected = selectableKeys.some((key) => selected.includes(key))

  const applySelection = (next: Key[], type: 'all' | 'none' | 'single') => {
    const nextRows = rows.filter((_, index) => next.includes(keys[index]))
    rowSelection?.onChange?.(next, nextRows, { type })
  }

  const listLabel = titleText(primary?.title) || undefined
  const toolbar =
    sortable.length === 0 && !rowSelection ? null : (
      <div className="kv-record-toolbar">
        {rowSelection ? (
          <span className="kv-record-toolbar__select">
            <Checkbox
              aria-label={selectAllLabel}
              checked={allSelected}
              indeterminate={someSelected && !allSelected}
              disabled={selectableKeys.length === 0}
              onChange={(event) =>
                applySelection(
                  event.target.checked
                    ? [...new Set([...selected, ...selectableKeys])]
                    : selected.filter((key) => !selectableKeys.includes(key)),
                  event.target.checked ? 'all' : 'none',
                )
              }
            />
          </span>
        ) : null}
        {sortable.length > 0 ? (
          <div className="kv-record-toolbar__sort" role="group" aria-label={sortLabel}>
            {sortable.map((column) => {
              const columnKey = keyOfColumn(column, allColumns.indexOf(column))
              const order = column.sortOrder ?? orders[columnKey] ?? null
              return (
                <Button
                  key={columnKey}
                  size="small"
                  className={`kv-record-toolbar__sort-btn${order ? ' is-sorted' : ''}`}
                  aria-label={titleText(column.title) || columnKey}
                  aria-pressed={order !== null}
                  onClick={() => {
                    const next = nextOrder(order)
                    setOrders((previous) => ({ ...previous, [columnKey]: next }))
                    onChange?.(...sortPayload(column, columnKey, next, allColumns, rows, pagination))
                  }}
                >
                  {titleText(column.title) || columnKey}
                  <span className="kv-record-toolbar__arrow" aria-hidden="true">
                    {order === 'ascend' ? '↑' : order === 'descend' ? '↓' : '↕'}
                  </span>
                  {order ? (
                    <span className="kv-sr-only">
                      {order === 'ascend' ? ', ascending' : ', descending'}
                    </span>
                  ) : null}
                </Button>
              )
            })}
          </div>
        ) : null}
      </div>
    )

  if (skeleton) {
    return (
      <div className="kv-record-list-wrap">
        {toolbar}
        <ul
          className="kv-record-list kv-record-list--skeleton"
          role="list"
          aria-label={listLabel}
          aria-busy="true"
        >
          {Array.from({ length: skeletonRows }, (_, cardIndex) => (
            <li className="kv-record-card kv-record-card--skeleton" key={cardIndex} aria-hidden="true">
              <div className="kv-record-card__head">
                <span className="kv-skel kv-skel--check" />
                <span className="kv-skel kv-skel--title" />
                {cardIndex === 0 ? <span className="kv-sr-only">{label}</span> : null}
              </div>
              <dl className="kv-record-card__facts">
                {facts.map((column, factIndex) => (
                  <div className="kv-record-card__fact" key={keyOfColumn(column, factIndex)}>
                    <dt>
                      <span className="kv-skel" style={{ width: '70%' }} />
                    </dt>
                    <dd>
                      <span className="kv-skel" style={{ width: `${[92, 66, 78, 54][factIndex % 4]}%` }} />
                    </dd>
                  </div>
                ))}
              </dl>
              {actions.length > 0 ? (
                <div className="kv-record-card__actions">
                  <span className="kv-skel kv-skel--action" />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <div className="kv-record-list-wrap">
        {toolbar}
        <ul className="kv-record-list" role="list" aria-label={listLabel}>
          <li className="kv-record-card kv-record-card--empty">{empty}</li>
        </ul>
      </div>
    )
  }

  return (
    <div className="kv-record-list-wrap">
      {toolbar}
      <ul className="kv-record-list" role="list" aria-label={listLabel}>
        {rows.map((row, index) => {
          const key = keys[index]
          const rowProps: HTMLAttributes<HTMLLIElement> | undefined = onRow?.(row, index)
          const checkboxProps = rowSelection?.getCheckboxProps?.(row)
          return (
            <li
              {...rowProps}
              key={key}
              className={['kv-record-card', rowProps?.className].filter(Boolean).join(' ')}
            >
              <div className="kv-record-card__head">
                {rowSelection ? (
                  <span className="kv-record-card__select">
                    <Checkbox
                      aria-label={`${selectAllLabel}: ${titleText(primary?.title) || String(key)}`}
                      checked={selected.includes(key)}
                      disabled={checkboxProps?.disabled === true}
                      onChange={(event) =>
                        applySelection(
                          event.target.checked
                            ? [...new Set([...selected, key])]
                            : selected.filter((item) => item !== key),
                          'single',
                        )
                      }
                    />
                  </span>
                ) : null}
                <div className="kv-record-card__title">{primary ? cellContent(primary, row, index) : null}</div>
              </div>
              <dl className="kv-record-card__facts">
                {facts.map((column) => {
                  const factKey = keyOfColumn(column, allColumns.indexOf(column))
                  return (
                    <div className="kv-record-card__fact" key={factKey}>
                      <dt>{titleText(column.title)}</dt>
                      <dd>{cellContent(column, row, index)}</dd>
                    </div>
                  )
                })}
              </dl>
              {actions.length > 0 ? (
                <div className="kv-record-card__actions">
                  {actions.map((column) => (
                    <div className="kv-record-card__action" key={keyOfColumn(column, allColumns.indexOf(column))}>
                      {cellContent(column, row, index)}
                    </div>
                  ))}
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
