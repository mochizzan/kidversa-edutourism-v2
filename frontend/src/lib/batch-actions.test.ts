/**
 * Focused tests for the batch-action client: endpoints/bodies/envelope unwrap,
 * non-swallowed API errors, parallel per-target revoke results, and token
 * extraction from public link URLs.
 */
import { describe, expect, it } from 'vitest'
import { http } from 'msw'
import { ApiError } from './api'
import {
  batchGenerateNarrative,
  batchRevokeLinks,
  batchSuggestMissions,
  tokenFromUrl,
  type BatchTarget,
  type RevokeTarget,
} from './batch-actions'
import { server } from '../test/setup'
import { fail, ok } from '../test/handlers'

const items: BatchTarget[] = [
  { child_id: 11, session_topic_id: 22 },
  { child_id: 33, session_topic_id: 44 },
]

describe('batch AI actions', () => {
  it('posts {items} to the narrative endpoint and unwraps data.items', async () => {
    let body: unknown
    let idem: string | null = null
    server.use(
      http.post('/api/sessions/7/batch-narrative', async ({ request }) => {
        body = await request.json()
        idem = request.headers.get('X-Idempotency-Key')
        return ok({
          items: [
            { child_id: 11, session_topic_id: 22, status: 'GENERATED', text: 'Cerita', model: 'gemini' },
          ],
        })
      }),
    )

    await expect(batchGenerateNarrative('7', items)).resolves.toEqual([
      { child_id: 11, session_topic_id: 22, status: 'GENERATED', text: 'Cerita', model: 'gemini' },
    ])
    expect(body).toEqual({ items })
    expect(idem).toBeTruthy()
  })

  it('posts {items} to the mission-suggest endpoint and unwraps data.items', async () => {
    let body: unknown
    server.use(
      http.post('/api/sessions/7/batch-missions/suggest', async ({ request }) => {
        body = await request.json()
        return ok({
          items: [
            {
              child_id: 33,
              session_topic_id: 44,
              status: 'SUGGESTED',
              missions: [{ mission_id: 5, name: 'Misi', probability: 0.8 }],
            },
          ],
        })
      }),
    )

    await expect(batchSuggestMissions('7', items)).resolves.toEqual([
      {
        child_id: 33,
        session_topic_id: 44,
        status: 'SUGGESTED',
        missions: [{ mission_id: 5, name: 'Misi', probability: 0.8 }],
      },
    ])
    expect(body).toEqual({ items })
  })

  it('returns [] when the response items array is null or missing', async () => {
    server.use(http.post('/api/sessions/7/batch-narrative', () => ok({ items: null })))
    await expect(batchGenerateNarrative('7', items)).resolves.toEqual([])

    server.use(http.post('/api/sessions/7/batch-narrative', () => ok({})))
    await expect(batchGenerateNarrative('7', items)).resolves.toEqual([])
  })

  it('propagates API errors so the caller can mark rows failed', async () => {
    server.use(http.post('/api/sessions/7/batch-narrative', () => fail('VALIDATION')))
    const error = await batchGenerateNarrative('7', items).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'VALIDATION' })
  })

  it('surfaces an IN_PROGRESS idempotency replay instead of an empty result', async () => {
    server.use(http.post('/api/sessions/7/batch-narrative', () => ok({ status: 'IN_PROGRESS' })))
    const error = await batchGenerateNarrative('7', items).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'STATE_CONFLICT' })
  })
})

describe('batchRevokeLinks', () => {
  it('fires all revokes in parallel and maps success/failure per target in order', async () => {
    const seen: string[] = []
    server.use(
      http.post(/\/api\/public-links\/.+\/revoke$/, ({ request }) => {
        const pathname = new URL(request.url).pathname
        seen.push(pathname)
        return pathname.includes('/bad/revoke') ? fail('LINK_NOT_FOUND') : ok({})
      }),
    )

    const targets: RevokeTarget[] = [
      { key: '11:22', token: 'good/one' },
      { key: '33:44', token: 'bad' },
      { key: '55:66', token: 'good/two' },
    ]
    await expect(batchRevokeLinks(targets)).resolves.toEqual([
      { key: '11:22', ok: true },
      { key: '33:44', ok: false, code: 'LINK_NOT_FOUND' },
      { key: '55:66', ok: true },
    ])
    expect(seen).toHaveLength(3)
    // Tokens are URL-encoded in the path (a slash becomes %2F).
    expect(seen[0]).toBe('/api/public-links/good%2Fone/revoke')
  })

  it('never rejects the aggregate, even when every revoke fails', async () => {
    server.use(
      http.post(/\/api\/public-links\/.+\/revoke$/, () => fail('LINK_NOT_FOUND')),
    )
    await expect(
      batchRevokeLinks([
        { key: 'a', token: 'x' },
        { key: 'b', token: 'y' },
      ]),
    ).resolves.toEqual([
      { key: 'a', ok: false, code: 'LINK_NOT_FOUND' },
      { key: 'b', ok: false, code: 'LINK_NOT_FOUND' },
    ])
  })
})

describe('tokenFromUrl', () => {
  it('reads ?token= from absolute and relative public URLs', () => {
    expect(tokenFromUrl('https://public.example.com/view/report?token=abc123')).toBe('abc123')
    expect(tokenFromUrl('/view/report?token=relative')).toBe('relative')
    expect(tokenFromUrl('view/report?token=short&mode=1')).toBe('short')
    expect(tokenFromUrl('https://public.example.com/view/report?token=a%2Bb')).toBe('a+b')
  })

  it('returns null for missing/empty tokens, malformed URLs and empty input', () => {
    expect(tokenFromUrl('https://public.example.com/view/report')).toBeNull()
    expect(tokenFromUrl('/view/report?token=')).toBeNull()
    expect(tokenFromUrl('http://[malformed')).toBeNull()
    expect(tokenFromUrl('')).toBeNull()
  })
})
