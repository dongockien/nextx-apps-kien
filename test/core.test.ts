import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { card, emptyCard, errorCard, MAX_BLOCKS, type Block } from '../src/core/blocks.js'
import { homNayVN, ngay, pct, vnd } from '../src/core/format.js'
import { redact } from '../src/core/log.js'
import { decrypt, encrypt, signState, verifyState } from '../src/core/secure.js'
import { validateCard, validateManifest } from './helpers.js'

describe('bản khai của mọi app hợp lệ theo schema công khai', () => {
  const root = join(__dirname, '../apps')
  for (const dir of readdirSync(root)) {
    it(dir, () => {
      const m = JSON.parse(readFileSync(join(root, dir, 'nextx.app.json'), 'utf8'))
      expect(validateManifest(m), JSON.stringify(validateManifest.errors)).toBe(true)
      // Mọi URL của app cùng một máy chủ — tránh trỏ nhầm dịch vụ.
      const hosts = new Set((JSON.stringify(m).match(/https:\/\/[^/"]+/g) ?? []).filter((u) => !u.includes('developers.nextx.vn')))
      expect(hosts.size).toBe(1)
    })
  }
})

describe('khối thẻ', () => {
  it('thẻ có dữ liệu / rỗng / lỗi đều hợp lệ theo schema', () => {
    expect(validateCard(card([{ type: 'stat', label: 'Hoa hồng', value: 6_300_000, format: 'money' }]))).toBe(true)
    expect(validateCard(emptyCard('Chưa có đơn trong kỳ', { label: 'Mở cài đặt', action: { kind: 'refresh' } }))).toBe(true)
    expect(validateCard(errorCard())).toBe(true)
  })

  it('kẹp ttl ≤ 300, cắt còn 40 khối, quá 32 KB ⇒ thẻ lỗi', () => {
    const many: Block[] = Array.from({ length: 60 }, (_, i) => ({ type: 'text', text: `dòng ${i}` }))
    const c = card(many, { ttl: 9999 })
    expect(c.ttl).toBe(300)
    expect(c.blocks).toHaveLength(MAX_BLOCKS)
    const huge = card(Array.from({ length: 30 }, () => ({ type: 'text', text: 'x'.repeat(2000) })))
    expect(huge.blocks[0]).toMatchObject({ type: 'error' })
  })
})

describe('định dạng kiểu Việt', () => {
  it('tiền, phần trăm, ngày', () => {
    expect(vnd(70_000_000)).toBe('70.000.000 ₫')
    expect(pct(0.09)).toBe('9 %')
    expect(pct(0.085)).toBe('8,5 %')
    expect(ngay('2026-12-31T20:00:00Z')).toBe('01/01/2027')
    expect(homNayVN(new Date('2026-12-07T18:00:00Z'))).toBe('2026-12-08')
  })
})

describe('mật mã và nhật ký', () => {
  it('gói trạng thái: đúng ⇒ đọc được; sửa một ký tự ⇒ null; hết hạn ⇒ null', async () => {
    const t = await signState('s3cret', { ws: 'w1' }, 60, 1_000_000)
    expect(await verifyState('s3cret', t, 1_000_000)).toMatchObject({ ws: 'w1' })
    expect(await verifyState('s3cret', t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'), 1_000_000)).toBeNull()
    expect(await verifyState('s3cret', t, 1_000_000 + 61_000)).toBeNull()
    expect(await verifyState('khac', t, 1_000_000)).toBeNull()
  })

  it('mã hoá AES-GCM hai chiều; khoá khác ⇒ lỗi', async () => {
    const k = Buffer.alloc(32, 7).toString('base64')
    const e = await encrypt('https://hooks.slack.com/services/T/B/X', k)
    expect(await decrypt(e, k)).toBe('https://hooks.slack.com/services/T/B/X')
    await expect(decrypt(e, Buffer.alloc(32, 8).toString('base64'))).rejects.toThrow()
  })

  it('che SĐT, email, token trong nhật ký', () => {
    const s = redact('gọi 0912345678 email a.b@x.vn Bearer eyJabc.def.ghi whsec_QUJD')
    expect(s).not.toMatch(/0912345678|a\.b@x\.vn|eyJabc|whsec_QUJD/)
  })
})
