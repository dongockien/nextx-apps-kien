import { expect } from 'vitest'
import { Ajv2020 } from 'ajv/dist/2020.js'
import formatsPlugin from 'ajv-formats'
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet, type JWK, type KeyLike } from 'jose'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { signWebhook } from '@nextxai/sdk/webhooks'
import { openSqlJs } from '../src/core/store.js'
import { buildServer } from '../src/server.js'
import type { AppDef } from '../src/core/app.js'

export const CLIENT_ID = 'nxa_test_client'
export const WS_A = '11111111-1111-1111-1111-111111111111'
export const WS_B = '22222222-2222-2222-2222-222222222222'
export const USER = '33333333-3333-3333-3333-333333333333'
export const CONTACT = '44444444-4444-4444-4444-444444444444'
export const WH_SECRET = 'whsec_' + Buffer.from('k'.repeat(32)).toString('base64')
export const API = 'https://api-dev.nextx.vn'

const ROOT = join(__dirname, '..')

/** Cặp khoá ES256 giả lập khoá ký vé của NextX + JWKS cục bộ. */
export async function ticketKit() {
  const { privateKey, publicKey } = await generateKeyPair('ES256')
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' }
  const keys = createLocalJWKSet({ keys: [jwk] })
  const sign = (claims: Record<string, unknown> = {}, opts: { aud?: string; expSec?: number; key?: KeyLike } = {}) =>
    new SignJWT({ ws: WS_A, uid: USER, surface: 'crm.contact.sidebar', record: { type: 'crm.contact', id: CONTACT }, ...claims })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setAudience(opts.aud ?? CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + (opts.expSec ?? 60))
      .sign(opts.key ?? privateKey)
  return { keys, sign }
}

export async function freshDb() {
  const dir = join(ROOT, 'db')
  return openSqlJs(readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(join(dir, f), 'utf8')))
}

export function signedWebhook(body: object, secret = WH_SECRET) {
  const raw = JSON.stringify(body)
  const id = (body as { id: string }).id
  const ts = Math.floor(Date.now() / 1000)
  return { raw, headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': signWebhook(secret, id, ts, raw) } }
}

export interface FakeOpts {
  contactName?: string
  failContacts?: boolean
  /** Thẻ / hạng của khách trả về (App 03). */
  contactTags?: string[]
  contactTier?: string | null
  /** 404 khi đọc khách. */
  missingContact?: boolean
  /** Mã HTTP Slack trả về; 'neterr' = lỗi mạng. Mặc định 200. */
  slackStatus?: number | 'neterr'
  /** Trả lời thêm cho đường khác (Jira giả, hội thoại…); undefined ⇒ đi tiếp luồng mặc định. */
  extra?: (url: string, init?: RequestInit) => Response | undefined | Promise<Response | undefined>
}

/** fetch giả lập NextX + Slack: cấp token theo công ty, trả hồ sơ khách, nhận tin Slack. Ghi lại mọi lời gọi. */
export function fakeNextx(opts: FakeOpts = {}) {
  const calls: { url: string; init?: RequestInit }[] = []
  let n = 0
  const f: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const req = input instanceof Request ? input : null
    calls.push({ url, init: init ?? (req ? { method: req.method, headers: req.headers } : undefined) })
    if (opts.extra) {
      const r = await opts.extra(url, init)
      if (r) return r
    }
    if (url.endsWith('/api/v1/iam/oauth2/token')) {
      const ws = new URLSearchParams(String(init?.body)).get('workspace_id')
      return Response.json({ access_token: `tok-${ws}-${++n}`, expires_in: 3600 })
    }
    if (url.includes('/api/v1/crm/contacts/')) {
      if (opts.failContacts) return new Response('boom', { status: 500 })
      if (opts.missingContact) return Response.json({ title: 'Not Found', status: 404 }, { status: 404 })
      return Response.json({
        id: CONTACT, fullName: opts.contactName ?? 'Nguyễn Văn A', tier: opts.contactTier ?? null,
        tags: (opts.contactTags ?? []).map((name, i) => ({ id: `tag-${i}`, name, color: null })),
      })
    }
    if (url.startsWith('https://hooks.slack.com/')) {
      if (opts.slackStatus === 'neterr') throw new TypeError('fetch failed')
      return new Response(opts.slackStatus && opts.slackStatus !== 200 ? 'no' : 'ok', { status: opts.slackStatus ?? 200 })
    }
    return new Response('not found', { status: 404 })
  }
  return { fetch: f, calls }
}

/** Khoá mã hoá dữ liệu khách dùng trong test (32 byte). */
export const DATA_KEY = Buffer.alloc(32, 7).toString('base64')

export function envFor(...apps: string[]) {
  const env: Record<string, string> = { NEXTX_API_URL: API, PUBLIC_URL: 'https://apps-kien.example.com', APP_DATA_KEY: DATA_KEY }
  for (const app of apps.length ? apps : ['mau', 'bao-slack']) {
    const p = app.toUpperCase().replace(/-/g, '_')
    Object.assign(env, { [`${p}_CLIENT_ID`]: CLIENT_ID, [`${p}_CLIENT_SECRET`]: 'sec', [`${p}_WEBHOOK_SECRET`]: WH_SECRET })
  }
  return env
}

export async function testServer(o: { apps?: AppDef[]; env?: Record<string, string> } & FakeOpts = {}) {
  const kit = await ticketKit()
  const db = await freshDb()
  const nx = fakeNextx(o)
  const lines: string[] = []
  const { logger } = await import('../src/core/log.js')
  const s = buildServer({ env: o.env ?? envFor(), db, keys: kit.keys, fetchImpl: nx.fetch, apps: o.apps, log: logger({}, (l) => lines.push(l)) })
  return { ...s, kit, db, nx, lines }
}

const ajv = new Ajv2020({ allErrors: true, strict: false })
// ajv-formats là CommonJS: lấy hàm ở .default khi nạp qua ESM.
const addFormats = ((formatsPlugin as unknown as { default?: typeof formatsPlugin }).default ?? formatsPlugin) as unknown as (a: Ajv2020) => void
addFormats(ajv)
/** Schema công khai tải ngày 07/12/2026 từ developers.nextx.vn/schema/{app,blocks}/v1.json. */
const appSchema = JSON.parse(readFileSync(join(__dirname, 'fixtures/app-v1.json'), 'utf8'))
// Schema công khai (tải lại 07/12 chiều, không đổi) chưa có `embed.bridge` / `embed.capabilities` mà README gói
// @nextxai/app-bridge 2.1.0 hướng dẫn khai — bổ sung đúng hai trường đó tới khi schema cập nhật (góp ý G-20).
appSchema.properties.embed.properties.bridge = { enum: [1, 2] }
appSchema.properties.embed.properties.capabilities = {
  type: 'array', uniqueItems: true,
  items: { enum: ['navigate', 'pick', 'composer', 'record.read', 'print'] },
}
export const validateManifest = ajv.compile(appSchema)
export const validateCard = ajv.compile(JSON.parse(readFileSync(join(__dirname, 'fixtures/blocks-v1.json'), 'utf8')))

/** Mọi <script> nội tuyến của trang phải parse được (lỗi cú pháp làm chết cả trang mà test route không thấy — 09/12). */
export function kiemScript(html: string) {
  const ds = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
  expect(ds.length).toBeGreaterThan(0)
  for (const js of ds) expect(() => new Function(js), js.slice(0, 200)).not.toThrow()
}

