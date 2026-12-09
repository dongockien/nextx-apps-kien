/**
 * App Bridge v2 cho trang app trong khung (iframe) của NextX: trang cài đặt (`settings.url`), trang `page`,
 * hộp thoại mở từ hành động. Thẻ và widget là JSON khối nên không cần phần này.
 *
 * Cách chạy (theo README gói `@nextxai/app-bridge` 2.1.0, npm 06/12/2026; schema công khai chưa có `embed.bridge` — G-20):
 * 1. Bản khai `embed: { origins, bridge: 2 }` ⇒ NextX mở trang KHÔNG gắn vé lên URL.
 * 2. Lần GET đầu không có vé ⇒ khung trả trang khởi động: nạp SDK, `getSessionToken()`, tải lại đúng địa chỉ đó
 *    kèm header `x-nextx-session`, rồi thay nội dung trang.
 * 3. Trang gọi API của app bằng `nx.fetch` (SDK tự gắn `Authorization: Bearer <vé mới>` mỗi lần).
 * Bridge 1 (vé ở `?nx_ticket=`) vẫn nhận, để trang chạy được trong thời gian NextX chuyển đổi.
 */
export const BRIDGE_SDK = 'https://cdn.jsdelivr.net/npm/@nextxai/app-bridge@2/dist/app-bridge.min.js'
export const UI_SDK = 'https://cdn.jsdelivr.net/npm/@nextxai/app-bridge@2/dist/app-ui.min.js'
export const SESSION_HEADER = 'x-nextx-session'

/** Trang khởi động: xin vé qua bridge rồi tải lại chính nó kèm vé ở header. Không chứa dữ liệu nào của khách. */
export const BOOT_HTML = `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Đang mở…</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:16px;color:#666;font-size:14px}</style></head>
<body><p id="m">Đang mở…</p><script src="${BRIDGE_SDK}"></script><script>
(async function () {
  var m = document.getElementById('m')
  try {
    if (!window.NextX) throw new Error('sdk')
    var nx = await NextX.createApp()
    var token = await nx.getSessionToken()
    // Đo theme NextX báo qua context (chỉ một từ, vd dark/light/system) để máy chủ ghi log — hộp thoại hiện sáng giữa NextX tối (09/12).
    var th = 'none'
    try { th = String((await nx.context()).theme || 'none').replace(/[^a-z]/gi, '').slice(0, 12) } catch (e) {}
    var r = await fetch(location.href, { headers: { '${SESSION_HEADER}': token, 'x-nx-theme': th }, credentials: 'omit', cache: 'no-store' })
    var html = await r.text()
    document.open(); document.write(html); document.close()
  } catch (e) {
    m.textContent = (e && e.code === 'not_embedded')
      ? 'Trang này chỉ mở được từ bên trong NextX.'
      : 'Không mở được trang ứng dụng — đóng lại rồi mở lại từ NextX.'
    // Chẩn đoán (không lộ giá trị): tên tham số trên URL, có nằm trong khung không, mã lỗi SDK.
    var p = document.createElement('p'); p.style.fontSize = '12px'
    p.textContent = 'Chẩn đoán: tham số=' + (Array.from(new URLSearchParams(location.search).keys()).join(',') || '(không)')
      + ' · trong khung=' + (window.parent !== window) + ' · lỗi=' + ((e && (e.code || e.message)) || '?')
    document.body.appendChild(p)
  }
})()
</script></body></html>`

/**
 * Hàm dùng chung chèn vào mọi trang app:
 * - `nxApp`: Promise phiên bridge (null khi mở ngoài NextX hoặc NextX chưa hỗ trợ bridge 2).
 * - `nxApi(path, body)`: POST JSON về app bằng vé mới (bridge 2: `nx.fetch`; bridge 1: vé trên URL). Lỗi ⇒ ném Error có câu đọc được.
 * - `nxToast(text, tone)`, `nxClose()`.
 * Có bộ giao diện thì gắn (`NextXUI.mountUi`) để màu sáng/tối và nút giống NextX.
 */
export const CLIENT_HELPERS = `(function () {
  var q = new URLSearchParams(location.search)
  var legacy = q.get('nx_ticket')
  window.nxApp = (window.NextX ? NextX.createApp() : Promise.resolve(null)).catch(function () { return null })
  // Luôn gắn bộ giao diện NextX (cả khi không có bridge, vd hộp thoại mở từ nút trên thẻ — G-26): có bridge thì theo
  // theme NextX; không có thì theo ?theme= do app gắn, rồi tới prefers-color-scheme.
  nxApp.then(function (a) {
    document.documentElement.classList.toggle('nx-no-bridge', !a)
    if (window.NextXUI) NextXUI.mountUi(a ? { app: a } : { theme: q.get('theme') === 'light' || q.get('theme') === 'dark' ? q.get('theme') : undefined })
  })
  window.nxApi = async function (path, body) {
    var a = await nxApp
    var init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }
    var r
    if (a) r = await a.fetch(path, init)
    else if (legacy) { init.headers.authorization = 'Bearer ' + legacy; r = await fetch(path, init) }
    else throw new Error('Hết phiên — đóng lại rồi mở lại từ NextX.')
    var j = await r.json().catch(function () { return {} })
    if (!r.ok) throw new Error((j && j.error && j.error.message) || ('Lỗi ' + r.status))
    return j
  }
  window.nxToast = function (text, tone) { nxApp.then(function (a) { if (a) a.toast.show(text, { tone: tone || 'success' }) }) }
  window.nxClose = function () { nxApp.then(function (a) { if (a) a.close() }) }
  /** Mở hồ sơ trong NextX (cần embed.capabilities có "navigate"); không bridge ⇒ trả false để trang tự xử lý. */
  window.nxOpenRecord = function (type, id) { return nxApp.then(function (a) { if (!a) return false; return a.openRecord({ type: type, id: id }).then(function () { return true }, function () { return false }) }) }
})()`
