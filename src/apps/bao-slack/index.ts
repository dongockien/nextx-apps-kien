/**
 * App 03 · Báo Slack khi khách VIP nhắn tin (bài 43).
 *
 * Luồng: NextX gửi webhook `message.received` ⇒ app tra hồ sơ khách CRM (`crmContactId` trong sự kiện) ⇒ khách khớp
 * luật VIP của công ty (thẻ hoặc hạng) ⇒ gửi một tin vào kênh Slack qua Incoming Webhook của công ty.
 * - Lõi NextX không có tích hợp Slack và không có trường "VIP" [nguồn: llms-full.txt, openapi 2026-12-06.4, 07/12/2026]
 *   ⇒ VIP = thẻ/hạng do công ty chọn trong trang cài đặt.
 * - Giãn cách theo hội thoại (mặc định 10 phút) để khách nhắn liên tục không dội kênh Slack.
 * - Không lưu nội dung tin; URL Slack mã hoá AES-GCM bằng APP_DATA_KEY, trang cài đặt chỉ hiện 4 ký tự cuối.
 * - Slack lỗi tạm (429/5xx/mạng) ⇒ ném lỗi để NextX giao lại webhook; URL hỏng (4xx) ⇒ ghi nhật ký, không thử lại.
 */
import type { WebhookEvent } from '@nextxai/sdk/webhooks'
import { ActionError, pageApiRoute, pageRoute, saveSettings, settingsOf, type AppDef, type AppDeps } from '../../core/app.js'
import { ngayGio } from '../../core/format.js'
import { esc, page } from '../../core/html.js'
import { decrypt, encrypt } from '../../core/secure.js'
import { first } from '../../core/store.js'

export const SLACK_URL = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/-]{10,200}$/
export const MAC_DINH_GIAN_CACH = 10
const MAX_NOI_DUNG = 300

export interface BaoSlackSettings {
  /** URL Incoming Webhook đã mã hoá (null = chưa nối Slack). */
  slackEnc: string | null
  /** 4 ký tự cuối URL để người dùng nhận ra kênh đã nối. */
  slackCuoi: string
  /** Tên thẻ khách coi là VIP (so không phân biệt hoa thường). */
  theVip: string[]
  /** Giá trị hạng (`tier`) coi là VIP. */
  hangVip: string[]
  /** Phút giãn cách giữa hai lần báo cùng một hội thoại (0 = báo mọi tin). */
  gianCachPhut: number
  /** Kèm nội dung tin (cắt 300 ký tự) trong Slack. */
  kemNoiDung: boolean
}

const danhSach = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((x) => x.slice(0, 50))

export function chuanHoa(raw: unknown): BaoSlackSettings {
  const r = (raw ?? {}) as Record<string, unknown>
  const g = Number(r.gianCachPhut)
  return {
    slackEnc: typeof r.slackEnc === 'string' && r.slackEnc ? r.slackEnc : null,
    slackCuoi: typeof r.slackCuoi === 'string' ? r.slackCuoi.slice(-4) : '',
    theVip: r.theVip === undefined ? ['VIP'] : danhSach(r.theVip),
    hangVip: danhSach(r.hangVip),
    gianCachPhut: Number.isFinite(g) && g >= 0 ? Math.min(Math.floor(g), 1440) : MAC_DINH_GIAN_CACH,
    kemNoiDung: r.kemNoiDung !== false,
  }
}

interface Contact {
  fullName?: string | null
  tier?: string | null
  tags?: { name?: string | null }[] | null
}

export function laVip(c: Contact, s: BaoSlackSettings): boolean {
  const the = new Set(s.theVip.map((x) => x.toLowerCase()))
  if ((c.tags ?? []).some((t) => t.name && the.has(t.name.trim().toLowerCase()))) return true
  const hang = new Set(s.hangVip.map((x) => x.toLowerCase()))
  return !!c.tier && hang.has(c.tier.trim().toLowerCase())
}

/** Thoát ký tự điều khiển của Slack mrkdwn. */
const slackEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function tinSlack(o: { ten: string; kenh: string; noiDung: string | null; luc: string }) {
  const dong1 = `:star: Khách VIP *${slackEsc(o.ten)}* vừa nhắn qua *${slackEsc(o.kenh)}* lúc ${slackEsc(o.luc)}`
  const text = o.noiDung ? `${dong1}\n>${slackEsc(o.noiDung).replace(/\n/g, '\n>')}` : dong1
  return { text }
}

interface TinNhan {
  messageId?: string
  conversationId?: string
  crmContactId?: string | null
  channel?: string
  channelName?: string
  direction?: string
  text?: string | null
  sentAt?: string
  sender?: { name?: string; type?: string }
}

class LoiTam extends Error {}

async function guiSlack(d: AppDeps, url: string, body: unknown): Promise<'ok' | 'url_hong'> {
  let res: Response
  try {
    res = await d.http(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5_000) })
  } catch (e) {
    throw new LoiTam(`Slack không phản hồi: ${(e as Error).name}`)
  }
  if (res.ok) return 'ok'
  if (res.status === 429 || res.status >= 500) throw new LoiTam(`Slack ${res.status}`)
  return 'url_hong'
}

async function ghi(d: AppDeps, ws: string, m: TinNhan, ketQua: string) {
  await d.db.run(
    `INSERT INTO bao_slack_nhat_ky (workspace_id, message_id, conversation_id, contact_id, ket_qua, luc) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (workspace_id, message_id) DO UPDATE SET ket_qua = excluded.ket_qua, luc = excluded.luc`,
    [ws, m.messageId!, m.conversationId ?? null, m.crmContactId ?? null, ketQua, new Date().toISOString()],
  )
}

async function xuLyTin(d: AppDeps, ws: string, m: TinNhan, now = new Date()) {
  if (!m.messageId || m.direction?.toLowerCase() === 'out') return
  const s = await settingsOf(d, ws, chuanHoa)
  if (!s.slackEnc) return ghi(d, ws, m, 'chua_cai')
  if (!m.crmContactId) return ghi(d, ws, m, 'khong_vip')
  if (!d.cfg.dataKey) throw new LoiTam('máy chủ thiếu APP_DATA_KEY')

  const { data, response } = await d.client.api(ws).GET('/api/v1/crm/contacts/{id}', { params: { path: { id: m.crmContactId } } })
  if (!data) {
    if (response.status === 404) return ghi(d, ws, m, 'khong_vip')
    throw new LoiTam(`đọc khách ${response.status}`)
  }
  if (!laVip(data as Contact, s)) return ghi(d, ws, m, 'khong_vip')

  if (m.conversationId && s.gianCachPhut > 0) {
    const r = await first<{ gui_luc: string }>(d.db, `SELECT gui_luc FROM bao_slack_hoi_thoai WHERE workspace_id = ? AND conversation_id = ?`, [ws, m.conversationId])
    if (r && now.getTime() - Date.parse(r.gui_luc) < s.gianCachPhut * 60_000) return ghi(d, ws, m, 'gan_day')
  }

  const url = await decrypt(s.slackEnc, d.cfg.dataKey)
  const noiDung = s.kemNoiDung && m.text ? m.text.trim().slice(0, MAX_NOI_DUNG) || null : null
  const kq = await guiSlack(d, url, tinSlack({
    ten: (data as Contact).fullName || m.sender?.name || 'Khách',
    kenh: m.channelName || m.channel || 'kênh chat',
    noiDung,
    luc: ngayGio(m.sentAt ?? now),
  }))
  if (kq === 'url_hong') return ghi(d, ws, m, 'loi_url')
  if (m.conversationId)
    await d.db.run(
      `INSERT INTO bao_slack_hoi_thoai (workspace_id, conversation_id, gui_luc) VALUES (?, ?, ?)
       ON CONFLICT (workspace_id, conversation_id) DO UPDATE SET gui_luc = excluded.gui_luc`,
      [ws, m.conversationId, now.toISOString()],
    )
  await ghi(d, ws, m, 'da_gui')
}

const KET_QUA: Record<string, string> = {
  da_gui: 'Đã báo Slack',
  khong_vip: 'Không phải VIP',
  gan_day: 'Bỏ qua (vừa báo hội thoại này)',
  loi_url: 'Lỗi: URL Slack không còn dùng được',
  chua_cai: 'Chưa nối Slack',
}

export const baoSlack: AppDef = {
  name: 'bao-slack',
  prefix: '/bs',
  tables: ['bao_slack_nhat_ky', 'bao_slack_hoi_thoai'],

  async onEvent(ev: WebhookEvent, ws, d) {
    if (ev.type !== 'message.received') return
    const data = (ev as unknown as { data?: Record<string, unknown> }).data ?? {}
    // Tài liệu: thân tin ở data.object; chấp nhận cả data phẳng để không bỏ sót.
    const m = ((data.object && typeof data.object === 'object' ? data.object : data) ?? {}) as TinNhan
    if (!m.messageId) {
      // Chỉ ghi TÊN trường (không giá trị) để biết hình dạng sự kiện thật.
      d.log('warn', 'tin nhắn thiếu messageId, bỏ qua', { app: d.app, ws, event: ev.id, keys: Object.keys(m).join(',') || '(rỗng)', dataKeys: Object.keys(data).join(',') })
      return
    }
    await xuLyTin(d, ws, m)
    d.log('info', 'tin nhắn đã xử lý', { app: d.app, ws, message_id: m.messageId })
  },

  routes(r, d) {
    r.get('/bs/settings', pageRoute(d, async ({ ticket }) => {
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      const log = await d.db.all<{ ket_qua: string; luc: string }>(
        `SELECT ket_qua, luc FROM bao_slack_nhat_ky WHERE workspace_id = ? ORDER BY luc DESC LIMIT 10`, [ticket.ws])
      const thieuKhoa = !d.cfg.dataKey
      return page('Cài đặt — Báo Slack khách VIP', `
<h2>Báo Slack khi khách VIP nhắn tin</h2>
<p class="muted">Khách có thẻ hoặc hạng VIP nhắn vào bất kỳ kênh chat nào ⇒ một tin vào kênh Slack của bạn.</p>
${thieuKhoa ? '<p class="err">Máy chủ app chưa cấu hình khoá mã hoá — chưa lưu được URL Slack.</p>' : ''}
<label for="url">URL Incoming Webhook của Slack ${s.slackEnc ? `<span class="muted">(đang nối: …${esc(s.slackCuoi)}; để trống nếu giữ nguyên)</span>` : ''}</label>
<input id="url" type="url" placeholder="https://hooks.slack.com/services/…" autocomplete="off">
<label for="the">Thẻ khách coi là VIP (phẩy ngăn cách)</label>
<input id="the" value="${esc(s.theVip.join(', '))}">
<label for="hang">Hạng khách coi là VIP (tuỳ chọn, phẩy ngăn cách)</label>
<input id="hang" value="${esc(s.hangVip.join(', '))}">
<label for="gc">Giãn cách giữa hai lần báo cùng một hội thoại (phút, 0 = báo mọi tin)</label>
<input id="gc" type="number" min="0" max="1440" value="${s.gianCachPhut}">
<label><input id="nd" type="checkbox" style="width:auto;min-height:0" ${s.kemNoiDung ? 'checked' : ''}> Kèm nội dung tin (tối đa ${MAX_NOI_DUNG} ký tự)</label>
<button id="luu">Lưu</button> <button id="thu" ${s.slackEnc ? '' : 'disabled'}>Gửi tin thử</button> <span id="tb" class="muted" role="status"></span>
<h3 style="margin-top:1.5rem">10 lượt gần nhất</h3>
${log.length ? `<table><tr><th>Lúc</th><th>Kết quả</th></tr>${log.map((x) => `<tr><td>${esc(ngayGio(x.luc))}</td><td>${esc(KET_QUA[x.ket_qua] ?? x.ket_qua)}</td></tr>`).join('')}</table>` : '<p class="muted">Chưa có tin nhắn nào.</p>'}`, `
var tb = document.getElementById('tb')
function bao(t, loi) { tb.textContent = t; tb.className = loi ? 'err' : 'muted' }
async function chay(b, fn) { b.setAttribute('aria-busy', 'true'); bao(''); try { await fn() } catch (e) { bao(e.message, true) } finally { b.removeAttribute('aria-busy') } }
document.getElementById('luu').onclick = function () { var b = this; chay(b, async function () {
  await nxApi('/bs/settings', { slackUrl: document.getElementById('url').value.trim(), theVip: document.getElementById('the').value,
    hangVip: document.getElementById('hang').value, gianCachPhut: document.getElementById('gc').value, kemNoiDung: document.getElementById('nd').checked })
  bao('Đã lưu'); nxToast('Đã lưu cài đặt'); document.getElementById('url').value = ''; document.getElementById('thu').disabled = false
}) }
document.getElementById('thu').onclick = function () { var b = this; chay(b, async function () {
  await nxApi('/bs/test', {}); bao('Đã gửi — xem kênh Slack'); nxToast('Đã gửi tin thử')
}) }`)
    }))

    r.post('/bs/settings', pageApiRoute(d, async ({ ticket, body }) => {
      const cu = await settingsOf(d, ticket.ws, chuanHoa)
      const url = typeof body.slackUrl === 'string' ? body.slackUrl.trim() : ''
      let slackEnc = cu.slackEnc
      let slackCuoi = cu.slackCuoi
      if (url) {
        if (!SLACK_URL.test(url)) throw new ActionError('URL phải có dạng https://hooks.slack.com/services/…')
        if (!d.cfg.dataKey) throw new ActionError('Máy chủ app chưa cấu hình khoá mã hoá — báo nhà phát triển app')
        slackEnc = await encrypt(url, d.cfg.dataKey)
        slackCuoi = url.slice(-4)
      }
      const g = Number(body.gianCachPhut)
      if (!Number.isInteger(g) || g < 0 || g > 1440) throw new ActionError('Giãn cách là số phút từ 0 đến 1440')
      const s = chuanHoa({ slackEnc, slackCuoi, theVip: body.theVip ?? '', hangVip: body.hangVip ?? '', gianCachPhut: g, kemNoiDung: body.kemNoiDung !== false })
      if (!s.theVip.length && !s.hangVip.length) throw new ActionError('Cần ít nhất một thẻ hoặc một hạng VIP')
      await saveSettings(d, ticket.ws, s)
      return { slackCuoi: s.slackCuoi, theVip: s.theVip, hangVip: s.hangVip, gianCachPhut: s.gianCachPhut, kemNoiDung: s.kemNoiDung }
    }))

    r.post('/bs/test', pageApiRoute(d, async ({ ticket }) => {
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      if (!s.slackEnc || !d.cfg.dataKey) throw new ActionError('Chưa nối Slack — dán URL rồi bấm Lưu trước')
      let kq: 'ok' | 'url_hong'
      try {
        kq = await guiSlack(d, await decrypt(s.slackEnc, d.cfg.dataKey), { text: ':white_check_mark: Tin thử từ app "Báo Slack khách VIP" trên NextX — kênh này sẽ nhận báo khi khách VIP nhắn tin.' })
      } catch (e) {
        if (e instanceof LoiTam) throw new ActionError('Slack đang không phản hồi — thử lại sau ít phút')
        throw e
      }
      if (kq === 'url_hong') throw new ActionError('Slack từ chối URL này (đã xoá hoặc sai) — tạo lại Incoming Webhook')
      return { sent: true }
    }))
  },
}
