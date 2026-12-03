/**
 * Responsive table engine: table mode stays byte-for-byte the same at/above
 * 880px; card mode is forced here with the `containerWidth` test hook (jsdom's
 * ResizeObserver is a no-op and innerWidth is 1024).
 */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { TableProps } from 'antd'
import DataTable, { RECORD_BREAKPOINT } from './DataTable'

interface Row {
  id: number
  name: string
  program: string
  status: string
}

const rows: Row[] = [
  { id: 1, name: 'Alpha', program: 'Science', status: 'Active' },
  { id: 2, name: 'Beta', program: 'Arts', status: 'Draft' },
]

const columns: TableProps<Row>['columns'] = [
  {
    title: 'Name',
    dataIndex: 'name',
    key: 'name',
    render: (value: string) => <a href={`/${value}`}>{value}</a>,
  },
  { title: 'Program', dataIndex: 'program', key: 'program' },
  { title: 'Status', dataIndex: 'status', key: 'status', render: (value: string) => <span>{value}</span> },
  {
    title: 'Actions',
    key: 'actions',
    render: () => <button type="button" aria-label="Open">Open</button>,
  },
]

describe('DataTable representation switch', () => {
  it('keeps the antd table unchanged at the 1024px container width', () => {
    render(
      <DataTable<Row>
        columns={columns}
        dataSource={rows}
        rowKey="id"
        pagination={false}
        containerWidth={1024}
      />,
    )

    expect(RECORD_BREAKPOINT).toBe(880)
    // antd mirrors the sticky header into a second table; both belong to the
    // table branch, and neither appears in card mode.
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('columnheader')).toHaveLength(4)
    expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(2)
    expect(document.querySelector('ul.kv-record-list')).toBeNull()
  })

  it('renders one semantic list of cards with every column below the threshold', () => {
    render(
      <DataTable<Row>
        columns={columns}
        dataSource={rows}
        rowKey="id"
        pagination={false}
        containerWidth={700}
        mobilePrimary="name"
      />,
    )

    expect(screen.getByRole('list')).toHaveClass('kv-record-list')
    expect(document.querySelectorAll('.kv-record-card')).toHaveLength(2)
    // Primary is the title, not a repeated fact.
    expect(screen.getByRole('link', { name: 'Alpha' })).toBeInTheDocument()
    expect(document.querySelectorAll('.kv-record-card__fact dt')).toHaveLength(4)
    expect(screen.getByText('Science')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('Draft')).toBeInTheDocument()
    // Actions live in the footer and are never duplicated by a hidden table.
    expect(screen.queryByRole('table')).toBeNull()
    expect(document.querySelectorAll('.kv-record-card__actions')).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(2)
  })

  it('wires card checkboxes to getCheckboxProps and onChange', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(
      <DataTable<Row>
        columns={columns}
        dataSource={rows}
        rowKey="id"
        pagination={false}
        containerWidth={700}
        rowSelection={{
          selectedRowKeys: [1],
          onChange,
          getCheckboxProps: (row) => ({ disabled: row.id === 2 }),
        }}
      />,
    )

    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(3) // select-all + two row checkboxes
    expect(checkboxes[1]).toBeChecked()
    expect(checkboxes[2]).toBeDisabled()
    await user.click(checkboxes[1])
    expect(onChange).toHaveBeenCalledWith([], expect.any(Array), { type: 'single' })
  })

  it('uses card-shaped skeleton slots on first load in card mode', () => {
    render(
      <DataTable<Row>
        columns={columns}
        loading
        skeletonRows={3}
        containerWidth={700}
      />,
    )

    expect(document.querySelectorAll('.kv-record-card--skeleton')).toHaveLength(3)
    expect(document.querySelector('.kv-record-list--skeleton')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('table')).toBeNull()
    expect(document.querySelector('.kv-table-skeleton')).toBeNull()
  })

  it('keeps the table skeleton at 1024px', () => {
    render(
      <DataTable<Row>
        columns={columns}
        loading
        skeletonRows={3}
        containerWidth={1024}
      />,
    )

    expect(document.querySelector('.kv-table-skeleton')).not.toBeNull()
    expect(document.querySelector('.kv-record-list')).toBeNull()
  })

  it('renders the caller empty node inside the list', () => {
    render(
      <DataTable<Row>
        columns={columns}
        dataSource={[]}
        containerWidth={700}
        empty={<div>No rows here</div>}
      />,
    )

    expect(screen.getByText('No rows here')).toBeInTheDocument()
    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(document.querySelector('.kv-record-card--empty')).not.toBeNull()
  })

  it('exposes sorting in card mode through onChange with the table signature', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    const sortColumns: TableProps<Row>['columns'] = [
      { title: 'Name', dataIndex: 'name', key: 'name', sorter: true },
      { title: 'Actions', key: 'actions', render: () => null },
    ]
    render(
      <DataTable<Row>
        columns={sortColumns}
        dataSource={rows}
        rowKey="id"
        pagination={false}
        containerWidth={700}
        onChange={onChange}
      />,
    )

    const sortButton = screen.getByRole('button', { name: /Name/ })
    // `aria-sort` is only valid on columnheader/rowheader; a button exposes its
    // state through aria-pressed plus an sr-only direction word instead.
    expect(sortButton).toHaveAttribute('aria-pressed', 'false')
    await user.click(sortButton)
    expect(sortButton).toHaveAttribute('aria-pressed', 'true')
    expect(sortButton).toHaveTextContent('ascending')
    expect(onChange).toHaveBeenCalledTimes(1)
    const [pagination, filters, sorter, extra] = onChange.mock.calls[0] as unknown[]
    expect(pagination).toBeDefined()
    expect(filters).toEqual({})
    expect(sorter).toMatchObject({ order: 'ascend', columnKey: 'name' })
    expect(extra).toMatchObject({ action: 'sort' })
  })

  it('announces a mode flip politely', () => {
    const props = { columns, dataSource: rows, rowKey: 'id' as const, pagination: false as const }
    const { rerender } = render(<DataTable<Row> {...props} containerWidth={1024} />)
    // antd mirrors the sticky header into a second table; both belong to the
    // table branch, and neither appears in card mode.
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0)

    rerender(<DataTable<Row> {...props} containerWidth={700} />)
    expect(screen.getByText('Tampilan daftar kartu')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('falls back to innerWidth and then measures a ResizeObserver callback', async () => {
    let callback: ResizeObserverCallback | undefined
    class StubObserver {
      constructor(cb: ResizeObserverCallback) {
        callback = cb
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    vi.stubGlobal('ResizeObserver', StubObserver)

    render(<DataTable<Row> columns={columns} dataSource={rows} rowKey="id" pagination={false} />)
    // antd mirrors the sticky header into a second table; both belong to the
    // table branch, and neither appears in card mode.
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0) // jsdom innerWidth = 1024

    const wrapper = document.querySelector('.kv-table') as HTMLElement
    Object.defineProperty(wrapper, 'clientWidth', { configurable: true, value: 700 })
    await act(async () => {
      callback?.([] as ResizeObserverEntry[], {} as ResizeObserver)
    })

    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('list')).toBeInTheDocument()
  })
})
