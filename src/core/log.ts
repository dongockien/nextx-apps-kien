/**
 * Nhật ký một dòng JSON: app, công ty, mã truy vết, sự việc. Che SĐT, email, token, khoá webhook trước khi in.
 * Không bao giờ log vé, token, secret, thân webhook nguyên văn.
 */
export type Level = 'info' | 'warn' | 'error'

const RULES: [RegExp, string][] = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer ***'],
  [/whsec_[A-Za-z0-9+/=]+/g, 'whsec_***'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '***jwt***'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '***@***'],
  [/(\+?84|0)(\d{2})\d{4,6}(\d{2})\b/g, '$1$2****$3'],
]

export function redact(s: string): string {
  return RULES.reduce((acc, [re, to]) => acc.replace(re, to), s)
}

export interface Logger {
  (level: Level, msg: string, fields?: Record<string, unknown>): void
}

export function logger(base: Record<string, unknown> = {}, sink: (line: string) => void = (l) => console.log(l)): Logger {
  return (level, msg, fields = {}) => {
    const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...base, ...fields })
    sink(redact(line))
  }
}

export const traceId = () => crypto.randomUUID().slice(0, 8)
