import { createNextXClient, type NextXClient } from '@nextxai/sdk'
import type { AppCredentials } from './config.js'

/**
 * Gọi API NextX bằng token CẤP CÔNG TY của app: OAuth client_credentials kèm workspace_id — chỉ phát khi công ty đã cài
 * app, phạm vi = quyền công ty đồng ý lúc cài. Token đệm theo công ty tới 60 giây trước khi hết hạn.
 *
 * - `api(ws)`: client có kiểu của @nextxai/sdk (đường dẫn trong openapi.json công khai).
 * - `raw(ws, …)`: đường dẫn KHÔNG có trong openapi (app-fields, app-events, objects, triggers, API Gym — góp ý G-05).
 */
export class NextxClient {
  private cache = new Map<string, { token: string; exp: number }>()
  private inflight = new Map<string, Promise<string>>()

  constructor(
    private readonly apiUrl: string,
    private readonly creds: AppCredentials,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  async token(ws: string, force = false): Promise<string> {
    const hit = this.cache.get(ws)
    if (!force && hit && hit.exp > Date.now() + 60_000) return hit.token
    // Gộp các lời xin token đồng thời của cùng công ty thành một.
    let p = this.inflight.get(ws)
    if (!p) {
      p = this.fetchToken(ws).finally(() => this.inflight.delete(ws))
      this.inflight.set(ws, p)
    }
    return p
  }

  private async fetchToken(ws: string): Promise<string> {
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.creds.clientId,
      client_secret: this.creds.clientSecret,
      workspace_id: ws,
    })
    const res = await this.fetchImpl(`${this.apiUrl}/api/v1/iam/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(5_000),
    })
    // Không đưa thân phản hồi vào lỗi: có thể lặp lại tham số đã gửi.
    if (!res.ok) throw new NextxApiError(res.status, `token ${res.status}`, retryAfterOf(res))
    const j = (await res.json()) as { access_token: string; expires_in?: number }
    this.cache.set(ws, { token: j.access_token, exp: Date.now() + (j.expires_in ?? 600) * 1000 })
    return j.access_token
  }

  /** Quên token của công ty (vd khi bị gỡ app). */
  forget(ws: string) {
    this.cache.delete(ws)
  }

  /** Client có kiểu của SDK, token theo công ty. Lỗi trả trong `error` (RFC 7807), SDK không ném. */
  api(ws: string): NextXClient {
    return createNextXClient({ baseUrl: this.apiUrl, accessToken: () => this.token(ws), fetch: this.fetchImpl })
  }

  /** Gọi đường dẫn ngoài openapi. 401 ⇒ xin token mới, thử lại một lần. Ném NextxApiError khi không 2xx. */
  async raw<T>(ws: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}, timeoutMs = 8_000): Promise<T> {
    let res = await this.send(ws, method, path, body, headers, timeoutMs, false)
    if (res.status === 401) res = await this.send(ws, method, path, body, headers, timeoutMs, true)
    if (!res.ok) throw new NextxApiError(res.status, `${method} ${path} → ${res.status}: ${(await res.text()).slice(0, 300)}`, retryAfterOf(res))
    return (res.status === 204 ? undefined : await res.json()) as T
  }

  private async send(ws: string, method: string, path: string, body: unknown, headers: Record<string, string>, timeoutMs: number, force: boolean) {
    const token = await this.token(ws, force)
    return this.fetchImpl(`${this.apiUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    })
  }

  /** Duyệt mọi trang của API danh sách kiểu `{ items, totalPages }` (pageNumber/pageSize). */
  async *pages<T>(ws: string, path: string, pageSize = 100, maxPages = 100): AsyncGenerator<T> {
    const sep = path.includes('?') ? '&' : '?'
    for (let page = 1; page <= maxPages; page++) {
      const r = await this.raw<{ items?: T[]; totalPages?: number }>(ws, 'GET', `${path}${sep}pageNumber=${page}&pageSize=${pageSize}`)
      for (const x of r.items ?? []) yield x
      if (!r.items?.length || (r.totalPages != null && page >= r.totalPages)) return
    }
  }
}

export class NextxApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Giây chờ khi 429 (header Retry-After). */
    public readonly retryAfter: number | null = null,
  ) {
    super(message)
  }
}

function retryAfterOf(res: Response): number | null {
  const v = Number(res.headers.get('retry-after'))
  return Number.isFinite(v) && v > 0 ? v : null
}
