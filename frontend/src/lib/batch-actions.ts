/**
 * Typed client for the session batch actions (AI narrative generation, AI
 * mission suggestions, and link revocation).
 *
 * All calls go through `api.post` so the usual envelope rules apply: HTTP 200
 * with `{data}` / `{error:{code,message}}`, Bearer + X-School-ID headers, and
 * an X-Idempotency-Key on every mutating POST. API errors are NOT swallowed —
 * the caller decides how to mark failed rows.
 */

import { ApiError, api, errorCode } from './api'

export interface BatchTarget {
  child_id: number
  session_topic_id: number
}

export interface BatchActionItemResult {
  child_id: number
  session_topic_id: number
  status: string // 'GENERATED' | 'SUGGESTED' | 'FAILED' | 'REVOKED'
  code?: string
  text?: string
  model?: string
  generated_at?: string
  missions?: Array<{ mission_id: number; name: string; probability: number }>
}

/** `{ data: { items: […] } }` — the shared batch response envelope. */
interface BatchEnvelope {
  items?: BatchActionItemResult[] | null
}

async function postBatch(
  path: string,
  items: BatchTarget[],
): Promise<BatchActionItemResult[]> {
  if (!Array.isArray(items)) return []
  const result = await api.post<BatchEnvelope & { status?: string }>(
    path,
    { items },
    { idempotencyKey: crypto.randomUUID() },
  )
  // A replay while the first attempt is still running carries no items yet —
  // surface it instead of marking every row with a misleading INTERNAL code.
  if (result?.status === 'IN_PROGRESS') {
    throw new ApiError('STATE_CONFLICT', 'Batch still running')
  }
  // A missing/null items array is not an error — treat it as an empty result.
  return Array.isArray(result?.items) ? result.items : []
}

/** POST /api/sessions/:sid/batch-narrative — generate narratives for many rows. */
export function batchGenerateNarrative(
  sid: string,
  items: BatchTarget[],
): Promise<BatchActionItemResult[]> {
  return postBatch(`/api/sessions/${sid}/batch-narrative`, items)
}

/** POST /api/sessions/:sid/batch-missions/suggest — AI mission picks for many rows. */
export function batchSuggestMissions(
  sid: string,
  items: BatchTarget[],
): Promise<BatchActionItemResult[]> {
  return postBatch(`/api/sessions/${sid}/batch-missions/suggest`, items)
}

export interface RevokeTarget {
  /** Stable caller-side id, e.g. `${child_id}:${session_topic_id}`. */
  key: string
  token: string
}

export interface RevokeResult {
  key: string
  ok: boolean
  code?: string
}

/**
 * Revoke public links in parallel via the existing per-token endpoint. Revokes
 * are intentionally NOT rate-limited. Every failure is captured per target:
 * the aggregate promise never rejects and results keep the input order.
 */
export async function batchRevokeLinks(targets: RevokeTarget[]): Promise<RevokeResult[]> {
  const list = Array.isArray(targets) ? targets : []
  const settled = await Promise.allSettled(
    list.map((target) =>
      api.post(`/api/public-links/${encodeURIComponent(target.token)}/revoke`),
    ),
  )
  return settled.map((outcome, index) =>
    outcome.status === 'fulfilled'
      ? { key: list[index].key, ok: true }
      : { key: list[index].key, ok: false, code: errorCode(outcome.reason) },
  )
}

const SAFE_BASE = 'http://localhost'

/**
 * Extract `?token=` from an absolute public link URL. Relative URLs resolve
 * against a safe base; malformed URLs or a missing/empty token yield null.
 */
export function tokenFromUrl(url: string): string | null {
  if (typeof url !== 'string' || url === '') return null
  try {
    const token = new URL(url, SAFE_BASE).searchParams.get('token')
    return token ? token : null
  } catch {
    return null
  }
}
