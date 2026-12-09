/**
 * App 10 · Ticket Jira từ hội thoại (bài T12).
 *
 * Luồng: nhân viên đang chat với khách ⇒ thẻ "Ticket Jira" ở khung phải hội thoại ⇒ "Tạo ticket Jira" mở hộp thoại
 * điền sẵn tiêu đề + 8 tin gần nhất ⇒ app tạo issue qua Jira Cloud REST v3 ⇒ ghi mã ticket lên hội thoại (trường app,
 * lọc được) và dòng thời gian của khách. Thẻ trên hội thoại và hồ sơ khách hiện trạng thái Jira hiện tại (nhớ 60 giây).
 * - Lõi NextX không có tích hợp Jira theo chiều này [nguồn: llms-full.txt, openapi; 08-app10-thiet-ke.md bước 0].
 * - API token Jira mã hoá AES-GCM bằng APP_DATA_KEY; trang cài đặt chỉ hiện 4 ký tự cuối.
 * - Chỉ gọi site dạng <tên>.atlassian.net (không gọi địa chỉ tuỳ ý do người dùng nhập).
 * - Không lưu nội dung hội thoại; chỉ mã ticket, tiêu đề, nơi tạo.
 * [đo 09/12] Token app ghi được app-fields (khoá `app.ticket-jira.<key>`) và app-events — xem 08-app10-thiet-ke.md D1–D3.
 */
import type { Context } from 'hono'
import { ActionError, cardRoute, pageApiRoute, pageRoute, saveSettings, settingsOf, type AppDef, type AppDeps } from '../../core/app.js'
import { card, emptyCard, type Block, type Tone } from '../../core/blocks.js'
import { ngay, ngayGio } from '../../core/format.js'
import { esc, page } from '../../core/html.js'
import { IdemBusyError, once } from '../../core/idem.js'
import { decrypt, encrypt, signState, verifyState } from '../../core/secure.js'
import { first } from '../../core/store.js'

const APP_KEY = 'ticket-jira'
const F = (k: string) => `app.${APP_KEY}.${k}`
const MAX_TIEU_DE = 200
const MAX_MO_TA = 5_000
const SO_TIN = 8
const NHO_TRANG_THAI_MS = 60_000

/* ---------- Cài đặt ---------- */

export interface JiraSettings {
  /** https://<tên>.atlassian.net (rỗng = chưa nối). */
  site: string
  email: string
  tokenEnc: string | null
  tokenCuoi: string
  projectKey: string
  issueType: string
}

const SITE = /^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,9}$/

/** "Cty-Thu.atlassian.net/jira/…" ⇒ "https://cty-thu.atlassian.net"; không phải Jira Cloud ⇒ null. */
export function chuanSite(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0] ?? ''
  return SITE.test(s) ? `https://${s}` : null
}

export function chuanHoa(raw: unknown): JiraSettings {
  const r = (raw ?? {}) as Record<string, unknown>
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  return {
    site: (typeof r.site === 'string' && chuanSite(r.site)) || '',
    email: str(r.email, 254),
    tokenEnc: typeof r.tokenEnc === 'string' && r.tokenEnc ? r.tokenEnc : null,
    tokenCuoi: str(r.tokenCuoi, 4),
    projectKey: str(r.projectKey, 10).toUpperCase(),
    issueType: str(r.issueType, 60) || 'Task',
  }
}

const daNoi = (s: JiraSettings) => !!(s.site && s.email && s.tokenEnc && s.projectKey)

/* ---------- Jira Cloud REST v3 ---------- */

interface Jira { site: string; auth: string }
class LoiJira extends Error {
  constructor(public readonly status: number, message: string) { super(message) }
}

const basic = (email: string, token: string) => `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${email}:${token}`)))}`

async function jira<T>(d: AppDeps, j: Jira, method: string, path: string, body?: unknown, timeoutMs = 8_000): Promise<T> {
  let res: Response
  try {
    res = await d.http(`${j.site}${path}`, {
      method,
      headers: { authorization: j.auth, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    })
  } catch (e) {
    throw new LoiJira(0, `Jira không phản hồi (${(e as Error).name})`)
  }
  if (!res.ok) {
    // Jira trả { errorMessages: [], errors: { field: msg } } — chỉ lấy câu lỗi, không lặp lại thân đã gửi.
    const j = (await res.json().catch(() => ({}))) as { errorMessages?: string[]; errors?: Record<string, string> }
    const msg = [...(j.errorMessages ?? []), ...Object.entries(j.errors ?? {}).map(([k, v]) => `${k}: ${v}`)].join('; ').slice(0, 300)
    throw new LoiJira(res.status, msg || `Jira ${res.status}`)
  }
  return (res.status === 204 ? undefined : await res.json()) as T
}

async function moJira(d: AppDeps, s: JiraSettings): Promise<Jira> {
  if (!d.cfg.dataKey) throw new ActionError('Máy chủ app chưa cấu hình khoá mã hoá — báo nhà phát triển app')
  return { site: s.site, auth: basic(s.email, await decrypt(s.tokenEnc!, d.cfg.dataKey)) }
}

/** Câu lỗi Jira cho người dùng (tiếng Việt, không lộ chi tiết kỹ thuật thừa). */
export function cauLoi(e: LoiJira, projectKey: string): string {
  if (e.status === 0) return 'Không kết nối được site Jira — kiểm tra tên site hoặc thử lại sau'
  if (e.status === 401) return 'Jira từ chối email/API token — tạo token mới rồi lưu lại'
  if (e.status === 403) return `Tài khoản Jira không có quyền tạo ticket trong ${projectKey}`
  if (e.status === 404) return `Không thấy project ${projectKey} trên Jira (sai key hoặc không có quyền xem)`
  if (e.status === 429 || e.status >= 500) return 'Jira đang bận — thử lại sau ít phút'
  return `Jira báo lỗi: ${e.message}`
}

/** Mô tả kiểu Atlassian Document Format: mỗi đoạn một paragraph, dòng trong đoạn giữ bằng hardBreak. */
export function adf(doan: string[]) {
  return {
    type: 'doc',
    version: 1,
    content: doan.filter((x) => x.trim()).map((x) => ({
      type: 'paragraph',
      content: x.split('\n').flatMap((dong, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(dong ? [{ type: 'text', text: dong }] : [])]),
    })),
  }
}

interface TrangThai { ten: string; nhom: string }
const nho = new Map<string, { tt: TrangThai | null; het: number }>()

async function trangThai(d: AppDeps, j: Jira, key: string, now = Date.now()): Promise<TrangThai | null> {
  const k = `${j.site}|${key}`
  const hit = nho.get(k)
  if (hit && hit.het > now) return hit.tt
  let tt: TrangThai | null = null
  try {
    const r = await jira<{ fields?: { status?: { name?: string; statusCategory?: { key?: string } } } }>(d, j, 'GET', `/rest/api/3/issue/${encodeURIComponent(key)}?fields=status`, undefined, 1_500)
    tt = { ten: r.fields?.status?.name ?? '?', nhom: r.fields?.status?.statusCategory?.key ?? '' }
  } catch (e) {
    if (!(e instanceof LoiJira) || e.status !== 404) return null // lỗi tạm: không nhớ, lần sau hỏi lại
    tt = { ten: 'Đã xoá trên Jira', nhom: 'deleted' }
  }
  if (nho.size > 5_000) nho.clear()
  nho.set(k, { tt, het: now + NHO_TRANG_THAI_MS })
  return tt
}

const TONE: Record<string, Tone> = { new: 'neutral', indeterminate: 'info', done: 'success', deleted: 'danger' }

/* ---------- NextX ---------- */

interface HoiThoai {
  id: string
  contactName?: string | null
  channelType?: string | null
  channelAccountName?: string | null
  linkedCrmContactId?: string | null
}
interface Tin { direction?: string; senderName?: string | null; content?: string | null; sentAt?: string; isInternal?: boolean }

async function docHoiThoai(d: AppDeps, ws: string, id: string): Promise<HoiThoai> {
  try {
    return await d.client.raw<HoiThoai>(ws, 'GET', `/api/v1/comm/conversations/${encodeURIComponent(id)}`)
  } catch (e) {
    if ((e as { status?: number }).status === 404) throw new ActionError('Không thấy hội thoại này')
    throw e
  }
}

async function docTin(d: AppDeps, ws: string, id: string): Promise<Tin[]> {
  const r = await d.client.raw<{ items?: Tin[] } | Tin[]>(ws, 'GET', `/api/v1/comm/conversations/${encodeURIComponent(id)}/messages?pageSize=${SO_TIN * 2}`)
  const ds = (Array.isArray(r) ? r : r.items ?? []).filter((t) => !t.isInternal && t.content?.trim())
  return ds.sort((a, b) => Date.parse(a.sentAt ?? '') - Date.parse(b.sentAt ?? '')).slice(-SO_TIN)
}

/** Gợi ý tiêu đề + mô tả từ hội thoại (người dùng sửa được trước khi tạo). */
export function goiY(h: HoiThoai, tin: Tin[], luc = new Date()) {
  const ten = h.contactName?.trim() || 'Khách'
  const kenh = h.channelAccountName?.trim() || h.channelType || 'chat'
  const cuoi = [...tin].reverse().find((t) => t.direction?.toLowerCase() === 'in')?.content?.replace(/\s+/g, ' ').trim() ?? ''
  const tieuDe = `[${kenh}] ${ten}: ${cuoi || 'cần hỗ trợ'}`.slice(0, 120)
  const trich = tin.map((t) => `${t.direction?.toLowerCase() === 'in' ? ten : t.senderName?.trim() || 'Nhân viên'} (${ngayGio(t.sentAt ?? luc)}): ${t.content!.trim().slice(0, 500)}`)
  const moTa = [`Khách: ${ten} · kênh ${kenh}`, '', 'Trích hội thoại:', ...trich].join('\n')
  return { tieuDe, moTa: moTa.slice(0, MAX_MO_TA) }
}

/** Ghi trường app lên hội thoại — phụ, lỗi chỉ ghi log (ticket đã tạo xong). */
async function ghiTruong(d: AppDeps, ws: string, conv: string, v: { key?: string; trangThai?: string; link?: string }) {
  const values: Record<string, string> = {}
  if (v.key) values[F('jira_ticket')] = v.key
  if (v.trangThai) values[F('jira_trang_thai')] = v.trangThai
  if (v.link) values[F('jira_link')] = v.link
  try {
    await d.client.raw(ws, 'PATCH', `/api/v1/comm/conversations/${encodeURIComponent(conv)}/app-fields`, { values })
  } catch (e) {
    d.log('warn', 'ghi trường hội thoại lỗi', { app: d.app, ws, status: (e as { status?: number }).status ?? 0 })
  }
}

/* ---------- Dữ liệu ---------- */

interface Dong { issue_key: string; conversation_id: string; tieu_de: string; trang_thai: string | null; tao_luc: string }

const ds = (d: AppDeps, ws: string, cot: 'conversation_id' | 'contact_id', id: string) =>
  d.db.all<Dong>(`SELECT issue_key, conversation_id, tieu_de, trang_thai, tao_luc FROM jira_ticket WHERE workspace_id = ? AND ${cot} = ? ORDER BY tao_luc DESC LIMIT 5`, [ws, id])

/** Đọc trạng thái hiện tại của các ticket (song song); trạng thái đổi ⇒ cập nhật bảng + trường hội thoại (không chờ). */
async function voiTrangThai(d: AppDeps, ws: string, j: Jira, rows: Dong[]) {
  const tts = await Promise.all(rows.map((x) => trangThai(d, j, x.issue_key)))
  rows.forEach((x, i) => {
    const tt = tts[i]
    if (!tt || tt.ten === x.trang_thai) return
    void d.db.run(`UPDATE jira_ticket SET trang_thai = ? WHERE workspace_id = ? AND issue_key = ?`, [tt.ten, ws, x.issue_key])
    if (i === 0 || rows.findIndex((y) => y.conversation_id === x.conversation_id) === i) void ghiTruong(d, ws, x.conversation_id, { trangThai: tt.ten })
  })
  return tts
}

function khoiTicket(s: JiraSettings, rows: Dong[], tts: (TrangThai | null)[]): Block[] {
  const [moi, ...cu] = rows
  const tt0 = tts[0]
  const out: Block[] = [
    { type: 'keyValue', items: [{ label: 'Ticket', value: moi!.issue_key }, { label: 'Tạo lúc', value: ngayGio(moi!.tao_luc) }] },
    { type: 'text', text: moi!.tieu_de.slice(0, 200) },
    { type: 'badge', text: tt0?.ten ?? (moi!.trang_thai ? `${moi!.trang_thai} (chưa cập nhật)` : 'Không đọc được trạng thái'), tone: tt0 ? TONE[tt0.nhom] ?? 'neutral' : 'warning' },
    { type: 'button', label: `Mở ${moi!.issue_key} trên Jira`, style: 'secondary', action: { kind: 'link', url: `${s.site}/browse/${moi!.issue_key}` } },
  ]
  if (cu.length)
    out.push({ type: 'divider' }, {
      type: 'table',
      columns: [{ key: 'k', label: 'Ticket trước' }, { key: 't', label: 'Trạng thái' }, { key: 'n', label: 'Ngày' }],
      rows: cu.map((x, i) => ({ k: x.issue_key, t: tts[i + 1]?.ten ?? x.trang_thai ?? '?', n: ngay(x.tao_luc) })),
    })
  return out
}

/* ---------- Vé hộp thoại tạo ticket ---------- */
// [đo 09/12] Hộp thoại mở từ NÚT TRÊN THẺ (kind: modal) không được NextX gắn nx_origin hay nx_ticket ⇒ App Bridge
// báo not_embedded, trang không xin được vé (góp ý G-26). Cách vòng: lúc dựng thẻ (đã kiểm vé NextX) app tự ký một vé
// ngắn hạn {ws, uid, conv}, đặt vào đường dẫn nút. Vé chỉ dùng cho đúng việc tạo ticket của một hội thoại, 15 phút.

const VE_GIAY = 15 * 60
interface Ve { ws: string; uid: string; conv: string }
const veKhoa = (d: AppDeps) => `jt-tao|${d.creds.clientSecret}`
const NO_STORE = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }

export const kyVe = (secret: string, v: Ve, now = Date.now()) => signState(`jt-tao|${secret}`, { ...v }, VE_GIAY, now)

async function docVe(d: AppDeps, raw: string | undefined): Promise<Ve | null> {
  const v = await verifyState<Record<string, unknown>>(veKhoa(d), raw)
  return v && typeof v.ws === 'string' && typeof v.uid === 'string' && typeof v.conv === 'string' ? { ws: v.ws, uid: v.uid, conv: v.conv } : null
}

function veTrang(d: AppDeps, render: (a: { ticket: { ws: string; uid: string }; conv: string; ve: string }) => Promise<string>) {
  return async (c: Context) => {
    const raw = c.req.param('ve')
    const v = await docVe(d, raw)
    if (!v) return c.html(page('Hết hạn', '<p class="err">Liên kết đã hết hạn — đóng hộp thoại, tải lại trang rồi bấm lại "Tạo ticket Jira".</p>'), 401, NO_STORE)
    try {
      return c.html(await render({ ticket: { ws: v.ws, uid: v.uid }, conv: v.conv, ve: raw! }), 200, NO_STORE)
    } catch (e) {
      d.log('error', 'trang lỗi', { app: d.app, ws: v.ws, err: (e as Error).message })
      return c.html(page('Lỗi', '<p class="err">Không tải được trang — thử lại sau ít phút.</p>'), 500, NO_STORE)
    }
  }
}

function veApi(d: AppDeps, run: (a: { ticket: { ws: string; uid: string }; conv: string; body: Record<string, unknown> }) => Promise<unknown>) {
  return async (c: Context) => {
    const v = await docVe(d, c.req.header('x-jt-ve'))
    if (!v) return c.json({ error: { message: 'Liên kết đã hết hạn — đóng hộp thoại rồi bấm lại "Tạo ticket Jira".' } }, 401)
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    try {
      return c.json({ ok: true, result: (await run({ ticket: { ws: v.ws, uid: v.uid }, conv: v.conv, body })) ?? null }, 200, NO_STORE)
    } catch (e) {
      if (e instanceof ActionError) return c.json({ error: { message: e.message } }, 422)
      d.log('error', 'API trang lỗi', { app: d.app, ws: v.ws, err: (e as Error).message })
      return c.json({ error: { message: 'Lỗi tạm thời — thử lại sau ít phút.' } }, 500)
    }
  }
}

/* ---------- App ---------- */

export const jiraTicket: AppDef = {
  name: 'jira-ticket',
  prefix: '/jt',
  tables: ['jira_ticket'],

  routes(r, d) {
    const pub = d.cfg.publicUrl

    r.post('/jt/cards/conversation', cardRoute(d, async ({ ticket, recordId }) => {
      if (!recordId) return emptyCard('Mở thẻ từ một hội thoại')
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      if (!daNoi(s)) return emptyCard('Chưa nối Jira — quản trị viên mở hồ sơ một khách › ⋯ › "Cài Ticket Jira".', undefined, 0)
      const ve = await kyVe(d.creds.clientSecret, { ws: ticket.ws, uid: ticket.uid, conv: recordId })
      const nutTao: Block = { type: 'button', label: 'Tạo ticket Jira', style: 'primary', action: { kind: 'modal', url: `${pub}/jt/tao/${ve}`, size: 'lg' } }
      const rows = await ds(d, ticket.ws, 'conversation_id', recordId)
      if (!rows.length) return card([{ type: 'empty', text: 'Hội thoại này chưa có ticket Jira' }, nutTao], { ttl: 0 })
      const tts = await voiTrangThai(d, ticket.ws, await moJira(d, s), rows)
      return card([...khoiTicket(s, rows, tts), { type: 'divider' }, nutTao], { ttl: 60 })
    }))

    r.post('/jt/cards/contact', cardRoute(d, async ({ ticket, recordId }) => {
      if (!recordId) return emptyCard('Mở thẻ từ một hồ sơ khách')
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      if (!daNoi(s)) return emptyCard('Chưa nối Jira — quản trị viên mở hồ sơ một khách › ⋯ › "Cài Ticket Jira".', undefined, 0)
      const rows = await ds(d, ticket.ws, 'contact_id', recordId)
      if (!rows.length) return emptyCard('Khách này chưa có ticket Jira. Tạo từ thẻ "Ticket Jira" trong hội thoại với khách.')
      const tts = await voiTrangThai(d, ticket.ws, await moJira(d, s), rows)
      return card(khoiTicket(s, rows, tts), { ttl: 60 })
    }))

    /* Hộp thoại tạo ticket */
    r.get('/jt/tao/:ve', veTrang(d, async ({ ticket, conv, ve }) => {
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      if (!daNoi(s)) return page('Tạo ticket Jira', '<p class="err">Chưa nối Jira — mở "Cài đặt Jira" trước.</p>')
      if (!conv) return page('Tạo ticket Jira', '<p class="err">Thiếu hội thoại — mở lại từ thẻ trong hội thoại.</p>')
      let h: HoiThoai
      let tin: Tin[] = []
      try {
        h = await docHoiThoai(d, ticket.ws, conv)
        tin = await docTin(d, ticket.ws, conv).catch(() => [])
      } catch (e) {
        if (e instanceof ActionError) return page('Tạo ticket Jira', `<p class="err">${esc(e.message)}</p>`)
        throw e
      }
      const g = goiY(h, tin)
      return page('Tạo ticket Jira', `
<h2>Tạo ticket Jira</h2>
<p class="nx-muted">Vào project <b>${esc(s.projectKey)}</b> · loại <b>${esc(s.issueType)}</b> · ${esc(s.site.replace('https://', ''))}</p>
<div id="form">
<label for="td">Tiêu đề (bắt buộc, tối đa ${MAX_TIEU_DE} ký tự)</label>
<input id="td" maxlength="${MAX_TIEU_DE}" value="${esc(g.tieuDe)}">
<label for="mt">Mô tả (đã điền sẵn ${tin.length} tin gần nhất — xoá bớt thông tin không cần gửi sang Jira)</label>
<textarea id="mt" rows="12" maxlength="${MAX_MO_TA}">${esc(g.moTa)}</textarea>
<div class="nx-row" style="margin-top:12px"><button id="tao">Tạo ticket</button><span id="tb" class="nx-muted" role="status"></span></div>
</div>
<div id="xong" hidden><nx-banner tone="success">Đã tạo <a id="lk" target="_blank" rel="noopener noreferrer"></a>. Mã ticket đã ghi lên hội thoại${h.linkedCrmContactId ? ' và dòng thời gian của khách' : ''}.</nx-banner>
<p class="nx-muted nx-hint-no-bridge" style="margin-top:12px">Bấm × ở góc trên để đóng, rồi tải lại hội thoại để thẻ hiện ticket mới.</p>
<button id="dong" class="secondary nx-only-bridge" style="margin-top:12px">Đóng</button></div>`, `
var khoa = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random())
var tb = document.getElementById('tb')
document.getElementById('tao').onclick = async function () {
  var b = this; b.setAttribute('aria-busy', 'true'); b.disabled = true; tb.textContent = 'Đang tạo…'; tb.className = 'muted'
  try {
    var res = await fetch('/jt/tao', { method: 'POST', headers: { 'content-type': 'application/json', 'x-jt-ve': ${JSON.stringify(ve)} },
      body: JSON.stringify({ tieuDe: document.getElementById('td').value, moTa: document.getElementById('mt').value, khoa: khoa }) })
    var j = await res.json().catch(function () { return {} })
    if (!res.ok) throw new Error((j.error && j.error.message) || ('Lỗi ' + res.status))
    var r = j.result
    var lk = document.getElementById('lk'); lk.textContent = r.key; lk.href = r.url
    document.getElementById('form').hidden = true; document.getElementById('xong').hidden = false
    nxToast('Đã tạo ' + r.key)
  } catch (e) { tb.textContent = e.message; tb.className = 'err'; b.disabled = false }
  finally { b.removeAttribute('aria-busy') }
}
document.getElementById('dong').onclick = function () { nxClose() }`)
    }))

    r.post('/jt/tao', veApi(d, async ({ ticket, conv, body }) => {
      const tieuDe = typeof body.tieuDe === 'string' ? body.tieuDe.replace(/\s+/g, ' ').trim() : ''
      const moTa = typeof body.moTa === 'string' ? body.moTa.trim() : ''
      const khoa = typeof body.khoa === 'string' ? body.khoa : ''
      if (!conv) throw new ActionError('Thiếu hội thoại')
      if (!tieuDe) throw new ActionError('Nhập tiêu đề')
      if (tieuDe.length > MAX_TIEU_DE) throw new ActionError(`Tiêu đề tối đa ${MAX_TIEU_DE} ký tự`)
      if (moTa.length > MAX_MO_TA) throw new ActionError(`Mô tả tối đa ${MAX_MO_TA} ký tự`)
      if (!khoa || khoa.length > 100) throw new ActionError('Thiếu khoá chống tạo trùng — mở lại hộp thoại')
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      if (!daNoi(s)) throw new ActionError('Chưa nối Jira — mở "Cài đặt Jira" trước')

      try {
        const { result } = await once(d.db, d.app, ticket.ws, `tao:${khoa}`, async () => {
          const h = await docHoiThoai(d, ticket.ws, conv) // cũng chặn hội thoại của công ty khác (404)
          const j = await moJira(d, s)
          let tao: { key: string }
          try {
            tao = await jira<{ key: string }>(d, j, 'POST', '/rest/api/3/issue', {
              fields: {
                project: { key: s.projectKey },
                issuetype: { name: s.issueType },
                summary: tieuDe,
                description: adf([...moTa.split(/\n{2,}/), `— Tạo từ NextX lúc ${ngayGio(new Date())}`]),
                labels: ['nextx'],
              },
            })
          } catch (e) {
            if (e instanceof LoiJira) throw new ActionError(cauLoi(e, s.projectKey))
            throw e
          }
          const url = `${s.site}/browse/${tao.key}`
          await d.db.run(
            `INSERT INTO jira_ticket (workspace_id, issue_key, conversation_id, contact_id, tieu_de, trang_thai, nguoi_tao, tao_luc) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
             ON CONFLICT (workspace_id, issue_key) DO NOTHING`,
            [ticket.ws, tao.key, conv, h.linkedCrmContactId ?? null, tieuDe, ticket.uid, new Date().toISOString()],
          )
          const tt = await trangThai(d, j, tao.key)
          await ghiTruong(d, ticket.ws, conv, { key: tao.key, link: url, ...(tt ? { trangThai: tt.ten } : {}) })
          if (h.linkedCrmContactId) {
            try {
              await d.client.raw(ticket.ws, 'POST', `/api/v1/crm/contacts/${encodeURIComponent(h.linkedCrmContactId)}/app-events`, {
                title: `Đã tạo ticket Jira ${tao.key}`, description: tieuDe, externalId: tao.key, url,
              })
            } catch (e) {
              d.log('warn', 'ghi dòng thời gian khách lỗi', { app: d.app, ws: ticket.ws, status: (e as { status?: number }).status ?? 0 })
            }
          }
          d.log('info', 'đã tạo ticket Jira', { app: d.app, ws: ticket.ws, key: tao.key })
          return { key: tao.key, url }
        })
        return result
      } catch (e) {
        if (e instanceof IdemBusyError) throw new ActionError('Đang tạo — đợi vài giây')
        throw e
      }
    }))

    /* Cài đặt (settings.app + hộp thoại từ ⋯ hồ sơ khách / nút trên thẻ) */
    r.get('/jt/settings', pageRoute(d, async ({ ticket }) => {
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      const so = (await first<{ n: number }>(d.db, `SELECT COUNT(*) AS n FROM jira_ticket WHERE workspace_id = ?`, [ticket.ws]))?.n ?? 0
      return page('Cài đặt — Ticket Jira', `
<h2>Nối Jira Cloud</h2>
<p class="muted">Nhân viên tạo ticket Jira ngay trong hội thoại với khách. App dùng một tài khoản Jira của công ty bạn để tạo ticket.</p>
${d.cfg.dataKey ? '' : '<p class="err">Máy chủ app chưa cấu hình khoá mã hoá — chưa lưu được API token.</p>'}
<label for="site">Site Jira</label>
<input id="site" placeholder="ten-cong-ty.atlassian.net" value="${esc(s.site.replace('https://', ''))}" autocomplete="off">
<label for="email">Email tài khoản Jira</label>
<input id="email" type="email" value="${esc(s.email)}" autocomplete="off">
<label for="tok">API token ${s.tokenEnc ? `<span class="muted">(đang dùng: …${esc(s.tokenCuoi)}; để trống nếu giữ nguyên)</span>` : '<span class="muted">(tạo ở id.atlassian.com › Bảo mật › Token API)</span>'}</label>
<input id="tok" type="password" autocomplete="new-password">
<label for="pk">Project key (chữ trước số ticket, vd KAN trong KAN-1)</label>
<input id="pk" maxlength="10" value="${esc(s.projectKey)}" style="text-transform:uppercase">
<label for="it">Loại ticket</label>
<input id="it" value="${esc(s.issueType)}">
<button id="luu">Kiểm kết nối và lưu</button> <span id="tb" class="muted" role="status"></span>
<p class="muted" style="margin-top:1.5rem">Đã tạo ${so} ticket từ NextX.</p>`, `
var tb = document.getElementById('tb')
document.getElementById('luu').onclick = async function () {
  var b = this; b.setAttribute('aria-busy', 'true'); tb.textContent = 'Đang kiểm…'; tb.className = 'muted'
  try {
    var r = (await nxApi('/jt/settings', { site: document.getElementById('site').value, email: document.getElementById('email').value,
      token: document.getElementById('tok').value, projectKey: document.getElementById('pk').value, issueType: document.getElementById('it').value })).result
    tb.textContent = 'Đã nối project ' + r.projectName; nxToast('Đã lưu cài đặt Jira'); document.getElementById('tok').value = ''
  } catch (e) { tb.textContent = e.message; tb.className = 'err' }
  finally { b.removeAttribute('aria-busy') }
}`)
    }))

    r.post('/jt/settings', pageApiRoute(d, async ({ ticket, body }) => {
      const cu = await settingsOf(d, ticket.ws, chuanHoa)
      const site = chuanSite(typeof body.site === 'string' ? body.site : '')
      if (!site) throw new ActionError('Site phải có dạng ten-cong-ty.atlassian.net (Jira Cloud)')
      const email = typeof body.email === 'string' ? body.email.trim() : ''
      if (!EMAIL.test(email)) throw new ActionError('Email chưa đúng')
      const projectKey = typeof body.projectKey === 'string' ? body.projectKey.trim().toUpperCase() : ''
      if (!PROJECT_KEY.test(projectKey)) throw new ActionError('Project key là 2–10 chữ in hoa/số, bắt đầu bằng chữ (vd KAN)')
      const issueType = typeof body.issueType === 'string' && body.issueType.trim() ? body.issueType.trim().slice(0, 60) : 'Task'
      if (!d.cfg.dataKey) throw new ActionError('Máy chủ app chưa cấu hình khoá mã hoá — báo nhà phát triển app')
      const tokMoi = typeof body.token === 'string' ? body.token.trim() : ''
      // Đổi site hoặc email thì phải nhập lại token (token cũ thuộc tài khoản khác).
      if (!tokMoi && (!cu.tokenEnc || cu.site !== site || cu.email !== email)) throw new ActionError('Nhập API token')
      if (tokMoi.length > 500) throw new ActionError('API token quá dài')
      const token = tokMoi || (await decrypt(cu.tokenEnc!, d.cfg.dataKey))

      let p: { name?: string; issueTypes?: { name?: string; subtask?: boolean }[] }
      try {
        p = await jira(d, { site, auth: basic(email, token) }, 'GET', `/rest/api/3/project/${encodeURIComponent(projectKey)}`)
      } catch (e) {
        if (e instanceof LoiJira) throw new ActionError(cauLoi(e, projectKey))
        throw e
      }
      const loai = (p.issueTypes ?? []).filter((x) => !x.subtask && x.name).map((x) => x.name!)
      const khop = loai.find((x) => x.toLowerCase() === issueType.toLowerCase())
      if (loai.length && !khop) throw new ActionError(`Project ${projectKey} không có loại "${issueType}". Có: ${loai.join(', ')}`)

      const s: JiraSettings = {
        site, email, projectKey, issueType: khop ?? issueType,
        tokenEnc: tokMoi ? await encrypt(tokMoi, d.cfg.dataKey) : cu.tokenEnc,
        tokenCuoi: tokMoi ? tokMoi.slice(-4) : cu.tokenCuoi,
      }
      await saveSettings(d, ticket.ws, s)
      return { projectName: p.name ?? projectKey, issueType: s.issueType, tokenCuoi: s.tokenCuoi }
    }))
  },
}
