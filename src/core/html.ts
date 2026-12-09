import { BRIDGE_SDK, CLIENT_HELPERS, UI_SDK } from './bridge.js'

/** Khung trang app trong iframe NextX: nạp App Bridge v2 + bộ giao diện NextX, kèm `nxApi`/`nxToast`/`nxClose`. */
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)

/** `body` đã được thoát ký tự bởi nơi gọi (dùng `esc` cho mọi dữ liệu của khách). `script` chạy sau khi có `nxApi`. */
export const page = (title: string, body: string, script = '') => `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:16px;font-size:14px;line-height:1.5;overflow-wrap:anywhere}*{box-sizing:border-box}code{word-break:break-all}
.nx-only-bridge{}.nx-no-bridge .nx-only-bridge{display:none!important}.nx-hint-no-bridge{display:none}.nx-no-bridge .nx-hint-no-bridge{display:block}
.err{color:#b91c1c}.muted,.nx-muted{color:#666}label{display:block;margin-top:12px}input,select,textarea{width:100%;max-width:480px;min-height:36px;box-sizing:border-box}
button{min-height:44px;padding:0 16px;margin-top:12px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #eee;padding:6px;text-align:left}
@media(max-width:520px){table.nx-xep thead{display:none}table.nx-xep tr{display:block;border-bottom:1px solid #eee;padding:8px 0}table.nx-xep td{display:block;border:0;padding:2px 0}table.nx-xep td[data-nhan]::before{content:attr(data-nhan) ": ";color:#666}button{width:100%}}</style>
<script src="${BRIDGE_SDK}"></script><script src="${UI_SDK}"></script>
</head><body>${body}<script>${CLIENT_HELPERS}</script>${script ? `<script>${script}</script>` : ''}</body></html>`
