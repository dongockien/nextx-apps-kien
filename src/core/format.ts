/** Định dạng kiểu Việt cho thẻ/trang: tiền VND, phần trăm, ngày theo giờ Việt Nam. Tiền luôn là số nguyên VND. */
const TZ = 'Asia/Ho_Chi_Minh'
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
const num = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

/** 70000000 ⇒ "70.000.000 ₫" */
export const vnd = (n: number) => `${money.format(Math.round(n))} ₫`

/** 0.09 ⇒ "9 %" ; 0.085 ⇒ "8,5 %" */
export const pct = (ratio: number) => `${num.format(Math.round(ratio * 10_000) / 100)} %`

/** Số thường: 1234.5 ⇒ "1.234,5" */
export const so = (n: number) => num.format(n)

/** Ngày dd/MM/yyyy theo giờ Việt Nam. */
export const ngay = (d: Date | string) =>
  new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d))

/** Ngày giờ dd/MM/yyyy HH:mm theo giờ Việt Nam. */
export const ngayGio = (d: Date | string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(new Date(d))
      .map((x) => [x.type, x.value]),
  )
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

/** "YYYY-MM-DD" của ngày hiện tại theo giờ Việt Nam (mốc kỳ, khoá chống trùng theo ngày). */
export const homNayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10)
