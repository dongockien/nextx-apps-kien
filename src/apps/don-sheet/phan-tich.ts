/**
 * Đọc bảng Google Sheet của shop thành các đơn (hàm thuần, không gọi mạng — test trực tiếp).
 * Hàng 1 là tiêu đề; tên cột so sau khi bỏ dấu, chữ thường, gộp khoảng trắng (người dùng hay gõ thừa "SĐT " — đo D6).
 * Nhiều dòng cùng Mã đơn = một đơn nhiều mặt hàng; thông tin cấp đơn lấy ở dòng đầu của nhóm.
 */

export type Cot = 'maDon' | 'ngay' | 'tenKhach' | 'sdt' | 'maHang' | 'soLuong' | 'donGia' | 'diaChi' | 'ghiChu'

const TEN_COT: Record<string, Cot> = {
  'ma don': 'maDon',
  ngay: 'ngay',
  'ngay dat': 'ngay',
  'ten khach': 'tenKhach',
  'khach hang': 'tenKhach',
  sdt: 'sdt',
  'so dien thoai': 'sdt',
  'dien thoai': 'sdt',
  'ma hang': 'maHang',
  sku: 'maHang',
  'so luong': 'soLuong',
  'don gia': 'donGia',
  'dia chi giao': 'diaChi',
  'dia chi': 'diaChi',
  'ghi chu': 'ghiChu',
}

export const COT_BAT_BUOC: { cot: Cot; ten: string }[] = [
  { cot: 'maDon', ten: 'Mã đơn' },
  { cot: 'tenKhach', ten: 'Tên khách' },
  { cot: 'sdt', ten: 'SĐT' },
  { cot: 'maHang', ten: 'Mã hàng' },
  { cot: 'soLuong', ten: 'Số lượng' },
]

export const MAU_TIEU_DE = ['Mã đơn', 'Ngày', 'Tên khách', 'SĐT', 'Mã hàng', 'Số lượng', 'Đơn giá', 'Địa chỉ giao', 'Ghi chú']

/** "  SĐT " ⇒ "sdt"; "Mã  Đơn" ⇒ "ma don". */
export const chuanTen = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim()

export interface MatHang {
  sku: string
  quantity: number
  unitPrice?: number
}

export interface Don {
  maDon: string
  /** Số dòng trong Sheet (đánh như Google Sheet: tiêu đề là dòng 1). */
  dongs: number[]
  tenKhach: string
  sdt: string
  ngay: string | null // yyyy-mm-dd
  diaChi: string
  ghiChu: string
  items: MatHang[]
  loi: string[]
  /** Chuỗi nội dung đã chuẩn hoá, để băm làm dấu vân tay. */
  noiDung: string
}

export interface KetQuaDoc {
  thieuCot: string[]
  don: Don[]
  /** Dòng có dữ liệu nhưng trống Mã đơn. */
  dongKhongMa: number[]
  tongDong: number
}

export const MAX_DONG = 5_000
const MA_DON = /^[\p{L}\p{N}][\p{L}\p{N}._\-/#]{0,59}$/u

/** "120.000" / "120,000" / "120 000 ₫" ⇒ 120000; rỗng ⇒ null; không phải số ⇒ NaN. */
export function soTien(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  const t = s.replace(/[\s₫đ]|vnd/gi, '').replace(/[.,](?=\d{3}(\D|$))/g, '')
  return /^\d+$/.test(t) ? Number(t) : NaN
}

/** "2" / "1,5" ⇒ số; rỗng ⇒ null; sai ⇒ NaN. */
export function soLuong(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  const t = s.replace(',', '.')
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN
}

/** "09/12/2026", "9/12/2026", "2026-12-09" ⇒ "2026-12-09"; rỗng ⇒ null; sai ⇒ "sai". */
export function ngayDon(raw: string): string | null | 'sai' {
  const s = raw.trim()
  if (!s) return null
  let y: number, m: number, d: number
  let k = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s)
  if (k) [d, m, y] = [Number(k[1]), Number(k[2]), Number(k[3])]
  else if ((k = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [y, m, d] = [Number(k[1]), Number(k[2]), Number(k[3])]
  else return 'sai'
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return 'sai'
  return dt.toISOString().slice(0, 10)
}

/**
 * Giữ số và dấu + đầu; "0901 234 567" ⇒ "0901234567".
 * Google Sheet coi SĐT là số nên bỏ số 0 đầu ("0900000411" ⇒ 900000411 — đo 09/12): 9 chữ số bắt đầu bằng 3/5/7/8/9
 * (đầu số di động Việt Nam) ⇒ thêm lại số 0.
 */
export function chuanSdt(raw: string): string {
  const s = raw.trim().replace(/(?!^\+)[^\d]/g, '')
  return /^[35789]\d{8}$/.test(s) ? `0${s}` : s
}

/** Đọc mảng giá trị Google Sheet (values.get, FORMATTED_VALUE) thành danh sách đơn. */
export function docBang(values: string[][]): KetQuaDoc {
  const tieuDe = (values[0] ?? []).map((x) => TEN_COT[chuanTen(String(x ?? ''))] ?? null)
  const viTri = new Map<Cot, number>()
  tieuDe.forEach((c, i) => {
    if (c && !viTri.has(c)) viTri.set(c, i)
  })
  const thieuCot = COT_BAT_BUOC.filter((c) => !viTri.has(c.cot)).map((c) => c.ten)
  const kq: KetQuaDoc = { thieuCot, don: [], dongKhongMa: [], tongDong: 0 }
  if (thieuCot.length) return kq

  const nhom = new Map<string, Don>()
  const rows = values.slice(1, MAX_DONG + 1)
  rows.forEach((row, i) => {
    const dong = i + 2
    const o = (c: Cot) => {
      const v = viTri.get(c)
      return v === undefined ? '' : String(row[v] ?? '').trim()
    }
    if (!row.some((x) => String(x ?? '').trim())) return
    kq.tongDong++
    const ma = o('maDon')
    if (!ma) {
      kq.dongKhongMa.push(dong)
      return
    }
    let don = nhom.get(ma)
    if (!don) {
      const loi: string[] = []
      if (!MA_DON.test(ma)) loi.push(`Dòng ${dong}: Mã đơn "${ma.slice(0, 30)}" chỉ được dùng chữ, số và . _ - / # (tối đa 60 ký tự)`)
      const ten = o('tenKhach')
      const sdt = chuanSdt(o('sdt'))
      if (!ten) loi.push(`Dòng ${dong}: thiếu Tên khách`)
      if (!sdt) loi.push(`Dòng ${dong}: thiếu SĐT`)
      else if (!/^\+?\d{9,15}$/.test(sdt)) loi.push(`Dòng ${dong}: SĐT không đúng (cần 9–15 chữ số)`)
      const ng = ngayDon(o('ngay'))
      if (ng === 'sai') loi.push(`Dòng ${dong}: Ngày "${o('ngay').slice(0, 20)}" không đúng (dd/mm/yyyy)`)
      don = {
        maDon: ma, dongs: [], tenKhach: ten.slice(0, 200), sdt, ngay: ng === 'sai' ? null : ng,
        diaChi: o('diaChi').slice(0, 500), ghiChu: o('ghiChu').slice(0, 500), items: [], loi, noiDung: '',
      }
      nhom.set(ma, don)
    }
    don.dongs.push(dong)
    const sku = o('maHang')
    const sl = soLuong(o('soLuong'))
    const gia = soTien(o('donGia'))
    if (!sku) don.loi.push(`Dòng ${dong}: thiếu Mã hàng`)
    if (sl === null) don.loi.push(`Dòng ${dong}: thiếu Số lượng`)
    else if (Number.isNaN(sl) || sl <= 0) don.loi.push(`Dòng ${dong}: Số lượng "${o('soLuong').slice(0, 20)}" phải là số dương`)
    if (gia !== null && Number.isNaN(gia)) don.loi.push(`Dòng ${dong}: Đơn giá "${o('donGia').slice(0, 20)}" không phải số`)
    if (sku && sl && !Number.isNaN(sl) && sl > 0)
      don.items.push({ sku: sku.slice(0, 64), quantity: sl, ...(gia !== null && !Number.isNaN(gia) ? { unitPrice: gia } : {}) })
    don.noiDung += JSON.stringify([dong, ...Array.from(viTri.values()).map((v) => String(row[v] ?? '').trim())]) + '\n'
  })
  if (nhom.size > 0) kq.don = Array.from(nhom.values())
  for (const d of kq.don) if (d.items.length > 100) d.loi.push(`Đơn ${d.maDon}: quá 100 mặt hàng`)
  return kq
}

/** "3–4" / "3, 5" / "7". */
export function dongChu(dongs: number[]): string {
  if (!dongs.length) return ''
  const lienTiep = dongs.every((x, i) => i === 0 || x === dongs[i - 1]! + 1)
  if (dongs.length === 1) return String(dongs[0])
  return lienTiep ? `${dongs[0]}–${dongs[dongs.length - 1]}` : dongs.slice(0, 6).join(', ') + (dongs.length > 6 ? '…' : '')
}

export const MA_NGOAI = (maDon: string) => `gs:${maDon}`

/** Thân `POST /sales/open/orders`. Không gửi `paidAmount` (cần quyền thanh toán — đo D1, góp ý G-31). */
export function thanDon(d: Don, nguon: string): Record<string, unknown> {
  const ghiChu = [d.ghiChu, `Tạo từ Google Sheet, dòng ${dongChu(d.dongs)}`].filter(Boolean).join(' · ')
  return {
    externalOrderId: MA_NGOAI(d.maDon),
    customer: { fullName: d.tenKhach, phone: d.sdt },
    items: d.items,
    notes: ghiChu.slice(0, 1000),
    ...(d.ngay ? { orderDate: `${d.ngay}T00:00:00+07:00` } : {}),
    ...(d.diaChi ? { deliveryName: d.tenKhach, deliveryPhone: d.sdt, deliveryAddressLine: d.diaChi } : {}),
    ...(nguon ? { source: nguon } : {}),
  }
}

/** Mã Google Sheet từ link (hoặc chính mã). */
export function maSheet(raw: string): string | null {
  const s = raw.trim()
  const m = /docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,100})/.exec(s)
  if (m) return m[1]!
  return /^[a-zA-Z0-9_-]{20,100}$/.test(s) ? s : null
}

/** Che dãy số dài (SĐT) trong câu lỗi trước khi lưu/hiện. */
export const cheSo = (s: string) => s.replace(/\d{6,}/g, (x) => x.slice(0, 2) + '…' + x.slice(-2))
