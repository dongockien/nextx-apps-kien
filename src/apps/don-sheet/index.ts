/**
 * App 04 · Đơn bán từ Google Sheet (bài T6). Thiết kế: 09-app04-thiet-ke.md · wireframe: apps/don-sheet/docs/wireframe.html.
 *
 * Luồng: shop gõ đơn vào một Google Sheet chung ⇒ mỗi phút app đọc Sheet (tài khoản dịch vụ của app, khách chia sẻ
 * quyền Xem) ⇒ nhóm dòng theo Mã đơn ⇒ nhóm nào ĐỨNG YÊN qua hai lần đọc (≥ 1 phút) và Mã đơn chưa xử lý ⇒
 * `POST /sales/open/orders` với `externalOrderId = gs:<Mã đơn>` ⇒ ghi kết quả theo dòng.
 * - Chống trùng hai lớp: bảng `don_sheet_dong` của app + NextX tự chống trùng theo externalOrderId (đo D1: gửi lại ⇒
 *   200 idempotentReplay, cùng mã đơn).
 * - Không gửi tiền đã trả (cần quyền thanh toán — đo D1 403, góp ý G-31). Đơn vào NextX ở dạng Nháp (DRAFT).
 * - Không lưu tên/SĐT/địa chỉ khách: đọc từ Sheet rồi gửi thẳng; bảng chỉ có Mã đơn, số dòng, dấu vân tay, kết quả.
 * [đo 09/12] token app gọi được open/orders, open/branches, open/sources (openapi ghi chỉ api_key — G-30).
 */
import { ActionError, cardRoute, pageApiRoute, pageRoute, saveSettings, settingsOf, type AppDef, type AppDeps } from '../../core/app.js'
import { card, emptyCard, type Block } from '../../core/blocks.js'
import { ngayGio } from '../../core/format.js'
import { esc, page } from '../../core/html.js'
import { NextxApiError } from '../../core/nextx.js'
import { first } from '../../core/store.js'
import { GoogleSheets, LoiGoogle } from './google.js'
import { cheSo, docBang, dongChu, MAU_TIEU_DE, maSheet, thanDon, type Don } from './phan-tich.js'

/** Tối đa số đơn tạo mỗi lần đọc / công ty (giữ nhịp với NextX; phần còn lại tạo ở lần sau). */
export const TOI_DA_MOI_LAN = 20
const TOI_DA_KIEM_MA_HANG = 30

/* ---------- Cài đặt ---------- */

export interface SheetSettings {
  sheetId: string
  tab: string
  /** Mã nguồn trong danh mục "Nguồn" của cửa hàng; rỗng = không gắn (đo D2: danh mục có thể trống). */
  nguon: string
  bat: boolean
  batLuc: string | null
}

export function chuanHoa(raw: unknown): SheetSettings {
  const r = (raw ?? {}) as Record<string, unknown>
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  return {
    sheetId: (typeof r.sheetId === 'string' && maSheet(r.sheetId)) || '',
    tab: str(r.tab, 100) || 'Đơn',
    nguon: str(r.nguon, 60),
    bat: r.bat === true,
    batLuc: typeof r.batLuc === 'string' ? r.batLuc : null,
  }
}

const linkSheet = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`

/* ---------- Google + NextX ---------- */

const googleCua = new WeakMap<AppDeps, GoogleSheets | null>()
function google(d: AppDeps): GoogleSheets {
  if (!googleCua.has(d)) googleCua.set(d, d.cfg.googleSa ? new GoogleSheets(d.cfg.googleSa, d.http) : null)
  const g = googleCua.get(d)
  if (!g) throw new ActionError('Máy chủ app chưa cấu hình tài khoản Google — báo nhà phát triển app')
  return g
}

/** Câu lỗi NextX (RFC 7807 title/detail) đã che số dài; không có thì câu chung theo mã. */
export function cauLoiNextx(e: NextxApiError): string {
  const m = /→ \d+: (.*)$/s.exec(e.message)
  let cau = ''
  try {
    const j = JSON.parse(m?.[1] ?? '') as { title?: string; detail?: string }
    cau = j.detail || j.title || ''
  } catch {
    /* thân không phải JSON */
  }
  return cheSo(cau || `NextX từ chối đơn (mã ${e.status})`).slice(0, 300)
}

async function bam(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(h).slice(0, 12), (x) => x.toString(16).padStart(2, '0')).join('')
}

interface Dong {
  ma_don: string
  dong: string
  van_tay: string
  trang_thai: 'cho' | 'loi' | 'da_tao' | 'bo_qua'
  ly_do: string | null
  order_id: string | null
  order_code: string | null
  sua_sau: number
  cap_nhat: string
}

async function ghiDong(d: AppDeps, ws: string, r: Omit<Dong, 'cap_nhat'>, now: Date) {
  await d.db.run(
    `INSERT INTO don_sheet_dong (workspace_id, ma_don, dong, van_tay, trang_thai, ly_do, order_id, order_code, sua_sau, cap_nhat)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (workspace_id, ma_don) DO UPDATE SET dong = excluded.dong, van_tay = excluded.van_tay, trang_thai = excluded.trang_thai,
       ly_do = excluded.ly_do, order_id = excluded.order_id, order_code = excluded.order_code, sua_sau = excluded.sua_sau, cap_nhat = excluded.cap_nhat`,
    [ws, r.ma_don, r.dong, r.van_tay, r.trang_thai, r.ly_do, r.order_id, r.order_code, r.sua_sau, now.toISOString()],
  )
}

async function ghiTinhTrang(d: AppDeps, ws: string, now: Date, o: { ok: true; dongKhongMa: number[] } | { ok: false; loi: string }) {
  if (o.ok)
    await d.db.run(
      `INSERT INTO don_sheet_tinh_trang (workspace_id, doc_luc, loi_doc, loi_luc, dong_khong_ma) VALUES (?, ?, NULL, NULL, ?)
       ON CONFLICT (workspace_id) DO UPDATE SET doc_luc = excluded.doc_luc, loi_doc = NULL, loi_luc = NULL, dong_khong_ma = excluded.dong_khong_ma`,
      [ws, now.toISOString(), JSON.stringify(o.dongKhongMa.slice(0, 50))],
    )
  else
    await d.db.run(
      `INSERT INTO don_sheet_tinh_trang (workspace_id, loi_doc, loi_luc) VALUES (?, ?, ?)
       ON CONFLICT (workspace_id) DO UPDATE SET loi_doc = excluded.loi_doc, loi_luc = excluded.loi_luc`,
      [ws, o.loi, now.toISOString()],
    )
}

async function bangCu(d: AppDeps, ws: string): Promise<Map<string, Dong>> {
  const rows = await d.db.all<Dong>(`SELECT * FROM don_sheet_dong WHERE workspace_id = ?`, [ws])
  return new Map(rows.map((r) => [r.ma_don, r]))
}

/* ---------- Đồng bộ ---------- */

export interface KetQuaDongBo {
  doc: boolean
  loiDoc?: string
  daTao: number
  dangCho: number
  loi: number
}

const dangChay = new Set<string>()

/**
 * Một lần đọc Sheet của một công ty. Nhóm dòng mới hoặc vừa sửa ⇒ "chờ" (ghi dấu vân tay); lần sau vẫn y nguyên ⇒ tạo đơn.
 * Lỗi dữ liệu ⇒ "lỗi" theo dòng, chỉ thử lại khi dòng được sửa. NextX 5xx/429/mạng ⇒ để "chờ", lần sau thử lại.
 */
export async function dongBo(d: AppDeps, ws: string, now = new Date()): Promise<KetQuaDongBo> {
  const kq: KetQuaDongBo = { doc: false, daTao: 0, dangCho: 0, loi: 0 }
  const s = await settingsOf(d, ws, chuanHoa)
  if (!s.sheetId) return { ...kq, loiDoc: 'Chưa nối Google Sheet' }
  if (dangChay.has(ws)) return { ...kq, loiDoc: 'Đang đồng bộ — đợi vài giây' }
  dangChay.add(ws)
  try {
    let values: string[][]
    try {
      values = await google(d).values(s.sheetId, s.tab)
    } catch (e) {
      if (!(e instanceof LoiGoogle) && !(e instanceof ActionError)) throw e
      await ghiTinhTrang(d, ws, now, { ok: false, loi: e.message })
      return { ...kq, loiDoc: e.message }
    }
    const bang = docBang(values)
    if (bang.thieuCot.length) {
      const loi = `Sheet thiếu cột: ${bang.thieuCot.join(', ')} (hàng 1 phải là tiêu đề)`
      await ghiTinhTrang(d, ws, now, { ok: false, loi })
      return { ...kq, loiDoc: loi }
    }
    await ghiTinhTrang(d, ws, now, { ok: true, dongKhongMa: bang.dongKhongMa })
    kq.doc = true
    const cu = await bangCu(d, ws)

    for (const don of bang.don) {
      const vt = await bam(don.noiDung)
      const r = cu.get(don.maDon)
      const dong = dongChu(don.dongs)
      if (r && (r.trang_thai === 'da_tao' || r.trang_thai === 'bo_qua')) {
        if (r.trang_thai === 'da_tao' && r.van_tay !== vt && !r.sua_sau) await ghiDong(d, ws, { ...r, sua_sau: 1 }, now)
        continue
      }
      if (don.loi.length) {
        const ly = cheSo(don.loi.slice(0, 3).join(' · ') + (don.loi.length > 3 ? ` (+${don.loi.length - 3} lỗi)` : ''))
        if (!r || r.trang_thai !== 'loi' || r.ly_do !== ly || r.van_tay !== vt || r.dong !== dong)
          await ghiDong(d, ws, { ma_don: don.maDon, dong, van_tay: vt, trang_thai: 'loi', ly_do: ly, order_id: null, order_code: null, sua_sau: 0 }, now)
        kq.loi++
        continue
      }
      if (!r || r.van_tay !== vt) {
        await ghiDong(d, ws, { ma_don: don.maDon, dong, van_tay: vt, trang_thai: 'cho', ly_do: null, order_id: null, order_code: null, sua_sau: 0 }, now)
        kq.dangCho++
        continue
      }
      if (r.trang_thai === 'loi') {
        kq.loi++ // NextX đã từ chối đúng nội dung này — chỉ thử lại khi dòng được sửa
        continue
      }
      if (kq.daTao >= TOI_DA_MOI_LAN) {
        kq.dangCho++
        continue
      }
      try {
        const res = await d.client.raw<{ orderId?: string; orderCode?: string }>(ws, 'POST', '/api/v1/sales/open/orders', thanDon(don, s.nguon))
        await ghiDong(d, ws, { ma_don: don.maDon, dong, van_tay: vt, trang_thai: 'da_tao', ly_do: null, order_id: res.orderId ?? null, order_code: res.orderCode ?? null, sua_sau: 0 }, now)
        kq.daTao++
        d.log('info', 'đã tạo đơn từ Sheet', { app: d.app, ws, order: res.orderCode ?? '' })
      } catch (e) {
        if (e instanceof NextxApiError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 408 && e.status !== 429) {
          await ghiDong(d, ws, { ma_don: don.maDon, dong, van_tay: vt, trang_thai: 'loi', ly_do: cauLoiNextx(e), order_id: null, order_code: null, sua_sau: 0 }, now)
          kq.loi++
        } else {
          d.log('warn', 'tạo đơn lỗi tạm', { app: d.app, ws, status: e instanceof NextxApiError ? e.status : 0 })
          kq.dangCho++
        }
      }
    }
    return kq
  } finally {
    dangChay.delete(ws)
  }
}

/** Đánh dấu "bỏ qua" mọi Mã đơn đang có trong Sheet (bật lần đầu với "Chỉ lấy đơn thêm từ bây giờ"). */
async function boQuaDonCu(d: AppDeps, ws: string, dons: Don[], now: Date): Promise<number> {
  const cu = await bangCu(d, ws)
  let n = 0
  for (const don of dons) {
    if (cu.has(don.maDon)) continue
    await ghiDong(d, ws, { ma_don: don.maDon, dong: dongChu(don.dongs), van_tay: await bam(don.noiDung), trang_thai: 'bo_qua', ly_do: null, order_id: null, order_code: null, sua_sau: 0 }, now)
    n++
  }
  return n
}

/** Mã hàng không có trong NextX (kiểm tối đa 30 mã khác nhau). */
async function maHangThieu(d: AppDeps, ws: string, skus: string[]): Promise<string[]> {
  const thieu: string[] = []
  for (const sku of skus.slice(0, TOI_DA_KIEM_MA_HANG)) {
    const j = await d.client.raw<{ items?: { code?: string }[]; data?: unknown }>(ws, 'GET', `/api/v1/sales/open/products?search=${encodeURIComponent(sku)}&pageSize=20`)
    const ds = (j.items ?? (Array.isArray(j.data) ? j.data : (j.data as { items?: unknown[] } | undefined)?.items) ?? []) as { code?: string }[]
    if (!ds.some((p) => (p.code ?? '').toLowerCase() === sku.toLowerCase())) thieu.push(sku)
  }
  return thieu
}

/* ---------- Trang ---------- */

const NHAN: Record<Dong['trang_thai'], { chu: string; tone: string }> = {
  da_tao: { chu: 'Đã tạo', tone: 'success' },
  cho: { chu: 'Đang chờ', tone: 'warning' },
  loi: { chu: 'Lỗi', tone: 'danger' },
  bo_qua: { chu: 'Bỏ qua', tone: 'neutral' },
}

const ketQuaDong = (r: Dong) => {
  if (r.trang_thai === 'da_tao')
    return r.sua_sau
      ? `Đơn ${esc(r.order_code ?? '')} · dòng bị sửa sau khi tạo — sửa trên NextX`
      : `Đơn <a href="#" data-don="${esc(r.order_id ?? '')}">${esc(r.order_code ?? '')}</a> (Nháp)`
  if (r.trang_thai === 'cho') return 'Dòng mới hoặc vừa sửa — tạo ở lần đọc sau (khoảng 1 phút)'
  if (r.trang_thai === 'bo_qua') return 'Đơn có sẵn lúc bật đồng bộ'
  return esc(r.ly_do ?? '')
}

async function trangDongBo(d: AppDeps, ws: string): Promise<string> {
  const s = await settingsOf(d, ws, chuanHoa)
  if (!s.sheetId)
    return page('Đơn từ Google Sheet', `<h2>Đơn từ Google Sheet</h2>
<nx-empty>Chưa nối Google Sheet.</nx-empty>
<p class="nx-muted">Quản trị viên mở hồ sơ một khách › ⋯ › "Cài Đơn từ Google Sheet".</p>`)
  const tt = await first<{ doc_luc: string | null; loi_doc: string | null; loi_luc: string | null; dong_khong_ma: string | null }>(
    d.db, `SELECT doc_luc, loi_doc, loi_luc, dong_khong_ma FROM don_sheet_tinh_trang WHERE workspace_id = ?`, [ws])
  const rows = await d.db.all<Dong>(
    `SELECT * FROM don_sheet_dong WHERE workspace_id = ? AND trang_thai <> 'bo_qua' ORDER BY cap_nhat DESC, ma_don LIMIT 50`, [ws])
  const khongMa: number[] = tt?.dong_khong_ma ? JSON.parse(tt.dong_khong_ma) : []
  const dong = rows.map((r) => `<tr><td data-nhan="Lúc">${esc(ngayGio(r.cap_nhat))}</td><td data-nhan="Mã đơn Sheet">${esc(r.ma_don)}</td><td data-nhan="Dòng">${esc(r.dong)}</td>
<td><nx-badge tone="${NHAN[r.trang_thai].tone}">${NHAN[r.trang_thai].chu}</nx-badge> ${ketQuaDong(r)}</td></tr>`).join('')
  return page('Đơn từ Google Sheet', `
<div class="nx-row" style="justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px">
<div><h2 style="margin:0">Đơn từ Google Sheet</h2>
<p class="nx-muted" style="margin:4px 0">Tab <b>${esc(s.tab)}</b> · <a href="${esc(linkSheet(s.sheetId))}" target="_blank" rel="noopener noreferrer">mở Sheet ↗</a> ·
đọc lần cuối ${tt?.doc_luc ? esc(ngayGio(tt.doc_luc)) : 'chưa'} · <nx-badge tone="${s.bat ? 'success' : 'neutral'}">${s.bat ? 'Đang bật' : 'Đang tạm dừng'}</nx-badge></p></div>
<div><button id="dongbo">Đồng bộ ngay</button> <button id="batTat" class="secondary">${s.bat ? 'Tạm dừng' : 'Bật lại'}</button> <button id="caiDat" class="ghost">Cài đặt</button></div></div>
<span id="tb" class="nx-muted" role="status"></span>
${tt?.loi_doc ? `<nx-banner tone="danger">Lần đọc lúc ${esc(ngayGio(tt.loi_luc ?? ''))}: ${esc(tt.loi_doc)}</nx-banner>` : ''}
${khongMa.length ? `<nx-banner tone="warning">Dòng ${esc(khongMa.slice(0, 10).join(', '))}${khongMa.length > 10 ? '…' : ''} có dữ liệu nhưng trống Mã đơn — không tạo đơn.</nx-banner>` : ''}
<p class="nx-muted">Đơn vào NextX ở dạng <b>Nháp</b>, nhân viên xác nhận như đơn thường. Dòng mới chỉ được lấy khi đứng yên ít nhất 1 phút (tránh tạo đơn khi đang gõ dở).</p>
${rows.length ? `<table class="nx-xep"><thead><tr><th>Lúc</th><th>Mã đơn Sheet</th><th>Dòng</th><th>Kết quả</th></tr></thead><tbody>${dong}</tbody></table>`
    : '<nx-empty>Chưa có đơn mới từ Sheet. Thêm dòng vào Sheet — khoảng 2 phút sau đơn hiện ở đây.</nx-empty>'}`, `
var tb = document.getElementById('tb')
document.getElementById('dongbo').onclick = async function () {
  var b = this; b.setAttribute('aria-busy', 'true'); b.disabled = true; tb.textContent = 'Đang đọc Sheet…'; tb.className = 'nx-muted'
  try {
    var r = (await nxApi('/gs/dong-bo', {})).result
    if (r.loiDoc) { tb.textContent = r.loiDoc; tb.className = 'err' }
    else { nxToast('Đã đọc Sheet: tạo ' + r.daTao + ' đơn' + (r.dangCho ? ', ' + r.dangCho + ' đang chờ' : '')); location.reload() }
  } catch (e) { tb.textContent = e.message; tb.className = 'err' }
  finally { b.removeAttribute('aria-busy'); b.disabled = false }
}
document.getElementById('caiDat').onclick = function () { location.href = '/gs/settings' + location.search }
document.getElementById('batTat').onclick = async function () {
  var b = this; b.setAttribute('aria-busy', 'true')
  try { await nxApi('/gs/bat-tat', { bat: ${!s.bat} }); location.reload() } catch (e) { tb.textContent = e.message; tb.className = 'err'; b.removeAttribute('aria-busy') }
}
document.querySelectorAll('[data-don]').forEach(function (a) {
  a.onclick = async function (ev) { ev.preventDefault(); var ok = await nxOpenRecord('sales.order', a.getAttribute('data-don'))
    if (!ok) { tb.textContent = 'Mở đơn ' + a.textContent + ' trong Bán hàng › Đơn hàng'; tb.className = 'nx-muted' } }
})`)
}

async function trangCaiDat(d: AppDeps, ws: string): Promise<string> {
  const s = await settingsOf(d, ws, chuanHoa)
  let nguon: { code: string; name: string }[] = []
  try {
    const j = await d.client.raw<unknown>(ws, 'GET', '/api/v1/sales/open/sources')
    nguon = (Array.isArray(j) ? j : []) as { code: string; name: string }[]
  } catch (e) {
    d.log('warn', 'đọc danh mục nguồn lỗi', { app: d.app, ws, status: e instanceof NextxApiError ? e.status : 0 })
  }
  const email = d.cfg.googleSa?.email ?? ''
  const chon = (v: string) => (v === s.nguon ? ' selected' : '')
  return page('Cài đặt — Đơn từ Google Sheet', `
<h2>Đơn từ Google Sheet</h2>
${email ? '' : '<p class="err">Máy chủ app chưa cấu hình tài khoản Google — báo nhà phát triển app.</p>'}
<h3>1. Sheet của bạn</h3>
<label for="link">Link Google Sheet</label>
<input id="link" placeholder="https://docs.google.com/spreadsheets/d/…/edit" value="${s.sheetId ? esc(linkSheet(s.sheetId)) : ''}" autocomplete="off">
<label for="tab">Tên tab (dưới cùng Sheet)</label>
<input id="tab" value="${esc(s.tab)}">
<nx-banner tone="info">Chia sẻ Sheet (quyền <b>Người xem</b>) cho: <code id="email">${esc(email)}</code>
<button id="chep" class="ghost" style="margin:0 0 0 8px;min-height:32px">Chép</button><br>
Hàng 1 là tiêu đề: <b>${MAU_TIEU_DE.map(esc).join(' · ')}</b>. Bắt buộc: Mã đơn, Tên khách, SĐT, Mã hàng, Số lượng. Nhiều dòng cùng Mã đơn = một đơn nhiều mặt hàng.</nx-banner>
<h3>2. Đơn vào đâu</h3>
<label for="nguon">Nguồn đơn</label>
<select id="nguon"><option value=""${chon('')}>(không gắn nguồn)</option>${nguon.map((n) => `<option value="${esc(n.code)}"${chon(n.code)}>${esc(n.name)}</option>`).join('')}</select>
${nguon.length ? '' : '<p class="nx-muted">Danh mục "Nguồn" của cửa hàng đang trống — thêm "Google Sheet" ở Cài đặt › Danh mục tuỳ chọn › Nguồn nếu muốn lọc đơn theo nguồn.</p>'}
${s.batLuc ? '' : `<label style="display:flex;gap:8px;align-items:center"><input id="chiMoi" type="checkbox" checked style="width:auto;min-height:0"> Chỉ lấy đơn thêm từ bây giờ (bỏ qua các Mã đơn đang có trong Sheet)</label>`}
<div class="nx-row" style="gap:8px;flex-wrap:wrap"><button id="kiem">Kiểm</button>${s.batLuc ? ` <button id="tat" class="secondary">${s.bat ? 'Tạm dừng đồng bộ' : 'Bật lại đồng bộ'}</button> <button class="secondary" data-sang="/gs/trang">Xem kết quả đồng bộ</button>` : ''}</div>
<span id="tb" class="nx-muted" role="status"></span>
<div id="kq" hidden></div>
<p class="nx-muted nx-hint-no-bridge" style="margin-top:16px">Bấm × ở góc trên để đóng.</p>`, `
var tb = document.getElementById('tb'), kq = document.getElementById('kq')
function e(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) }
function giaTri() { var c = document.getElementById('chiMoi'); return { link: document.getElementById('link').value, tab: document.getElementById('tab').value,
  nguon: document.getElementById('nguon').value, chiMoi: c ? c.checked : false } }
document.getElementById('chep').onclick = function () { navigator.clipboard && navigator.clipboard.writeText(document.getElementById('email').textContent); nxToast('Đã chép email') }
document.getElementById('kiem').onclick = async function () {
  var b = this; b.setAttribute('aria-busy', 'true'); b.disabled = true; tb.textContent = 'Đang đọc Sheet…'; tb.className = 'nx-muted'; kq.hidden = true
  try {
    var r = (await nxApi('/gs/settings/kiem', giaTri())).result
    tb.textContent = ''
    kq.innerHTML = '<nx-banner tone="success">Đọc được Sheet · ' + r.tongDong + ' dòng · ' + r.soDon + ' Mã đơn</nx-banner>' +
      '<table><tr><th>Sẽ tạo (sau khi bật)</th><td>' + r.seTao + ' đơn</td></tr><tr><th>Bỏ qua (đơn cũ / đã xử lý)</th><td>' + r.boQua + '</td></tr>' +
      '<tr><th>Đơn có lỗi</th><td' + (r.loi.length ? ' class="err"' : '') + '>' + r.loi.length + '</td></tr></table>' +
      r.loi.slice(0, 10).map(function (x) { return '<div class="err">' + e(x) + '</div>' }).join('') +
      '<button id="bat">Bật đồng bộ</button>'
    kq.hidden = false
    document.getElementById('bat').onclick = async function () {
      var b2 = this; b2.setAttribute('aria-busy', 'true'); b2.disabled = true
      try { var r2 = (await nxApi('/gs/settings', giaTri())).result
        kq.innerHTML = '<nx-banner tone="success">Đã bật đồng bộ' + (r2.boQua ? ' · bỏ qua ' + r2.boQua + ' Mã đơn cũ' : '') + '. Đơn mới vào NextX trong khoảng 2 phút.</nx-banner>' +
          '<button class="secondary" data-sang="/gs/trang">Xem kết quả đồng bộ</button>'
        nxToast('Đã bật đồng bộ') }
      catch (er) { tb.textContent = er.message; tb.className = 'err'; b2.disabled = false; b2.removeAttribute('aria-busy') }
    }
  } catch (er) { tb.textContent = er.message; tb.className = 'err' }
  finally { b.removeAttribute('aria-busy'); b.disabled = false }
}
/* Chuyển trang ngay trong khung (giữ tham số nx_* để bridge xin lại vé): một lối duy nhất trên crm.contact.more. */
window.nxSang = function (p) { location.href = p + location.search }
document.addEventListener('click', function (ev) { var b = ev.target.closest && ev.target.closest('[data-sang]'); if (b) nxSang(b.getAttribute('data-sang')) })
var tat = document.getElementById('tat')
if (tat) tat.onclick = async function () { try { await nxApi('/gs/bat-tat', { bat: ${!s.bat} }); location.reload() } catch (er) { tb.textContent = er.message; tb.className = 'err' } }`)
}

/** Đọc link + tab từ thân yêu cầu, kiểm đọc được Sheet. */
async function docTuThan(d: AppDeps, body: Record<string, unknown>) {
  const sheetId = maSheet(typeof body.link === 'string' ? body.link : '')
  if (!sheetId) throw new ActionError('Dán link Google Sheet (dạng https://docs.google.com/spreadsheets/d/…)')
  const tab = (typeof body.tab === 'string' ? body.tab.trim() : '').slice(0, 100) || 'Đơn'
  const g = google(d)
  let values: string[][]
  try {
    const tabs = await g.tabs(sheetId)
    if (!tabs.includes(tab)) throw new ActionError(`Không có tab "${tab}". Sheet có: ${tabs.slice(0, 10).join(', ')}`)
    values = await g.values(sheetId, tab)
  } catch (e) {
    if (e instanceof LoiGoogle) throw new ActionError(e.message)
    throw e
  }
  const bang = docBang(values)
  if (bang.thieuCot.length) throw new ActionError(`Sheet thiếu cột: ${bang.thieuCot.join(', ')} (hàng 1 phải là tiêu đề: ${MAU_TIEU_DE.join(', ')})`)
  return { sheetId, tab, bang }
}

/* ---------- App ---------- */

export const donSheet: AppDef = {
  name: 'don-sheet',
  prefix: '/gs',
  tables: ['don_sheet_dong', 'don_sheet_tinh_trang'],

  routes(r, d) {
    r.post('/gs/cards/order', cardRoute(d, async ({ ticket, recordId }) => {
      if (!recordId) return emptyCard('Mở thẻ từ một đơn bán')
      const row = await first<Dong>(d.db, `SELECT * FROM don_sheet_dong WHERE workspace_id = ? AND order_id = ?`, [ticket.ws, recordId])
      if (!row) return card([{ type: 'text', text: 'Đơn này không tạo từ Google Sheet.', muted: true }], { ttl: 300 })
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      const blocks: Block[] = [
        { type: 'keyValue', items: [
          { label: 'Mã đơn Sheet', value: row.ma_don },
          { label: 'Dòng', value: row.dong },
          { label: 'Tạo lúc', value: ngayGio(row.cap_nhat) },
        ] },
      ]
      if (row.sua_sau) blocks.push({ type: 'badge', text: 'Dòng trong Sheet đã sửa sau khi tạo đơn', tone: 'warning' })
      if (s.sheetId) blocks.push({ type: 'button', label: 'Mở Sheet', style: 'secondary', action: { kind: 'link', url: linkSheet(s.sheetId) } })
      return card(blocks, { ttl: 120 })
    }))

    r.get('/gs/trang', pageRoute(d, async ({ ticket }) => trangDongBo(d, ticket.ws)))
    r.get('/gs/settings', pageRoute(d, async ({ ticket }) => trangCaiDat(d, ticket.ws)))

    r.post('/gs/settings/kiem', pageApiRoute(d, async ({ ticket, body }) => {
      const { bang } = await docTuThan(d, body)
      const cu = await bangCu(d, ticket.ws)
      const chiMoi = body.chiMoi === true
      const loi = bang.don.flatMap((x) => x.loi)
      for (const n of bang.dongKhongMa.slice(0, 5)) loi.push(`Dòng ${n}: thiếu Mã đơn`)
      const moi = bang.don.filter((x) => !x.loi.length && !cu.has(x.maDon))
      const seTao = chiMoi ? [] : moi
      const skus = Array.from(new Set(seTao.flatMap((x) => x.items.map((i) => i.sku))))
      const thieu = await maHangThieu(d, ticket.ws, skus)
      for (const sku of thieu) {
        const dons = seTao.filter((x) => x.items.some((i) => i.sku === sku)).map((x) => x.maDon)
        loi.push(`Mã hàng "${sku}" không có trong NextX (đơn ${dons.slice(0, 3).join(', ')})`)
      }
      const hong = new Set(seTao.filter((x) => x.items.some((i) => thieu.includes(i.sku))).map((x) => x.maDon))
      return {
        tongDong: bang.tongDong, soDon: bang.don.length,
        seTao: seTao.length - hong.size,
        boQua: bang.don.filter((x) => cu.has(x.maDon)).length + (chiMoi ? moi.length : 0),
        loi: loi.map(cheSo).slice(0, 20),
      }
    }))

    r.post('/gs/settings', pageApiRoute(d, async ({ ticket, body }) => {
      const { sheetId, tab, bang } = await docTuThan(d, body)
      const cu = await settingsOf(d, ticket.ws, chuanHoa)
      const nguon = typeof body.nguon === 'string' ? body.nguon.trim().slice(0, 60) : ''
      const now = new Date()
      const lanDau = !cu.batLuc || cu.sheetId !== sheetId
      const boQua = lanDau && body.chiMoi === true ? await boQuaDonCu(d, ticket.ws, bang.don, now) : 0
      await saveSettings(d, ticket.ws, { sheetId, tab, nguon, bat: true, batLuc: cu.batLuc ?? now.toISOString() } satisfies SheetSettings)
      d.log('info', 'bật đồng bộ Sheet', { app: d.app, ws: ticket.ws, boQua })
      return { boQua }
    }))

    r.post('/gs/bat-tat', pageApiRoute(d, async ({ ticket, body }) => {
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      if (!s.sheetId) throw new ActionError('Chưa nối Google Sheet')
      await saveSettings(d, ticket.ws, { ...s, bat: body.bat === true })
      return { bat: body.bat === true }
    }))

    r.post('/gs/dong-bo', pageApiRoute(d, async ({ ticket }) => {
      const s = await settingsOf(d, ticket.ws, chuanHoa)
      if (!s.sheetId) throw new ActionError('Chưa nối Google Sheet')
      return dongBo(d, ticket.ws)
    }))
  },

  jobs: [
    {
      everyMs: 60_000,
      async run(d, now) {
        const rows = await d.db.all<{ workspace_id: string; settings: string }>(
          `SELECT workspace_id, settings FROM installs WHERE app = ? AND removed_at IS NULL`, [d.app])
        for (const r of rows) {
          const s = chuanHoa(JSON.parse(r.settings || '{}'))
          if (!s.bat || !s.sheetId) continue
          await dongBo(d, r.workspace_id, now).catch((e) =>
            d.log('error', 'đồng bộ Sheet lỗi', { app: d.app, ws: r.workspace_id, err: (e as Error).message }))
        }
      },
    },
  ],
}
