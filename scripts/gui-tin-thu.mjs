// Gửi một sự kiện `message.received` ĐÚNG schema công bố (nextx webhooks schema message.received) tới App 03 ở máy,
// ký bằng khoá webhook thật của app. Dùng vì sandbox chỉ có kênh chat mẫu (B-20) và sự kiện thử của portal sai dạng (G-23).
//
//   node --env-file=.env scripts/gui-tin-thu.mjs <crmContactId> ["nội dung tin"]
//
// Công ty (workspace) lấy từ sổ cài đặt của app trong SQLite ở máy (có sau khi cài app vào Kien Dev Sandbox).
// Không in khoá. Chỉ dùng ở máy dev, không gửi ra ngoài.
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import initSqlJs from 'sql.js'
import { signWebhook } from '@nextxai/sdk/webhooks'

const [contact, text = 'Shop ơi cho mình hỏi đơn hàng với'] = process.argv.slice(2)
if (!contact) { console.error('Cách dùng: node --env-file=.env scripts/gui-tin-thu.mjs <crmContactId> ["nội dung"]'); process.exit(2) }
const secret = process.env.BAO_SLACK_WEBHOOK_SECRET
if (!secret) { console.error('Thiếu BAO_SLACK_WEBHOOK_SECRET trong .env'); process.exit(2) }

const SQL = await initSqlJs()
const db = new SQL.Database(readFileSync(process.env.SQLITE_FILE || 'dev.sqlite'))
const ws = db.exec(`SELECT workspace_id FROM installs WHERE app = 'bao-slack' AND removed_at IS NULL ORDER BY installed_at DESC LIMIT 1`)[0]?.values[0]?.[0]
if (!ws) { console.error('Chưa thấy công ty nào cài app (chưa nhận app.installed) — cài app trước'); process.exit(2) }

const id = `evt_local_${randomUUID()}`
const body = JSON.stringify({
  id, type: 'message.received', api_version: 'v1', created_at: new Date().toISOString(), workspace_id: ws, livemode: false,
  data: { object: {
    messageId: randomUUID(), conversationId: '00000000-0000-4000-8000-0000000000c1', crmContactId: contact,
    channel: 'ZaloOa', channelName: 'Zalo OA (thử ở máy)', direction: 'In', messageType: 'text', text,
    sentAt: new Date().toISOString(), sender: { name: 'Khách thử', type: 'customer' }, attachments: [],
  } },
})
const ts = Math.floor(Date.now() / 1000)
const port = process.env.PORT || '3000'
const res = await fetch(`http://127.0.0.1:${port}/bs/webhooks`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': signWebhook(secret, id, ts, body) },
  body,
})
console.log(`Gửi ${id} ⇒ ${res.status} ${await res.text()}`)
console.log('Kết quả xử lý: xem log máy chủ hoặc mục "10 lượt gần nhất" ở trang cài đặt app.')
