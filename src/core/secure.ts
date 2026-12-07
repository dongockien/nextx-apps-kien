/**
 * Mật mã dùng chung, chỉ WebCrypto (chạy được cả Node 20 lẫn Cloudflare Workers):
 * - signState/verifyState: gói ngữ cảnh có ký HMAC + hạn, mang từ trang app sang lượt gửi biểu mẫu
 *   (trang nằm trong iframe khác gốc ⇒ cookie bên thứ ba bị chặn, không dùng cookie).
 * - encrypt/decrypt: AES-256-GCM cho bí mật của khách (URL webhook Slack, token Jira…), khoá gốc APP_DATA_KEY.
 */
const enc = new TextEncoder()
const dec = new TextDecoder()

const b64u = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b)
  let s = ''
  for (const x of u) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const unb64u = (s: string) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)))
}

/** So sánh thời gian hằng (không lộ vị trí ký tự sai). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

export async function signState(secret: string, data: Record<string, string | null>, ttlSec = 1800, now = Date.now()): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify({ ...data, exp: Math.floor(now / 1000) + ttlSec })))
  return `${body}.${await hmac(secret, body)}`
}

export async function verifyState<T extends Record<string, unknown>>(secret: string, token: string | null | undefined, now = Date.now()): Promise<T | null> {
  const [body, mac] = (token ?? '').split('.')
  if (!body || !mac) return null
  if (!safeEqual(mac, await hmac(secret, body))) return null
  try {
    const data = JSON.parse(dec.decode(unb64u(body))) as T & { exp: number }
    return typeof data.exp === 'number' && data.exp >= Math.floor(now / 1000) ? data : null
  } catch {
    return null
  }
}

async function aesKey(keyB64: string) {
  const raw = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0))
  if (raw.length !== 32) throw new Error('APP_DATA_KEY phải là 32 byte base64')
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function encrypt(plain: string, keyB64: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keyB64), enc.encode(plain))
  return `${b64u(iv)}.${b64u(ct)}`
}

export async function decrypt(token: string, keyB64: string): Promise<string> {
  const [iv, ct] = token.split('.')
  if (!iv || !ct) throw new Error('chuỗi mã hoá hỏng')
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await aesKey(keyB64), unb64u(ct)))
}
