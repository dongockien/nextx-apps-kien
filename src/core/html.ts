/** Khung trang app trong iframe NextX. Trang bổ sung giao diện NextX bằng @nextxai/app-bridge/ui khi cần. */
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)

export const page = (title: string, body: string, script = '') => `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:16px;font-size:14px;line-height:1.5}
.err{color:#b91c1c}.muted{color:#666}label{display:block;margin-top:12px}input,select,textarea{width:100%;max-width:480px;min-height:36px;box-sizing:border-box}
button{min-height:44px;padding:0 16px;margin-top:12px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #eee;padding:6px;text-align:left}</style>
</head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`
