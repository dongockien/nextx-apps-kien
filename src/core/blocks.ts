/**
 * Khối thẻ theo schema công khai developers.nextx.vn/schema/blocks/v1.json. NextX tự vẽ trên web và điện thoại.
 * Giới hạn: 3 giây (gồm kiểm vé), 32 KB, 40 khối, ttl ≤ 300 giây; 5 lỗi liên tiếp ⇒ NextX ngừng gọi 60 giây.
 * Trạng thái "đang tải" do NextX vẽ; app lo 3 trạng thái còn lại: có dữ liệu · rỗng (kèm việc nên làm) · lỗi.
 */
export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'
export type Format = 'text' | 'number' | 'money' | 'percent' | 'date' | 'datetime'
export type Value = string | number | boolean | null

export type Action =
  | { kind: 'action'; key: string; confirm?: string }
  | { kind: 'modal'; url: string; size?: 'sm' | 'md' | 'lg'; confirm?: string }
  | { kind: 'link'; url: string }
  | { kind: 'openRecord'; record: { type: string; id: string } }
  | { kind: 'refresh' }

export interface Stat { label: string; value: Value; unit?: string; format?: Format; delta?: number }
export interface Button { label: string; style?: 'primary' | 'secondary' | 'danger'; action: Action }
export interface FormField {
  key: string; type: 'input' | 'number' | 'select' | 'date' | 'toggle' | 'textarea'; label: string
  value?: Value; options?: { value: string; label: string }[]; required?: boolean
}

export type Block =
  | { type: 'text'; text: string; muted?: boolean }
  | { type: 'heading'; text: string }
  | ({ type: 'stat' } & Stat)
  | { type: 'statGroup'; items: Stat[] }
  | { type: 'keyValue'; items: { label: string; value: Value; format?: Format }[] }
  | { type: 'badge'; text: string; tone?: Tone }
  | { type: 'table'; columns: { key: string; label: string; format?: Format }[]; rows: Record<string, Value>[] }
  | { type: 'progress'; label?: string; value: number; max?: number; tone?: Tone }
  | { type: 'sparkline'; label?: string; points: number[] }
  | { type: 'image'; url: string; alt?: string; height?: number }
  | ({ type: 'button' } & Button)
  | { type: 'buttonRow'; items: Button[] }
  | { type: 'form'; fields: FormField[]; submit: Button }
  | { type: 'divider' }
  | { type: 'empty'; text: string }
  | { type: 'error'; text: string }

export interface Card { version: 1; ttl?: number; title?: string; blocks: Block[] }

export const MAX_BLOCKS = 40
export const MAX_BYTES = 32 * 1024
export const MAX_TTL = 300

/** Dựng phản hồi thẻ; kẹp ttl, cắt quá 40 khối, quá 32 KB ⇒ trả thẻ lỗi thay vì để NextX từ chối. */
export function card(blocks: Block[], opts: { ttl?: number; title?: string } = {}): Card {
  const ttl = Math.max(0, Math.min(MAX_TTL, Math.round(opts.ttl ?? 60)))
  const list = blocks.length ? blocks.slice(0, MAX_BLOCKS) : [{ type: 'empty', text: 'Chưa có dữ liệu' } as Block]
  const c: Card = { version: 1, ttl, ...(opts.title ? { title: opts.title.slice(0, 80) } : {}), blocks: list }
  if (byteLength(JSON.stringify(c)) > MAX_BYTES) return errorCard('Dữ liệu quá lớn để hiện trên thẻ — mở trang ứng dụng để xem đủ')
  return c
}

/** Rỗng: nói rõ chưa có gì và việc nên làm (kèm nút nếu có). */
export const emptyCard = (text: string, next?: Button, ttl = 60): Card =>
  card([{ type: 'empty', text }, ...(next ? [{ type: 'button', ...next } as Block] : [])], { ttl })

/** Lỗi: câu cho người dùng + nút thử lại; ttl ngắn để NextX hỏi lại sớm. */
export const errorCard = (text = 'Không lấy được dữ liệu — thử lại sau', ttl = 30): Card => ({
  version: 1,
  ttl,
  blocks: [{ type: 'error', text }, { type: 'button', label: 'Thử lại', style: 'secondary', action: { kind: 'refresh' } }],
})

const byteLength = (s: string) => new TextEncoder().encode(s).length
