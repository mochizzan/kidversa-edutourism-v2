/**
 * Sequence planning for master forms (F-04 "Urutan" / sort_order).
 *
 * The API treats sort_order as a plain number: a PATCH writes one row and
 * never shifts its siblings. To move a row to position N, the caller must
 * therefore write the row itself (its POST/PATCH already does that) plus
 * every sibling whose position changes. `planSequence` computes exactly that
 * sibling write set from the current scope, ordered by (sort_order, id) —
 * the same order the API list endpoints use.
 *
 * The moved row is excluded from the plan: its own mutation carries the new
 * sort_order. `movedId: null` means "a row is being created", so the scope
 * has one more row after the write than it has now.
 */

export interface OrderedRow {
  id: number
  sort_order: number
}

export interface OrderChange {
  id: number
  sort_order: number
}

/**
 * Return the sibling writes needed to place `movedId` at 1-based `target`,
 * or null when the request is invalid (out-of-range target, id not in scope).
 * Rows already at their target position are omitted, so a plan is minimal.
 */
export function planSequence(
  rows: OrderedRow[],
  movedId: number | null,
  target: number,
): OrderChange[] | null {
  const count = rows.length + (movedId === null ? 1 : 0)
  if (!Number.isInteger(target) || target < 1 || target > count) return null

  const from = movedId === null ? -1 : rows.findIndex((item) => item.id === movedId)
  if (movedId !== null && from < 0) return null

  const ordered = movedId === null ? [...rows] : rows.filter((item) => item.id !== movedId)
  // For a create the new row does not have an id yet; a sentinel keeps it in
  // the slot without producing a write (the POST writes its sort_order).
  const inserted = movedId === null ? { id: -1, sort_order: -1 } : rows[from]!
  ordered.splice(target - 1, 0, inserted)

  const changes: OrderChange[] = []
  ordered.forEach((item, index) => {
    if (item.id === -1 || item.id === movedId) return
    const next = index + 1
    if (item.sort_order !== next) changes.push({ id: item.id, sort_order: next })
  })
  return changes
}
