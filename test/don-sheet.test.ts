import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { donSheet, TOI_DA_MOI_LAN } from '../src/apps/don-sheet/index.js'
import { chuanSdt, chuanTen, docBang, dongChu, maSheet, ngayDon, soLuong, soTien, thanDon } from '../src/apps/don-sheet/phan-tich.js'
import { envFor, kiemScript, signedWebhook, testServer, validateCard, validateManifest, WS_A, WS_B } from './helpers.js'

const SHEET = 'SheetGiaDungTrongTest_khongPhaiThat_0123456'
const LINK = `https://docs.google.com/spreadsheets/d/${SHEET}/edit?gid=0#gid=0`
const TIEU_DE = ['Mã đơn', 'Ngày', 'Tên khách', 'SĐT ', 'Mã hàng', 'Số lượng', 'Đơn giá', 'Địa chỉ giao', 'Ghi chú']
const SA = { type: 'service_account', client_email: 'don-sheet@thu.iam.gserviceaccount.com',
  private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }

interface Gia {
  rows: string[][]
  googleStatus?: number
  /** Mã hàng có trong NextX. */
  hang: Set<string>
  /** Mã HTTP NextX trả khi tạo đơn (mặc định theo luật hàng). */
  taoStatus?: number
  don: Map<string, { id: string; code: string; body: any; ws: string }>
  taoGoi: number
}

async function moMay(rows: string[][] = [TIEU_DE]) {
  const g: Gia = { rows, hang: new Set(['SP01', 'SP02']), don: new Map(), taoGoi: 0 }
  const s = await testServer({
    apps: [donSheet],
    env: { ...envFor('don-sheet'), GSHEET_SA_JSON: JSON.stringify(SA) },
    extra: async (url, init) => {
      const method = init?.method ?? 'GET'
      if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'g-tok', expires_in: 3600 })
      if (url.startsWith('https://sheets.googleapis.com/')) {
        if (g.googleStatus) return Response.json({ error: { message: 'no' } }, { status: g.googleStatus })
        if (url.includes('fields=sheets.properties.title')) return Response.json({ sheets: [{ properties: { title: 'Đơn' } }, { properties: { title: 'Khác' } }] })
        return Response.json({ values: g.rows })
      }
      const tok = new Headers(init?.headers).get('authorization') ?? ''
      const ws = tok.includes(WS_A) ? WS_A : WS_B
      if (url.endsWith('/api/v1/sales/open/orders') && method === 'POST') {
        g.taoGoi++
        const body = JSON.parse(String(init?.body))
        if (g.taoStatus) return Response.json({ title: 'lỗi', detail: 'Máy chủ bận' }, { status: g.taoStatus })
        const sai = body.items.find((i: { sku: string }) => !g.hang.has(i.sku))
        if (sai) return Response.json({ title: `Không tìm thấy sản phẩm ${sai.sku}`, detail: `Không tìm thấy sản phẩm ${sai.sku}` }, { status: 404 })
        const k = `${ws}|${body.externalOrderId}`
        const cu = g.don.get(k)
        if (cu) return Response.json({ orderId: cu.id, orderCode: cu.code, idempotentReplay: true })
        const n = g.don.size + 1
        g.don.set(k, { id: `ord-${n}`, code: `SO0000${n}`, body, ws })
        return Response.json({ orderId: `ord-${n}`, orderCode: `SO0000${n}`, idempotentReplay: false }, { status: 201 })
      }
      if (url.includes('/api/v1/sales/open/products?search=')) {
        const q = decodeURIComponent(url.split('search=')[1]!.split('&')[0]!)
        return Response.json({ items: g.hang.has(q) ? [{ code: q }] : [] })
      }
      if (url.endsWith('/api/v1/sales/open/sources')) return Response.json([])
      return undefined
    },
  })
  return { ...s, g }
}
type S = Awaited<ReturnType<typeof moMay>>

const ve = (s: S, ws = WS_A, surface = 'settings.app') => s.kit.sign({ ws, surface })
const post = async (s: S, path: string, body: object, ws = WS_A) =>
  s.app.request(path, { method: 'POST', headers: { authorization: `Bearer ${await ve(s, ws)}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const bat = (s: S, body: object = {}, ws = WS_A) => post(s, '/gs/settings', { link: LINK, tab: 'Đơn', nguon: '', chiMoi: false, ...body }, ws)
const doc = async (s: S) => s.runJobs(new Date())
const dong = (s: S, ws = WS_A) => s.db.all<any>(`SELECT * FROM don_sheet_dong WHERE workspace_id = ? ORDER BY ma_don`, [ws])

const DON_2_DONG = [
  ['DH-002', '09/12/2026', 'Trần Văn Bình', '0912 000 111', 'SP02', '1', '350.000', '8 Hai Bà Trưng', 'Giao chiều'],
  ['DH-002', '', '', '', 'SP01', '3', '', '', ''],
]

describe('App 04 — đọc Sheet (hàm thuần)', () => {
  it('tên cột: bỏ dấu, chữ thường, bỏ khoảng trắng thừa ("SĐT " đo D6)', () => {
    expect(chuanTen('  SĐT ')).toBe('sdt')
    expect(chuanTen('Mã  Đơn')).toBe('ma don')
  })

  it('số kiểu Việt, số lượng, ngày', () => {
    expect(soTien('120.000')).toBe(120000)
    expect(soTien('1,250,000 ₫')).toBe(1250000)
    expect(soTien('')).toBeNull()
    expect(soTien('hai')).toBeNaN()
    expect(soLuong('1,5')).toBe(1.5)
    expect(soLuong('hai')).toBeNaN()
    expect(ngayDon('9/12/2026')).toBe('2026-12-09')
    expect(ngayDon('2026-12-09')).toBe('2026-12-09')
    expect(ngayDon('31/02/2026')).toBe('sai')
  })

  it('nhiều dòng cùng Mã đơn = một đơn nhiều mặt hàng; khách lấy ở dòng đầu', () => {
    const k = docBang([TIEU_DE, ...DON_2_DONG, ['', '', '', '', '', '', '', '', ''], ['', '', 'Lan', '0901', 'SP01', '1', '', '', '']])
    expect(k.thieuCot).toEqual([])
    expect(k.don).toHaveLength(1)
    const d = k.don[0]!
    expect(d).toMatchObject({ maDon: 'DH-002', dongs: [2, 3], tenKhach: 'Trần Văn Bình', sdt: '0912000111', ngay: '2026-12-09', loi: [] })
    expect(d.items).toEqual([{ sku: 'SP02', quantity: 1, unitPrice: 350000 }, { sku: 'SP01', quantity: 3 }])
    expect(k.dongKhongMa).toEqual([5])
    expect(dongChu(d.dongs)).toBe('2–3')
  })

  it('SĐT bị Google Sheet bỏ số 0 đầu ⇒ thêm lại (đo 09/12)', () => {
    expect(chuanSdt('900000411')).toBe('0900000411')
    expect(chuanSdt('0912 000 111')).toBe('0912000111')
    expect(chuanSdt('+84 912 000 111')).toBe('+84912000111')
    expect(chuanSdt('123456789')).toBe('123456789')
  })

  it('báo lỗi theo dòng, tiếng Việt', () => {
    const k = docBang([TIEU_DE, ['DH-003', '09/12/2026', 'Phạm Hoa', '', 'ABC', 'hai', '', '', '']])
    expect(k.don[0]!.loi).toEqual(['Dòng 2: thiếu SĐT', 'Dòng 2: Số lượng "hai" phải là số dương'])
  })

  it('thiếu cột bắt buộc', () => {
    expect(docBang([['Mã đơn', 'Tên khách']]).thieuCot).toEqual(['SĐT', 'Mã hàng', 'Số lượng'])
  })

  it('thân đơn: externalOrderId gs:, không gửi paidAmount (đo D1 403), không gửi nguồn rỗng (đo D1 422)', () => {
    const b = thanDon(docBang([TIEU_DE, ...DON_2_DONG]).don[0]!, '')
    expect(b.externalOrderId).toBe('gs:DH-002')
    expect(b).not.toHaveProperty('paidAmount')
    expect(b).not.toHaveProperty('source')
    expect(b.orderDate).toBe('2026-12-09T00:00:00+07:00')
    expect(b.notes).toBe('Giao chiều · Tạo từ Google Sheet, dòng 2–3')
  })

  it('mã Sheet từ link', () => {
    expect(maSheet(LINK)).toBe(SHEET)
    expect(maSheet('https://evil.com/x')).toBeNull()
  })

  it('bản khai hợp lệ', () => {
    const m = JSON.parse(readFileSync('apps/don-sheet/nextx.app.json', 'utf8'))
    expect(validateManifest(m), JSON.stringify(validateManifest.errors)).toBe(true)
    expect(m.auth.scopes).toEqual(['sales.orders.create', 'sales.orders.view', 'sales.products.view'])
  })
})

describe('App 04 — đồng bộ', () => {
  it('dòng mới: lần đọc 1 chờ, lần 2 (đứng yên) tạo đúng 1 đơn; đọc thêm không tạo lại', async () => {
    const s = await moMay([TIEU_DE])
    expect((await bat(s)).status).toBe(200)
    s.g.rows = [TIEU_DE, ...DON_2_DONG]
    await doc(s)
    expect(s.g.taoGoi).toBe(0)
    expect((await dong(s))[0]).toMatchObject({ ma_don: 'DH-002', trang_thai: 'cho', dong: '2–3' })
    await doc(s)
    expect(s.g.taoGoi).toBe(1)
    const r = (await dong(s))[0]
    expect(r).toMatchObject({ trang_thai: 'da_tao', order_id: 'ord-1', order_code: 'SO00001' })
    expect(JSON.stringify(r)).not.toContain('Trần Văn Bình') // không lưu tên/SĐT/địa chỉ khách
    expect(JSON.stringify(r)).not.toContain('0912000111')
    const body = [...s.g.don.values()][0]!.body
    expect(body.items).toEqual([{ sku: 'SP02', quantity: 1, unitPrice: 350000 }, { sku: 'SP01', quantity: 3 }])
    await doc(s)
    await doc(s)
    expect(s.g.taoGoi).toBe(1)
  })

  it('đang gõ dở (nội dung đổi giữa hai lần đọc) ⇒ chưa tạo', async () => {
    const s = await moMay()
    await bat(s)
    s.g.rows = [TIEU_DE, DON_2_DONG[0]!]
    await doc(s)
    s.g.rows = [TIEU_DE, ...DON_2_DONG]
    await doc(s)
    expect(s.g.taoGoi).toBe(0)
    await doc(s)
    expect(s.g.taoGoi).toBe(1)
    expect([...s.g.don.values()][0]!.body.items).toHaveLength(2)
  })

  it('dòng sai ⇒ lỗi theo dòng, không gọi NextX; sửa xong ⇒ tạo', async () => {
    const s = await moMay()
    await bat(s)
    s.g.rows = [TIEU_DE, ['DH-003', '', 'Phạm Hoa', '', 'SP01', '1', '', '', '']]
    await doc(s)
    await doc(s)
    expect(s.g.taoGoi).toBe(0)
    expect((await dong(s))[0]).toMatchObject({ trang_thai: 'loi', ly_do: 'Dòng 2: thiếu SĐT' })
    s.g.rows = [TIEU_DE, ['DH-003', '', 'Phạm Hoa', '0987654321', 'SP01', '1', '', '', '']]
    await doc(s)
    await doc(s)
    expect(s.g.taoGoi).toBe(1)
  })

  it('NextX từ chối (mã hàng sai) ⇒ lỗi kèm câu NextX, không thử lại tới khi sửa dòng', async () => {
    const s = await moMay()
    await bat(s)
    s.g.rows = [TIEU_DE, ['DH-004', '', 'Lan', '0901234567', 'ABC', '1', '', '', '']]
    await doc(s)
    await doc(s)
    await doc(s)
    expect(s.g.taoGoi).toBe(1)
    expect((await dong(s))[0]).toMatchObject({ trang_thai: 'loi', ly_do: 'Không tìm thấy sản phẩm ABC' })
  })

  it('NextX lỗi tạm (503) ⇒ vẫn chờ, lần sau thử lại; NextX chống trùng nên không ra 2 đơn', async () => {
    const s = await moMay()
    await bat(s)
    s.g.rows = [TIEU_DE, ...DON_2_DONG]
    s.g.taoStatus = 503
    await doc(s)
    await doc(s)
    expect((await dong(s))[0]!.trang_thai).toBe('cho')
    s.g.taoStatus = undefined
    await doc(s)
    expect((await dong(s))[0]!.trang_thai).toBe('da_tao')
    expect(s.g.don.size).toBe(1)
  })

  it('"Chỉ lấy đơn thêm từ bây giờ" ⇒ Mã đơn đang có bị bỏ qua mãi; đơn thêm sau vẫn tạo', async () => {
    const s = await moMay([TIEU_DE, ...DON_2_DONG])
    const r = await (await bat(s, { chiMoi: true })).json()
    expect(r.result).toEqual({ boQua: 1 })
    s.g.rows = [TIEU_DE, ...DON_2_DONG, ['DH-005', '', 'Lan', '0901234567', 'SP01', '2', '', '', '']]
    await doc(s)
    await doc(s)
    expect(s.g.taoGoi).toBe(1)
    expect([...s.g.don.values()][0]!.body.externalOrderId).toBe('gs:DH-005')
  })

  it(`mỗi lần đọc tạo tối đa ${TOI_DA_MOI_LAN} đơn, phần còn lại lần sau`, async () => {
    const rows = Array.from({ length: TOI_DA_MOI_LAN + 3 }, (_, i) => [`DH-${100 + i}`, '', 'Lan', '0901234567', 'SP01', '1', '', '', ''])
    const s = await moMay()
    await bat(s)
    s.g.rows = [TIEU_DE, ...rows]
    await doc(s)
    await doc(s)
    expect(s.g.taoGoi).toBe(TOI_DA_MOI_LAN)
    await doc(s)
    expect(s.g.taoGoi).toBe(TOI_DA_MOI_LAN + 3)
  })

  it('tạm dừng ⇒ việc định kỳ không đọc Sheet', async () => {
    const s = await moMay()
    await bat(s)
    expect((await post(s, '/gs/bat-tat', { bat: false })).status).toBe(200)
    s.g.rows = [TIEU_DE, ...DON_2_DONG]
    await doc(s)
    await doc(s)
    expect(await dong(s)).toEqual([])
  })

  it('Sheet bị bỏ chia sẻ ⇒ ghi lỗi đọc, trang hiện câu tiếng Việt kèm email app', async () => {
    const s = await moMay()
    await bat(s)
    s.g.googleStatus = 403
    await doc(s)
    const tt = await s.db.all<any>(`SELECT loi_doc FROM don_sheet_tinh_trang WHERE workspace_id = ?`, [WS_A])
    expect(tt[0].loi_doc).toContain(SA.client_email)
    const r = await s.app.request('/gs/trang', { headers: { 'x-nextx-session': await ve(s, WS_A, 'nav.sales') } })
    expect(await r.text()).toContain('chia sẻ Sheet')
  })
})

describe('App 04 — trang trong khung', () => {
  it('trang cài đặt và trang kết quả (trước/sau khi bật): JS không lỗi cú pháp, có lối qua lại', async () => {
    const s = await moMay([TIEU_DE, ...DON_2_DONG])
    const mo = async (path: string) => (await s.app.request(path, { headers: { 'x-nextx-session': await ve(s) } })).text()
    const truoc = await mo('/gs/settings')
    kiemScript(truoc)
    kiemScript(await mo('/gs/trang'))
    await bat(s)
    const sau = await mo('/gs/settings')
    kiemScript(sau)
    expect(sau).toContain('data-sang="/gs/trang"')
    s.g.rows = [TIEU_DE, ...DON_2_DONG, ['DH-003', '', 'Hoa', '', 'SP01', '1', '', '', '']]
    await doc(s)
    await doc(s)
    const trang = await mo('/gs/trang')
    kiemScript(trang)
    expect(trang).toContain('Đồng bộ ngay')
    expect(trang).toContain('SO00001')
    // Chụp thử bố cục điện thoại: GHI_TRANG=<thư mục> npx vitest run test/don-sheet.test.ts
    if (process.env.GHI_TRANG) for (const [ten, html] of [['cai-dat', sau], ['ket-qua', trang]] as const)
      (await import('node:fs')).writeFileSync(`${process.env.GHI_TRANG}/${ten}.html`, html)
  })
})

describe('App 04 — cài đặt, thẻ, tách công ty', () => {
  it('kiểm: đếm đơn sẽ tạo, báo dòng lỗi và mã hàng không có', async () => {
    const s = await moMay([TIEU_DE, ...DON_2_DONG,
      ['DH-006', '', 'Lan', '0901234567', 'KHONG-CO', '1', '', '', ''],
      ['DH-007', '', 'Hoa', '', 'SP01', '1', '', '', '']])
    const r = await (await post(s, '/gs/settings/kiem', { link: LINK, tab: 'Đơn', chiMoi: false })).json()
    expect(r.result).toMatchObject({ tongDong: 4, soDon: 3, seTao: 1, boQua: 0 })
    expect(r.result.loi).toEqual(['Dòng 5: thiếu SĐT', 'Mã hàng "KHONG-CO" không có trong NextX (đơn DH-006)'])
  })

  it('kiểm: sai tab / link / thiếu cột ⇒ 422 câu dễ hiểu', async () => {
    const s = await moMay([['Mã đơn']])
    expect((await (await post(s, '/gs/settings/kiem', { link: LINK, tab: 'Sheet1' })).json()).error.message).toBe('Không có tab "Sheet1". Sheet có: Đơn, Khác')
    expect((await post(s, '/gs/settings/kiem', { link: 'abc' })).status).toBe(422)
    expect((await (await post(s, '/gs/settings/kiem', { link: LINK, tab: 'Đơn' })).json()).error.message).toContain('Sheet thiếu cột: Tên khách, SĐT, Mã hàng, Số lượng')
  })

  it('thẻ trên đơn: đơn từ Sheet hiện Mã đơn + dòng; đơn khác 1 dòng; đúng schema; công ty khác không thấy', async () => {
    const s = await moMay()
    await bat(s)
    s.g.rows = [TIEU_DE, ...DON_2_DONG]
    await doc(s)
    await doc(s)
    const the = async (id: string, ws = WS_A) => (await s.app.request('/gs/cards/order', { method: 'POST',
      headers: { authorization: `Bearer ${await s.kit.sign({ ws, surface: 'sales.order.sidebar' })}`, 'content-type': 'application/json' },
      body: JSON.stringify({ record: { id } }) })).json()
    const a = await the('ord-1')
    expect(validateCard(a), JSON.stringify(validateCard.errors)).toBe(true)
    expect(JSON.stringify(a)).toContain('DH-002')
    expect(JSON.stringify(a)).toContain(`spreadsheets/d/${SHEET}`)
    expect(JSON.stringify(await the('ord-khac'))).toContain('không tạo từ Google Sheet')
    expect(JSON.stringify(await the('ord-1', WS_B))).toContain('không tạo từ Google Sheet')
    expect((await s.app.request('/gs/cards/order', { method: 'POST', body: '{}' })).status).toBe(401)
  })

  it('xoá dữ liệu công ty ⇒ xoá bảng của app (chỉ công ty đó)', async () => {
    const s = await moMay([TIEU_DE, ...DON_2_DONG])
    await bat(s, { chiMoi: true })
    await bat(s, { chiMoi: true }, WS_B)
    const w = signedWebhook({ id: 'evt_xoa', type: 'app.data_erasure_requested', api_version: 'v1', created_at: new Date().toISOString(), workspace_id: WS_A, data: { object: {} } })
    expect((await s.app.request('/gs/webhooks', { method: 'POST', headers: w.headers, body: w.raw })).status).toBe(200)
    expect(await dong(s, WS_A)).toEqual([])
    expect(await dong(s, WS_B)).toHaveLength(1)
  })

  it('Đồng bộ ngay khi chưa nối Sheet ⇒ 422 câu dễ hiểu', async () => {
    const s = await moMay()
    expect((await (await post(s, '/gs/dong-bo', {})).json()).error.message).toBe('Chưa nối Google Sheet')
  })
})
