// The session list as one flat keyed sequence (phone-motion D4): a header per non-empty column
// (`header:<column>`) and a row per session (its id), in column order. One parent for every row
// makes a column change a move, not an unmount and a mount. Pure: the screen animates, this orders.
import type { RemoteSession } from '@shared/remote/protocol'
import { motion } from '../ui/tokens'
import { COLUMN_ORDER, type ColumnKey } from './sessionModel'

export type Columns = Record<ColumnKey, RemoteSession[]>

export type ListEntry =
  | { key: `header:${ColumnKey}`; column: ColumnKey; count: number }
  | { key: string; column: ColumnKey; session: RemoteSession }

export function listEntries(columns: Columns): ListEntry[] {
  return COLUMN_ORDER.filter((column) => columns[column].length > 0).flatMap(
    (column): ListEntry[] => [
      { key: `header:${column}` as const, column, count: columns[column].length },
      ...columns[column].map((session) => ({ key: session.id, column, session }))
    ]
  )
}

/** The first show's entering delay: `motion.stagger` per entry, the last `staggerCap` share one. */
export function entryDelay(index: number): number {
  return Math.min(index, motion.staggerCap - 1) * motion.stagger
}

/** Each shown session's column, by id: what the pop compares between two renders. */
export function columnsById(columns: Columns): Record<string, ColumnKey> {
  return Object.fromEntries(
    COLUMN_ORDER.flatMap((column) => columns[column].map((s) => [s.id, column]))
  )
}

/** Ids that moved into Needs you from another column. A new id (absent in `prev`) never pops. */
export function poppedIds(
  prev: Record<string, ColumnKey>,
  next: Record<string, ColumnKey>
): string[] {
  return Object.keys(next).filter((id) => {
    const was = prev[id]
    return was !== undefined && was !== 'needs-you' && next[id] === 'needs-you'
  })
}
