/**
 * RecordList in isolation: the card renderer keeps every column, reuses the
 * column's own render (links/pills/popconfirms), forwards onRow and mirrors
 * rowSelection / sorting.
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { MouseEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { TableProps } from 'antd'
import RecordList from './RecordList'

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
  {
    title: 'Status',
    dataIndex: 'status',
    key: 'status',
    // BatchSendPanel keeps RowActions inside a non-actions cell render.
    render: (value: string) => (
      <span>
        {value} <button type="button" className="kv-row-action" aria-label="Copy">C</button>
      </span>
    ),
  },
  {
    title: 'Actions',
    key: 'actions',
    render: () => <button type="button" aria-label="Open">Open</button>,
  },
]

describe('RecordList card rendering', () => {
  it('puts the primary column in the head and every other column in facts', () => {
    render(<RecordList<Row> columns={columns} rows={rows} rowKey="id" label="Loading" />)

    expect(screen.getByRole('list')).toHaveClass('kv-record-list')
    const cards = document.querySelectorAll('.kv-record-card')
    expect(cards).toHaveLength(2)
    expect(within(cards[0] as HTMLElement).getByRole('link', { name: 'Alpha' })).toBeInTheDocument()

    const dl = cards[0].querySelector('.kv-record-card__facts') as HTMLElement
    expect(dl).toHaveTextContent('Program')
    expect(dl).toHaveTextContent('Science')
    expect(dl).toHaveTextContent('Active')
    expect(within(dl).getByRole('button', { name: 'Copy' })).toBeInTheDocument()
    expect(dl.textContent).not.toContain('Alpha')

    const footer = cards[0].querySelector('.kv-record-card__actions') as HTMLElement
    expect(within(footer).getByRole('button', { name: 'Open' })).toBeInTheDocument()
    expect(document.querySelectorAll('.kv-record-card__facts .kv-row-action')).toHaveLength(2)
  })

  it('forwards onRow onto the li and keeps the link/button guard', () => {
    const onClick = vi.fn()
    const onRow = (row: Row) => ({
      className: 'kv-gallery-row',
      onClick: (event: MouseEvent<HTMLElement>) => {
        if ((event.target as HTMLElement).closest('a, button')) return
        onClick(row.id)
      },
    })
    render(<RecordList<Row> columns={columns} rows={rows} rowKey="id" label="Loading" onRow={onRow} />)

    const card = document.querySelectorAll('.kv-record-card')[0] as HTMLElement
    expect(card).toHaveClass('kv-gallery-row')
    fireEvent.click(card)
    expect(onClick).toHaveBeenCalledWith(1)

    fireEvent.click(within(card).getByRole('link', { name: 'Alpha' }))
    fireEvent.click(within(card).getByRole('button', { name: 'Open' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('selects rows with disabled checkbox props and a select-all control', async () => {
    const onChange = vi.fn()
    render(
      <RecordList<Row>
        columns={columns}
        rows={rows}
        rowKey="id"
        label="Loading"
        rowSelection={{
          selectedRowKeys: [1],
          onChange,
          getCheckboxProps: (row) => ({ disabled: row.id === 2 }),
        }}
      />,
    )

    const boxes = screen.getAllByRole('checkbox')
    expect(boxes).toHaveLength(3)
    expect(boxes[0]).toBeChecked()
    expect(boxes[1]).toBeChecked()
    expect(boxes[2]).toBeDisabled()
    fireEvent.click(boxes[0])
    expect(onChange).toHaveBeenCalledWith([], expect.any(Array), { type: 'none' })
  })

  it('renders card skeleton slots with the loading label', () => {
    render(
      <RecordList<Row>
        columns={columns}
        rows={[]}
        rowKey="id"
        label="Memuat…"
        skeleton
        skeletonRows={4}
      />,
    )

    expect(document.querySelectorAll('.kv-record-card--skeleton')).toHaveLength(4)
    expect(screen.getByText('Memuat…')).toHaveClass('kv-sr-only')
    expect(document.querySelector('.kv-record-card__facts')).not.toBeNull()
    expect(document.querySelector('.kv-record-card__actions')).not.toBeNull()
  })

  it('renders the empty node inside the list', () => {
    render(
      <RecordList<Row> columns={columns} rows={[]} rowKey="id" label="Loading" empty={<p>Nothing</p>} />,
    )
    expect(screen.getByText('Nothing')).toBeInTheDocument()
    expect(screen.getByRole('list')).toBeInTheDocument()
  })
})
