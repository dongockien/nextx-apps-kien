import type { Context, Hono } from 'hono'
import { verifyWebhook, WebhookVerificationError, type WebhookEvent } from '@nextxai/sdk/webhooks'
import { card, errorCard, type Card } from './blocks.js'
import { BOOT_HTML, SESSION_HEADER } from './bridge.js'
import { page } from './html.js'
import type { AppCredentials, Config } from './config.js'
import { IdemBusyError, once } from './idem.js'
import type { Logger } from './log.js'
import { traceId } from './log.js'
import type { NextxClient } from './nextx.js'
import { eraseWorkspace, first, type Db } from './store.js'
import { TicketError, verifyTicket, type ContextTicket, type TicketKeys } from './ticket.js'

/** Mọi thứ một app nhận từ khung. */
export interface AppDeps {
  app: string
  db: Db
  client: NextxClient
  creds: AppCredentials
  keys: TicketKeys
  cfg: Config
  log: Logger
  /** fetch ra dịch vụ ngoài của khách (Slack, Jira…). Test thay bằng bản giả. */
  http: typeof fetch
}

/** Khai báo một app. Mỗi app một thư mục `apps/<name>/nextx.app.json` + `src/apps/<name>/`. */
export interface AppDef {
  /** Mã thư mục, cũng là tiền tố biến môi trường (han-muc ⇒ HAN_MUC_CLIENT_ID…). */
  name: string
  /** Tiền tố đường dẫn, vd "/hm". Webhook vòng đời tự gắn ở `${prefix}/webhooks`. */
  prefix: string
  /** Bảng riêng của app (đều có cột workspace_id) — bị xoá khi công ty yêu cầu xoá dữ liệu. */
  tables: readonly string[]
  /** Đăng ký route riêng của app. */
  routes(r: Hono, d: AppDeps): void
  /** Sự kiện nghiệp vụ (không phải app.*) đã kiểm chữ ký, đã lọc trùng. */
  onEvent?(ev: WebhookEvent, ws: string, d: AppDeps): Promise<void>
  /** Việc định kỳ (Node: setInterval; Worker: Cron Trigger). */
  jobs?: { everyMs: number; run(d: AppDeps, now: Date): Promise<void> }[]
}

const iso = (d = new Date()) => d.toISOString()

/* ---------- Vòng đời: app.installed / app.uninstalled / app.data_erasure_requested ---------- */

export function mountLifecycle(r: Hono, def: AppDef, d: AppDeps) {
  r.post(`${def.prefix}/webhooks`, async (c) => {
    const raw = await c.req.text()
    let ev: WebhookEvent
    try {
      ev = verifyWebhook(raw, c.req.raw.headers, d.creds.webhookSecret)
    } catch (e) {
      if (e instanceof WebhookVerificationError || e instanceof SyntaxError) {
        d.log('warn', 'webhook bị từ chối', { app: d.app, reason: (e as Error).message })
        return c.json({ error: 'invalid signature' }, 401)
      }
      throw e
    }
    // Xác minh URL khi đặt webhook: trả lại challenge.
    const challenge = (ev as unknown as { challenge?: string }).challenge
    if (ev.type === 'endpoint.verification') return c.json({ challenge })

    const ws = ev.workspace_id ?? (ev as unknown as { workspaceId?: string }).workspaceId ?? null
    const fresh = await d.db.run(`INSERT INTO webhook_seen (app, event_id, workspace_id, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`, [d.app, ev.id, ws, iso()])
    if (fresh.changes === 0) return c.json({ duplicate: true })
    if (!ws) return c.json({ ok: true })

    try {
      await handleLifecycle(def, d, ev, ws)
    } catch (e) {
      // Bỏ dấu đã nhận để lần giao lại của NextX được xử lý.
      await d.db.run(`DELETE FROM webhook_seen WHERE app = ? AND event_id = ?`, [d.app, ev.id])
      d.log('error', 'xử lý webhook lỗi', { app: d.app, ws, type: ev.type, err: (e as Error).message })
      return c.json({ error: 'temporary failure' }, 503)
    }
    return c.json({ ok: true })
  })
}

async function handleLifecycle(def: AppDef, d: AppDeps, ev: WebhookEvent, ws: string) {
  switch (ev.type) {
    case 'app.installed':
      await d.db.run(
        `INSERT INTO installs (app, workspace_id, installed_at) VALUES (?, ?, ?)
         ON CONFLICT (app, workspace_id) DO UPDATE SET removed_at = NULL`,
        [d.app, ws, iso()],
      )
      return
    case 'app.uninstalled':
      await d.db.run(`UPDATE installs SET removed_at = ? WHERE app = ? AND workspace_id = ?`, [iso(), d.app, ws])
      d.client.forget(ws)
      return
    case 'app.data_erasure_requested': {
      const n = await eraseWorkspace(d.db, def.tables, ws)
      await d.db.run(`DELETE FROM idem WHERE app = ? AND workspace_id = ?`, [d.app, ws])
      await d.db.run(`DELETE FROM installs WHERE app = ? AND workspace_id = ?`, [d.app, ws])
      d.client.forget(ws)
      d.log('info', 'đã xoá dữ liệu công ty', { app: d.app, ws, rows: n })
      return
    }
    default:
      await def.onEvent?.(ev, ws, d)
  }
}

/* ---------- Cài đặt theo công ty ---------- */

export async function settingsOf<T>(d: AppDeps, ws: string, normalize: (raw: unknown) => T): Promise<T> {
  const row = await first<{ settings: string }>(d.db, `SELECT settings FROM installs WHERE app = ? AND workspace_id = ?`, [d.app, ws])
  return normalize(row ? JSON.parse(row.settings) : {})
}

export async function saveSettings(d: AppDeps, ws: string, settings: unknown) {
  await d.db.run(
    `INSERT INTO installs (app, workspace_id, installed_at, settings) VALUES (?, ?, ?, ?)
     ON CONFLICT (app, workspace_id) DO UPDATE SET settings = excluded.settings`,
    [d.app, ws, iso(), JSON.stringify(settings)],
  )
}

/* ---------- Thẻ ---------- */

export interface CardRequest {
  ticket: ContextTicket
  recordId: string | null
  body: Record<string, unknown>
}

/**
 * Route thẻ/widget: kiểm vé (sai ⇒ 401), giới hạn thời gian 2,5 giây (NextX chờ 3 giây kể cả kiểm vé),
 * lỗi hoặc quá giờ ⇒ thẻ lỗi có nút Thử lại — không để NextX thấy 5xx (5 lỗi liên tiếp là bị ngắt 60 giây).
 */
export function cardRoute(d: AppDeps, build: (req: CardRequest) => Promise<Card>, budgetMs = 2_500) {
  return async (c: Context) => {
    const tid = traceId()
    let ticket: ContextTicket
    try {
      ticket = await verifyTicket(c.req.header('authorization'), d.creds.clientId, d.keys)
    } catch (e) {
      if (e instanceof TicketError) {
        d.log('warn', 'thẻ: vé bị từ chối', { app: d.app, tid, reason: e.message })
        return c.json({ error: 'unauthorized' }, 401)
      }
      throw e
    }
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    const rec = (body.record as { id?: string } | undefined)?.id ?? ticket.record?.id ?? null
    const started = Date.now()
    try {
      const out = await withTimeout(build({ ticket, recordId: rec, body }), budgetMs)
      d.log('info', 'thẻ', { app: d.app, tid, ws: ticket.ws, ms: Date.now() - started, keys: Object.keys(body).join(','), ctx: Object.keys(ticket).join(',') })
      return c.json(out)
    } catch (e) {
      d.log('error', 'thẻ lỗi', { app: d.app, tid, ws: ticket.ws, ms: Date.now() - started, err: (e as Error).message })
      return c.json(errorCard())
    }
  }
}

/* ---------- ⚡ Hành động ---------- */

export interface ActionRequest {
  ticket: ContextTicket
  inputs: Record<string, unknown>
  subject: { type?: string; id?: string } | null
  key: string
}

/**
 * Route ⚡ hành động. NextX POST `inputs` + `subject` + header Idempotency-Key (giữ nguyên qua các lần thử lại
 * 1, 5, 30 phút; 10 giây/lần). Cùng khoá ⇒ trả kết quả cũ, không làm lần hai.
 * 4xx ⇒ NextX dừng ngay và hiện error.message trong nhật ký chạy; 5xx/quá giờ ⇒ NextX thử lại.
 * [đo 07/12 sandbox] Lời gọi hành động mang vé ngữ cảnh ở Authorization: Bearer (tài liệu công khai chưa nói — B-14).
 */
export function actionRoute(d: AppDeps, run: (req: ActionRequest) => Promise<unknown>, budgetMs = 8_000) {
  return async (c: Context) => {
    const tid = traceId()
    let ticket: ContextTicket
    try {
      ticket = await verifyTicket(c.req.header('authorization'), d.creds.clientId, d.keys)
    } catch (e) {
      if (e instanceof TicketError) {
        d.log('warn', 'hành động: vé bị từ chối', { app: d.app, tid, reason: e.message })
        return c.json({ error: { message: 'Lời gọi không hợp lệ' } }, 401)
      }
      throw e
    }
    const key = c.req.header('idempotency-key') ?? ''
    if (!key) return c.json({ error: { message: 'Thiếu Idempotency-Key' } }, 400)
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    const inputs = (body.inputs as Record<string, unknown>) ?? {}
    const subject = (body.subject as ActionRequest['subject']) ?? null
    try {
      const { result, replay } = await withTimeout(
        once(d.db, d.app, ticket.ws, key, () => run({ ticket, inputs, subject, key })),
        budgetMs,
      )
      d.log('info', 'hành động', { app: d.app, tid, ws: ticket.ws, replay })
      return c.json({ ok: true, replay, result })
    } catch (e) {
      if (e instanceof ActionError) return c.json({ error: { message: e.message } }, 422)
      if (e instanceof IdemBusyError) return c.json({ error: { message: 'Đang xử lý lần trước' } }, 409)
      d.log('error', 'hành động lỗi', { app: d.app, tid, ws: ticket.ws, err: (e as Error).message })
      return c.json({ error: { message: 'Lỗi tạm thời — NextX sẽ thử lại' } }, 503)
    }
  }
}

/** Lỗi do dữ liệu/cấu hình của khách (không nên thử lại) ⇒ 422, câu báo hiện trong nhật ký ⚡. */
export class ActionError extends Error {}

/* ---------- Trang app (iframe) ---------- */

/**
 * Vé của trang, theo thứ tự: header `x-nextx-session` (lần tải sau trang khởi động, bridge 2) · `Authorization: Bearer`
 * (`nx.fetch` của bridge 2) · `?nx_ticket=` (bridge 1). Không lưu vé; mỗi lời gọi từ trang mang vé mới.
 */
export function rawPageTicket(c: Context): string | undefined {
  return c.req.header(SESSION_HEADER) ?? c.req.header('authorization') ?? c.req.query('nx_ticket') ?? undefined
}

export async function pageTicket(c: Context, d: AppDeps): Promise<ContextTicket> {
  return verifyTicket(rawPageTicket(c), d.creds.clientId, d.keys)
}

const NO_STORE = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }

export interface PageRequest {
  c: Context
  ticket: ContextTicket
}

/**
 * Route GET của trang app (cài đặt, page, hộp thoại). Không vé ⇒ trang khởi động bridge 2 (tự xin vé rồi tải lại);
 * vé sai/hết hạn ⇒ 401 kèm trang báo mở lại; lỗi ⇒ trang lỗi, không lộ chi tiết.
 */
export function pageRoute(d: AppDeps, render: (req: PageRequest) => Promise<string>) {
  return async (c: Context) => {
    const raw = rawPageTicket(c)
    if (!raw) {
      // Chỉ ghi TÊN tham số (không giá trị) để biết NextX gắn gì lên URL (nx_origin…).
      d.log('info', 'trang: khởi động bridge', { app: d.app, path: c.req.path, q: Object.keys(c.req.queries()).join(',') || '(không)' })
      return c.html(BOOT_HTML, 200, NO_STORE)
    }
    let ticket: ContextTicket
    try {
      ticket = await verifyTicket(raw, d.creds.clientId, d.keys)
    } catch (e) {
      if (!(e instanceof TicketError)) throw e
      d.log('warn', 'trang: vé bị từ chối', { app: d.app, reason: e.message })
      return c.html(page('Hết phiên', '<p class="err">Phiên đã hết hạn — đóng lại rồi mở lại từ NextX.</p>'), 401, NO_STORE)
    }
    try {
      const html = await render({ c, ticket })
      d.log('info', 'trang', { app: d.app, ws: ticket.ws, path: c.req.path, via: c.req.header(SESSION_HEADER) ? 'bridge2' : c.req.query('nx_ticket') ? 'bridge1' : 'bearer', theme: (c.req.header('x-nx-theme') ?? '').replace(/[^a-z]/gi, '').slice(0, 12) })
      return c.html(html, 200, NO_STORE)
    } catch (e) {
      d.log('error', 'trang lỗi', { app: d.app, ws: ticket.ws, err: (e as Error).message })
      return c.html(page('Lỗi', '<p class="err">Không tải được trang — thử lại sau ít phút.</p>'), 500, NO_STORE)
    }
  }
}

export interface PageApiRequest {
  ticket: ContextTicket
  body: Record<string, unknown>
}

/**
 * Route POST mà trang gọi qua `nxApi` (vé ở `Authorization: Bearer`). Sai vé ⇒ 401; `ActionError` ⇒ 422 kèm câu báo
 * hiện cho người dùng; lỗi khác ⇒ 500 câu chung.
 */
export function pageApiRoute(d: AppDeps, run: (req: PageApiRequest) => Promise<unknown>) {
  return async (c: Context) => {
    let ticket: ContextTicket
    try {
      ticket = await verifyTicket(c.req.header('authorization'), d.creds.clientId, d.keys)
    } catch (e) {
      if (!(e instanceof TicketError)) throw e
      return c.json({ error: { message: 'Hết phiên — đóng lại rồi mở lại từ NextX.' } }, 401)
    }
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    try {
      return c.json({ ok: true, result: (await run({ ticket, body })) ?? null }, 200, NO_STORE)
    } catch (e) {
      if (e instanceof ActionError) return c.json({ error: { message: e.message } }, 422)
      d.log('error', 'API trang lỗi', { app: d.app, ws: ticket.ws, err: (e as Error).message })
      return c.json({ error: { message: 'Lỗi tạm thời — thử lại sau ít phút.' } }, 500)
    }
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    p.finally(() => clearTimeout(timer)),
    new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error(`quá ${ms} ms`)), ms)
    }),
  ])
}

export { card }
