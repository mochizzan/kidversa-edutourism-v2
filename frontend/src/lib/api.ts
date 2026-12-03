/**
 * HTTP client for the Kidversa API (spec 01§8 / 02§2).
 *
 * - Every /api/* and /public/* response is an envelope: `{data}` or
 *   `{error:{code,message}}` (HTTP 500 only for unhandled faults, same
 *   envelope shape). We branch on the envelope, NEVER on HTTP status.
 * - Access token lives in MEMORY (module var); auth context sets it.
 * - X-School-ID is read from localStorage `kv-school` on every
 *   authenticated call; /public/* gets neither auth header.
 * - X-Idempotency-Key is auto-generated (crypto.randomUUID) for POSTs
 *   unless the caller supplies one.
 * - On INVALID_TOKEN the client refreshes once (POST /api/auth/refresh)
 *   and retries the original request exactly once — no loop.
 * - On RATE_LIMITED the Retry-After header (seconds) is exposed as
 *   ApiError.retryAfter; waiting/behaviour is the caller's decision.
 * - `api.streamPost()` is the SSE companion: same POST headers/envelope
 *   semantics, but it parses a `text/event-stream` body (`delta` / `done` /
 *   `error` frames) instead of a single JSON envelope. A JSON handshake is
 *   handled exactly like `call()` — including the older-server `{data}`
 *   fallback, which resolves directly with no stream.
 */

export class ApiError extends Error {
  readonly code: string
  /** Seconds from the Retry-After header (RATE_LIMITED only). */
  readonly retryAfter?: number
  /**
   * Extra keys the server attached to `{error:{…}}` beyond code/message —
   * e.g. HAS_OPEN_GROUPS carries `groups:[{gid, session_id, session_name}]`
   * (spec 06 E31 "+ list"). Pure passthrough; branch on `.code` as before.
   */
  readonly details?: Record<string, unknown>

  constructor(
    code: string,
    message: string,
    retryAfter?: number,
    details?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.retryAfter = retryAfter
    this.details = details
  }
}

/**
 * ONE envelope-code extraction (004d): ApiError → its code, anything else →
 * INTERNAL. Branch on the envelope code, never on HTTP status.
 */
export function errorCode(e: unknown): string {
  return e instanceof ApiError ? e.code : 'INTERNAL'
}

export interface PageMeta {
  page: number
  per_page: number
  total: number
}

/** Paged list envelope: `{data:[…], meta:{page,per_page,total}}`. */
export interface Paged<T> {
  data: T[]
  meta: PageMeta
}

/** Query params for list(): paging keys + equality filters. Empty values are omitted. */
export type ListParams = Record<string, string | number | boolean | null | undefined>

interface Envelope<T> {
  data: T
  meta?: PageMeta
}

interface CallOptions {
  params?: ListParams
  /** JSON request body (sets Content-Type: application/json). */
  json?: unknown
  /** multipart body; mutually exclusive with `json` (browser sets the boundary). */
  form?: FormData
  idempotencyKey?: string
  signal?: AbortSignal
  /** Internal: skip refresh-once (used by the refresh call itself). */
  skipAuthRefresh?: boolean
}

let accessToken: string | null = null
let sessionSchoolId: number | null = null
let sessionExpiredHandler: (() => void) | null = null
let refreshInFlight: Promise<string | null> | null = null

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function getAccessToken(): string | null {
  return accessToken
}

/** Canonical school id of the current session (spec 06 E7: SCHOOL_MISMATCH recovery). */
export function setSessionSchool(schoolId: number | null): void {
  sessionSchoolId = schoolId
}

/** Invoked when the session is unrecoverable (refresh got INVALID_TOKEN / ACCOUNT_INACTIVE). */
export function setSessionExpiredHandler(handler: (() => void) | null): void {
  sessionExpiredHandler = handler
}

/**
 * Report an unrecoverable session to the registered handler. The STREAM
 * client reports `ACCOUNT_INACTIVE` handshakes through this — lib/stream.ts
 * cannot see the module-private handler (REST invokes it inline in `call`).
 */
export function notifySessionExpired(): void {
  sessionExpiredHandler?.()
}

/**
 * Spec 06 E7 self-heal: `kv-school` drifted from the session's canonical
 * school — restore it. Returns true iff a drift was repaired (false when the
 * header already matches, or there is no session school to heal towards).
 * Shared by the REST retry path and the SSE handshake path.
 */
export function healSchoolHeader(): boolean {
  if (sessionSchoolId === null) return false
  if (localStorage.getItem('kv-school') === String(sessionSchoolId)) return false
  localStorage.setItem('kv-school', String(sessionSchoolId))
  return true
}

function buildUrl(path: string, params?: ListParams): string {
  if (!params) return path
  const usp = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    usp.set(key, String(value))
  }
  const qs = usp.toString()
  return qs ? `${path}?${qs}` : path
}

function buildHeaders(method: string, path: string, opts: CallOptions): Headers {
  const headers = new Headers({ Accept: 'application/json' })
  if (opts.json !== undefined) headers.set('Content-Type', 'application/json')
  // Authenticated = every /api call except refresh (W1 pin: cookie-only, no
  // Authorization/X-School-ID); /public/* carries neither header.
  const authenticated = !path.startsWith('/public') && path !== '/api/auth/refresh'
  if (authenticated) {
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    const school = localStorage.getItem('kv-school')
    if (school) headers.set('X-School-ID', school)
  }
  if (method === 'POST') {
    headers.set('X-Idempotency-Key', opts.idempotencyKey ?? crypto.randomUUID())
  }
  return headers
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds))
  const date = Date.parse(value)
  if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000))
  return undefined
}

type ErrorBody = { code?: unknown; message?: unknown } & Record<string, unknown>

/** One `{error:{…}}` → ApiError conversion, shared by REST and stream handshakes. */
function envelopeError(error: ErrorBody, res: Response): ApiError {
  const { code: rawCode, message: rawMessage, ...extraKeys } = error
  const code = typeof rawCode === 'string' ? rawCode : 'INTERNAL'
  const message = typeof rawMessage === 'string' ? rawMessage : code
  const retryAfter =
    code === 'RATE_LIMITED' ? parseRetryAfter(res.headers.get('Retry-After')) : undefined
  const details = Object.keys(extraKeys).length > 0 ? extraKeys : undefined
  return new ApiError(code, message, retryAfter, details)
}

async function call<T>(method: string, path: string, opts: CallOptions = {}): Promise<Envelope<T>> {
  const url = buildUrl(path, opts.params)
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: buildHeaders(method, path, opts),
      body: opts.form ?? (opts.json !== undefined ? JSON.stringify(opts.json) : undefined),
      signal: opts.signal,
      cache: 'no-store',
    })
  } catch {
    throw new ApiError('INTERNAL', 'network request failed')
  }

  let payload: unknown
  try {
    payload = await res.json()
  } catch {
    throw new ApiError('INTERNAL', `non-JSON response (HTTP ${res.status})`)
  }

  const env = payload as {
    data?: unknown
    error?: { code?: unknown; message?: unknown } & Record<string, unknown>
  } | null
  if (env && typeof env === 'object' && env.error) {
    const err = envelopeError(env.error, res)
    const code = err.code

    if (code === 'INVALID_TOKEN' && !opts.skipAuthRefresh && accessToken) {
      // Refresh once, then retry the original request exactly once.
      const token = await refreshAccessToken() // transient failures throw here (no logout)
      if (token) return call<T>(method, path, { ...opts, skipAuthRefresh: true })
      throw err // refresh was fatal: session already cleared
    }
    if (code === 'SCHOOL_MISMATCH' && healSchoolHeader()) {
      // Spec 06 E7: the header drifted from the session school — healSchoolHeader
      // restored it; retry once (self-terminating: the header now equals the
      // canonical school). No drift / no session school → terminal as before.
      return call<T>(method, path, { ...opts })
    }
    if (code === 'ACCOUNT_INACTIVE') sessionExpiredHandler?.()
    throw err
  }

  if (env && typeof env === 'object' && 'data' in env) return env as Envelope<T>
  throw new ApiError('INTERNAL', 'response is not a valid envelope')
}

/* ------------------------------------------------------------------ *
 * Streaming POST (SSE)
 * ------------------------------------------------------------------ */

export interface StreamHandlers {
  /** Called for each `delta` frame, in arrival order, with its text chunk. */
  onDelta(text: string): void
}

interface SseFrame {
  event: string
  data: string
}

/**
 * Incremental SSE frame parser over a fetch response body. SSE frames are
 * separated by a blank line; `data:` fields (possibly several, possibly split
 * across network chunks) join with `\n`. Handles CRLF, LF and bare CR, a CRLF
 * pair split across two reads, and a final frame without a trailing blank
 * line. The reader lock is always released (including on `for await` break).
 */
async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<SseFrame> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let event = ''
  const dataLines: string[] = []

  const takeFrame = (): SseFrame | null => {
    if (event === '' && dataLines.length === 0) return null
    const frame: SseFrame = { event: event || 'message', data: dataLines.join('\n') }
    event = ''
    dataLines.length = 0
    return frame
  }

  const handleLine = (raw: string): SseFrame | null => {
    if (raw === '') return takeFrame() // blank line = dispatch the frame
    if (raw.startsWith(':')) return null // heartbeat / comment
    const colon = raw.indexOf(':')
    const field = colon === -1 ? raw : raw.slice(0, colon)
    let value = colon === -1 ? '' : raw.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') dataLines.push(value)
    return null // id:/retry: are irrelevant to this request/response contract
  }

  function* consume(atEof: boolean): Generator<SseFrame> {
    for (;;) {
      let cut = -1
      let next = 0
      for (let i = 0; i < buffer.length; i += 1) {
        const char = buffer[i]
        if (char === '\n' || (char === '\r' && (atEof || i + 1 < buffer.length))) {
          cut = i
          next = char === '\r' && buffer[i + 1] === '\n' ? i + 2 : i + 1
          break
        }
        if (char === '\r' && !atEof && i + 1 === buffer.length) break // CRLF may span reads
      }
      if (cut === -1) return
      const frame = handleLine(buffer.slice(0, cut))
      buffer = buffer.slice(next)
      if (frame) yield frame
    }
  }

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      yield* consume(false)
    }
    buffer += decoder.decode() // flush a dangling multi-byte sequence
    yield* consume(true)
    if (buffer !== '') {
      const frame = handleLine(buffer) // last line, no line break
      buffer = ''
      if (frame) yield frame
    }
    const last = takeFrame() // last frame, no trailing blank line
    if (last) yield last
  } finally {
    reader.releaseLock()
  }
}

/**
 * POST that consumes an SSE response: `delta` → handlers.onDelta(chunk),
 * `done` → resolves with the returned payload, `error` → rejects with ApiError.
 *
 * Headers are exactly a normal POST's (Bearer + X-School-ID + auto
 * X-Idempotency-Key from `buildHeaders`), so the stream route needs no special
 * auth handling. If the server answers a JSON envelope instead (handshake
 * failure, or an older server without the stream route), the SAME envelope
 * rules as `call()` apply: INVALID_TOKEN refreshes and retries once,
 * SCHOOL_MISMATCH heals once, ACCOUNT_INACTIVE reports expiry, and a `{data}`
 * envelope resolves directly — that is the non-streaming fallback.
 * `opts.signal` aborts both the handshake and the body read.
 */
function streamPost<T>(
  path: string,
  handlers: StreamHandlers,
  opts: Omit<CallOptions, 'json' | 'params'> = {},
): Promise<T> {
  const attempt = async (skipRefresh: boolean): Promise<T> => {
    let res: Response
    try {
      res = await fetch(path, {
        method: 'POST',
        headers: buildHeaders('POST', path, { ...opts, skipAuthRefresh: skipRefresh }),
        cache: 'no-store',
        signal: opts.signal,
      })
    } catch (failure) {
      if (opts.signal?.aborted) throw failure // AbortSignal: propagate cancellation
      throw new ApiError('INTERNAL', 'network request failed')
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
    if (!contentType.includes('text/event-stream')) {
      // JSON handshake (failure or the older non-streaming route): branch on
      // the envelope, never on HTTP status — identical to call().
      let payload: unknown
      try {
        payload = await res.json()
      } catch {
        throw new ApiError('INTERNAL', `non-JSON response (HTTP ${res.status})`)
      }
      const env = payload as { data?: T; error?: ErrorBody } | null
      if (env && typeof env === 'object' && env.error) {
        const err = envelopeError(env.error, res)
        if (err.code === 'INVALID_TOKEN' && !skipRefresh && accessToken) {
          const token = await refreshAccessToken()
          if (token) return attempt(true)
          throw err // dead session: expiry handler already ran
        }
        if (err.code === 'SCHOOL_MISMATCH' && healSchoolHeader()) return attempt(true)
        if (err.code === 'ACCOUNT_INACTIVE') sessionExpiredHandler?.()
        throw err
      }
      if (env && typeof env === 'object' && 'data' in env) return env.data as T
      throw new ApiError('INTERNAL', 'response is not a valid envelope')
    }

    if (!res.body) throw new ApiError('INTERNAL', 'stream response has no body')

    const frameJson = (frame: SseFrame): Record<string, unknown> => {
      try {
        const value: unknown = JSON.parse(frame.data)
        if (value === null || typeof value !== 'object') throw new Error('not an object')
        return value as Record<string, unknown>
      } catch {
        throw new ApiError('INTERNAL', 'invalid stream frame payload')
      }
    }

    let done: T | null = null
    try {
      for await (const frame of sseEvents(res.body)) {
        if (frame.event === 'delta') {
          const data = frameJson(frame)
          if (typeof data.text === 'string') handlers.onDelta(data.text)
        } else if (frame.event === 'done') {
          const data = frameJson(frame)
          if (data.narrative === undefined || data.narrative === null) {
            throw new ApiError('INTERNAL', 'stream done frame missing narrative')
          }
          done = data.narrative as T
          break // the server closes right after `done`
        } else if (frame.event === 'error') {
          const data = frameJson(frame)
          const code = typeof data.code === 'string' ? data.code : 'INTERNAL'
          const message = typeof data.message === 'string' ? data.message : code
          const err = new ApiError(code, message)
          if (code === 'INVALID_TOKEN' && !skipRefresh && accessToken) {
            // Refresh once, restart the stream exactly once — no loop. The
            // caller restores its pre-stream text on failure, so any chunks
            // delivered before the error cannot survive a retry.
            const token = await refreshAccessToken()
            if (token) return attempt(true)
          }
          if (code === 'ACCOUNT_INACTIVE') sessionExpiredHandler?.()
          throw err
        }
      }
    } catch (failure) {
      if (opts.signal?.aborted) throw failure
      if (failure instanceof ApiError) throw failure
      throw new ApiError('INTERNAL', 'stream read failed')
    }
    if (done === null) throw new ApiError('INTERNAL', 'stream ended before completion')
    return done
  }
  return attempt(false)
}

async function doRefresh(): Promise<string | null> {
  try {
    const env = await call<{ access: string }>('POST', '/api/auth/refresh', {
      skipAuthRefresh: true,
    })
    setAccessToken(env.data.access)
    return env.data.access
  } catch (error) {
    if (error instanceof ApiError && error.code === 'INVALID_TOKEN') {
      sessionExpiredHandler?.() // dead refresh cookie → re-login
      return null
    }
    // Transient failure (DB_UNAVAILABLE / RATE_LIMITED / network): the old jti is
    // still valid (spec 06 §3) — keep the session and surface the error; the next
    // request starts a fresh refresh attempt.
    throw error
  }
}

/**
 * Refresh the access token (single shared attempt for concurrent callers).
 * Returns null when the session is dead (INVALID_TOKEN → handler ran);
 * throws on transient failures (e.g. DB_UNAVAILABLE) without logging out.
 */
export function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = doRefresh().finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

async function send<T>(method: string, path: string, opts: CallOptions = {}): Promise<T> {
  return (await call<T>(method, path, opts)).data
}

function get<T>(
  path: string,
  params?: ListParams,
  opts: Pick<CallOptions, 'signal'> = {},
): Promise<T> {
  return send<T>('GET', path, { params, ...opts })
}

function post<T>(path: string, json?: unknown, opts: Omit<CallOptions, 'json' | 'params'> = {}): Promise<T> {
  return send<T>('POST', path, { ...opts, json })
}

function put<T>(path: string, json?: unknown, opts: Omit<CallOptions, 'json' | 'params'> = {}): Promise<T> {
  return send<T>('PUT', path, { ...opts, json })
}

function patch<T>(path: string, json?: unknown, opts: Omit<CallOptions, 'json' | 'params'> = {}): Promise<T> {
  return send<T>('PATCH', path, { ...opts, json })
}

function del<T>(path: string, params?: ListParams): Promise<T> {
  return send<T>('DELETE', path, { params })
}

/** Paged list: returns `{data, meta}`; server rejects unknown/invalid paging keys. */
async function list<T>(path: string, params?: ListParams): Promise<Paged<T>> {
  const env = await call<T[]>('GET', path, { params })
  if (!env.meta) throw new ApiError('INTERNAL', 'paged response missing meta')
  return { data: env.data, meta: env.meta }
}

/** multipart/form-data POST; the caller supplies the idempotency key (spec-required routes). */
function upload<T>(path: string, form: FormData, idempotencyKey: string): Promise<T> {
  return send<T>('POST', path, { form, idempotencyKey })
}

/**
 * XHR upload with real-time progress (spec 09: the photo POST's transport —
 * fetch() cannot report upload progress). Same envelope + token +
 * idempotency semantics as `upload()`: Bearer/X-School-ID/X-Idempotency-Key
 * headers, branch on `{data}`/`{error:{code}}` (never on HTTP status),
 * refresh-once on INVALID_TOKEN then retry exactly once, no loop.
 * onProgress fires with 0–100 during upload; the final 100 is pinned at
 * load before the promise settles. Used by PhotoEditorModal only.
 */
function uploadWithProgress<T>(
  path: string,
  form: FormData,
  idempotencyKey: string,
  onProgress?: (percent: number) => void,
): Promise<T> {
  const attempt = (skipRefresh: boolean): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      let settled = false
      const settle = (run: () => void): void => {
        if (settled) return
        settled = true
        onProgress?.(100) // the load indication: the body has been received
        run()
      }

      xhr.onload = (): void => {
        let payload: unknown
        try {
          payload = JSON.parse(xhr.responseText) as unknown
        } catch {
          settle(() => reject(new ApiError('INTERNAL', 'non-JSON response')))
          return
        }
        const env = payload as {
          data?: unknown
          error?: { code?: unknown; message?: unknown } & Record<string, unknown>
        } | null
        if (env && typeof env === 'object' && env.error) {
          const { code: rawCode, message: rawMessage, ...extraKeys } = env.error
          const code = typeof rawCode === 'string' ? rawCode : 'INTERNAL'
          const message = typeof rawMessage === 'string' ? rawMessage : code
          const details = Object.keys(extraKeys).length > 0 ? extraKeys : undefined
          const err = new ApiError(code, message, undefined, details)

          if (code === 'INVALID_TOKEN' && !skipRefresh && accessToken) {
            // Refresh once, then retry exactly once (no loop) — same deal as
            // the fetch path; a dead session has already been reported.
            refreshAccessToken()
              .then((token) => {
                settle(() => {
                  if (token) {
                    attempt(true).then(resolve, reject)
                  } else {
                    reject(err)
                  }
                })
              })
              .catch((refreshError: unknown) => settle(() => reject(refreshError)))
            return
          }
          settle(() => reject(err))
          return
        }
        if (env && typeof env === 'object' && 'data' in env) {
          settle(() => resolve(env.data as T))
          return
        }
        settle(() => reject(new ApiError('INTERNAL', 'response is not a valid envelope')))
      }

      xhr.onerror = (): void => {
        settle(() => reject(new ApiError('INTERNAL', 'network request failed')))
      }

      if (onProgress && xhr.upload) {
        xhr.upload.onprogress = (e: ProgressEvent): void => {
          if (e.total > 0) {
            onProgress(Math.min(100, Math.max(0, Math.floor((e.loaded / e.total) * 100))))
          }
        }
      }

      xhr.open('POST', path)
      xhr.setRequestHeader('Accept', 'application/json')
      if (accessToken) xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`)
      const school = localStorage.getItem('kv-school')
      if (school) xhr.setRequestHeader('X-School-ID', school)
      xhr.setRequestHeader('X-Idempotency-Key', idempotencyKey)
      xhr.send(form)
    })
  return attempt(false)
}

export const api = { get, post, put, patch, del, list, upload, uploadWithProgress, streamPost }
