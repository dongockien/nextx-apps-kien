/**
 * Đọc Google Sheet bằng tài khoản dịch vụ của app (OAuth 2.0 JWT bearer, RS256). Dùng WebCrypto để chạy được cả Node
 * và Cloudflare Worker; không cần thư viện Google. Khách chỉ chia sẻ Sheet quyền Xem cho email tài khoản dịch vụ.
 * [đo D6 09/12] token 200, `spreadsheets.get` + `values.get` 200 với Sheet đã chia sẻ.
 */
import type { GoogleSa } from '../../core/config.js'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly'

export class LoiGoogle extends Error {
  constructor(public readonly status: number, message: string) {
    super(message)
  }
}

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : b instanceof Uint8Array ? b : new Uint8Array(b)
  let s = ''
  for (const x of bytes) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function khoaKy(pem: string): Promise<CryptoKey> {
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0))
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
}

export class GoogleSheets {
  private tok: { v: string; exp: number } | null = null
  private dang: Promise<string> | null = null

  constructor(private readonly sa: GoogleSa, private readonly http: typeof fetch) {}

  get email() {
    return this.sa.email
  }

  private async token(): Promise<string> {
    if (this.tok && this.tok.exp > Date.now() + 120_000) return this.tok.v
    this.dang ??= this.layToken().finally(() => (this.dang = null))
    return this.dang
  }

  private async layToken(): Promise<string> {
    const now = Math.floor(Date.now() / 1000)
    const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
      JSON.stringify({ iss: this.sa.email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }),
    )}`
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await khoaKy(this.sa.privateKey), new TextEncoder().encode(unsigned))
    const res = await this.http(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) throw new LoiGoogle(res.status, 'Máy chủ app không đăng nhập được Google — báo nhà phát triển app')
    const j = (await res.json()) as { access_token: string; expires_in?: number }
    this.tok = { v: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 }
    return j.access_token
  }

  private async get<T>(url: string): Promise<T> {
    const res = await this.http(url, { headers: { authorization: `Bearer ${await this.token()}` }, signal: AbortSignal.timeout(10_000) })
    if (res.ok) return (await res.json()) as T
    if (res.status === 403 || res.status === 404)
      throw new LoiGoogle(res.status, `Không mở được Sheet — kiểm link và chia sẻ Sheet (quyền Người xem) cho ${this.sa.email}`)
    if (res.status === 400) throw new LoiGoogle(400, 'Không có tab này trong Sheet — kiểm tên tab')
    if (res.status === 429) throw new LoiGoogle(429, 'Google đang giới hạn lượt đọc — app sẽ thử lại sau')
    throw new LoiGoogle(res.status, `Google trả lỗi ${res.status} — app sẽ thử lại sau`)
  }

  /** Tên các tab của Sheet. */
  async tabs(id: string): Promise<string[]> {
    const j = await this.get<{ sheets?: { properties?: { title?: string } }[] }>(`${SHEETS}/${encodeURIComponent(id)}?fields=sheets.properties.title`)
    return (j.sheets ?? []).map((s) => s.properties?.title ?? '').filter(Boolean)
  }

  /** Giá trị hiển thị (FORMATTED_VALUE) cột A–Z của một tab. */
  async values(id: string, tab: string): Promise<string[][]> {
    const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:Z`)
    const j = await this.get<{ values?: unknown[][] }>(`${SHEETS}/${encodeURIComponent(id)}/values/${range}?valueRenderOption=FORMATTED_VALUE`)
    return (j.values ?? []).map((r) => r.map((x) => (x == null ? '' : String(x))))
  }
}
