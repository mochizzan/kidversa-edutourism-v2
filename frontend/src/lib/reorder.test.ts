/**
 * Sequence planning for the master forms (Urutan / sort_order).
 *
 * The API stores sort_order as a plain number, so a "move to position N"
 * must be decomposed into sibling writes. These tests pin the decomposition
 * itself: the moved row is written by the form's own POST/PATCH, and only
 * the siblings whose position changes are returned here.
 */
import { describe, expect, it } from 'vitest'
import { planSequence } from './reorder'

interface Row {
  id: number
  sort_order: number
}

const row = (id: number, sortOrder: number): Row => ({ id, sort_order: sortOrder })

const FIVE: Row[] = [
  row(1, 1),
  row(2, 2),
  row(3, 3),
  row(4, 4),
  row(5, 5),
]

describe('planSequence', () => {
  it('moves the fifth item to third, shifting the third and fourth items down', () => {
    expect(planSequence(FIVE, 5, 3)).toEqual([
      { id: 3, sort_order: 4 },
      { id: 4, sort_order: 5 },
    ])
  })

  it('moves the second item to fourth, shifting the third and fourth items up', () => {
    expect(planSequence(FIVE, 2, 4)).toEqual([
      { id: 3, sort_order: 2 },
      { id: 4, sort_order: 3 },
    ])
  })

  it('plans a create by shifting existing rows around a virtual new row', () => {
    expect(planSequence(FIVE.slice(0, 4), null, 3)).toEqual([
      { id: 3, sort_order: 4 },
      { id: 4, sort_order: 5 },
    ])
    expect(planSequence(FIVE.slice(0, 4), null, 5)).toEqual([])
  })

  it('returns an empty plan when the row is already at the requested position', () => {
    expect(planSequence(FIVE, 5, 5)).toEqual([])
  })

  it('rejects targets outside 1..N and ids outside the scope', () => {
    expect(planSequence(FIVE, 5, 0)).toBeNull()
    expect(planSequence(FIVE, 5, 6)).toBeNull()
    expect(planSequence(FIVE, 5, 1.5)).toBeNull()
    expect(planSequence(FIVE, 99, 3)).toBeNull()
    expect(planSequence(FIVE.slice(0, 4), null, 6)).toBeNull()
  })

  it('normalizes duplicates and gaps among the rows it shifts', () => {
    const duplicated: Row[] = [row(1, 1), row(2, 2), row(3, 3), row(4, 3), row(5, 4)]
    expect(planSequence(duplicated, 5, 3)).toEqual([
      { id: 3, sort_order: 4 },
      { id: 4, sort_order: 5 },
    ])
  })
})
