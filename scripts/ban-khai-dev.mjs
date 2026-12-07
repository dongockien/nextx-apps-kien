// Bản khai thử cho `nextx app dev`: thay máy chủ thật bằng địa chỉ đường hầm.
// Lý do: `app dev` chỉ chuyển lời gọi từ máy chủ NextX (thẻ, ⚡) qua đường hầm; trang trong khung (iframe) do trình
// duyệt tải thẳng URL trong bản khai nên phải là địa chỉ đường hầm thật (đo 07/12 — góp ý B-18).
// Dùng: node scripts/ban-khai-dev.mjs mau https://xxx.trycloudflare.com  ⇒ ghi .dev/mau.nextx.app.json (không commit).
// Mỗi lần deploy phải lên số phiên bản (version_not_greater) ⇒ bản tạm lấy phần vá = giờ hiện tại YYMMDDHHmm
// (vd 0.3.2612071450). Bản khai thật lần sau của app nâng số phụ (0.4.0) nên luôn lớn hơn mọi bản tạm.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const [app, tunnel] = process.argv.slice(2)
if (!app || !/^https:\/\/[a-z0-9.-]+$/.test(tunnel ?? '')) {
  console.error('Dùng: node scripts/ban-khai-dev.mjs <app> https://<đường-hầm>.trycloudflare.com')
  process.exit(2)
}
const raw = readFileSync(`apps/${app}/nextx.app.json`, 'utf8')
const host = JSON.parse(raw).embed?.origins?.[0]
if (!host) { console.error('Bản khai chưa có embed.origins'); process.exit(2) }
const m = JSON.parse(raw)
const [maj, min] = String(m.version).split('.')
const d = new Date(Date.now() + 7 * 3600_000).toISOString() // giờ Việt Nam
const stamp = d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10) + d.slice(11, 13) + d.slice(14, 16)
const version = `${maj}.${min}.${Number(stamp)}`
const out = raw.split(host).join(tunnel).replace(`"version": "${m.version}"`, `"version": "${version}"`)
mkdirSync('.dev', { recursive: true })
writeFileSync(`.dev/${app}.nextx.app.json`, out)
console.log(`✓ .dev/${app}.nextx.app.json — ${host} ⇒ ${tunnel} (${raw.split(host).length - 1} chỗ) · phiên bản ${version}`)
