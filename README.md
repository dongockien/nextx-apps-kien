# nextx-apps-kien

Mười ứng dụng mở rộng cho nền tảng **NextX** (CRM, Bán hàng, Gym, Chat, Nhân sự), làm ở vai **đối tác bên ngoài**: chỉ dùng tài liệu công khai ([developers.nextx.vn](https://developers.nextx.vn)), SDK `@nextxai/sdk`, CLI `@nextxai/cli` và công ty thử trên **sandbox**. Một dịch vụ chạy mọi app; mỗi app một OAuth client.

> Trạng thái: **khung dùng chung (T2) + App Bridge v2 + App 03 Báo Slack khách VIP + App 10 Ticket Jira từ hội thoại + App 04 Đơn bán từ Google Sheet (cả ba chạy trọn trên sandbox 09/12/2026)**. App 01 và App 05 bỏ vì trùng tính năng có sẵn của lõi NextX; tiếp theo chọn app không trùng lõi.

## Tiến độ

| Việc | Nội dung | Trạng thái | Xong khi |
|---|---|---|---|
| T0 | Plan + phương án 10 app | ✅ Đã duyệt | Plan được duyệt |
| T1 | Thử tay sandbox: CLI, OAuth app, thẻ mẫu | 🟡 Chờ duyệt (làm 04/12/2026) | Thẻ mẫu hiện trong hồ sơ khách ở công ty thử |
| T2 | Repo + khung dùng chung + CI | 🟡 Chờ duyệt (làm 07/12/2026) | Test xanh: vé sai ⇒ 401, token theo công ty, chống trùng, tách dữ liệu hai công ty; chạy thật trên sandbox |
| T3 | App 01 · Hoa hồng bậc thang (Bán hàng, Gym) | ⛔ Bỏ — trùng lõi (hoa hồng có sẵn) | Kỳ chốt khớp bảng tính tay; check xanh; gỡ app xoá dữ liệu |
| T4 | App 02 · Báo giá PDF theo mẫu riêng (Bán hàng) | Chưa làm | Bấm ⇒ PDF đúng mẫu, link trên dòng thời gian đơn |
| T5 | App 03 · Báo Slack khi khách VIP nhắn (Chat) | 🟡 Chờ duyệt (làm 09/12/2026) | Kênh Slack nhận tin trong 30 giây |
| T6 | App 04 · Đơn bán từ Google Sheet (Bán hàng) | 🟡 Chờ duyệt (làm 09/12/2026) | Dòng mới ⇒ đơn trong 5 phút, chạy lại không trùng |
| T7 | App 05 · Hạn mức công nợ (CRM, Bán hàng) | ⛔ Bỏ — trùng lõi (hạn mức có sẵn) | Vượt hạn mức ⇒ thẻ đỏ + luật cảnh báo |
| T8 | App 06 · Khảo sát NPS hội viên (Gym) | Chưa làm | Sau 30 ngày gửi link; điểm NPS trên hồ sơ |
| T9 | App 07 · Xuất công tháng sang phần mềm lương (Nhân sự) | Chưa làm | Tệp nhập được, số khớp báo cáo |
| T10 | App 08 · InBody vào hồ sơ hội viên (Gym) | Chưa làm | Đo xong ⇒ 2 phút sau có dòng mới |
| T11 | App 09 · Vận đơn GHTK một bấm (Bán hàng) | Chưa làm | Trạng thái giao về đơn trong 10 phút |
| T12 | App 10 · Ticket Jira từ hội thoại (Chat, CRM) | 🟡 Chờ duyệt (làm 09/12/2026) | Jira Done ⇒ thẻ đổi trong 5 phút |

"Check xanh" của mọi app: `nextx app check` đạt (thẻ P95 < 1,5 s, lỗi < 2 %), gọi không vé ⇒ 401, chạy lại không sinh bản ghi thứ hai, gỡ app ⇒ xoá dữ liệu công ty đó (kiểm bằng test tự động). Video 2 phút và gỡ app trên sandbox: không áp dụng ở giai đoạn này (09/12).

## Đã làm được gì

### T1 — thông đường với nền tảng (04/12/2026)
- Tạo app OAuth trên cổng nhà phát triển, công ty thử loại Developer workspace.
- `nextx app validate` / `deploy` / `dev` (đường hầm về máy) ⇒ thẻ mẫu hiện ở cột trái hồ sơ khách.
- Thứ tự đúng (đã đo): công ty Developer workspace → `app link` → `app deploy` → máy chủ + đường hầm → `app dev`.

### T2 — khung dùng chung (07/12/2026)
Khung lo phần mọi app đều cần, để mỗi app chỉ còn viết nghiệp vụ:

| Phần | Làm gì |
|---|---|
| Vé ngữ cảnh | Kiểm JWT ES256 NextX ký (JWKS công khai, `aud` = client id, hạn 60 s); sai ⇒ 401 |
| Token theo công ty | `client_credentials` + `workspace_id`, giữ trong bộ nhớ tới 60 s trước hạn, gộp lời xin trùng, 401 ⇒ xin lại một lần |
| ⚡ Hành động | Bắt buộc `Idempotency-Key`; chạy đúng một lần dù NextX thử lại (1, 5, 30 phút); lỗi nghiệp vụ ⇒ 422 kèm câu báo người dùng đọc được |
| Webhook vòng đời | Kiểm chữ ký (Standard Webhooks), trả `endpoint.verification`, chống trùng; cài ⇒ ghi công ty; gỡ ⇒ quên token; yêu cầu xoá dữ liệu ⇒ xoá mọi bảng của app theo công ty |
| Thẻ | Khối theo schema công khai; tự cắt ≤ 40 khối, ≤ 32 KB, ttl ≤ 300; quá 2,5 s ⇒ thẻ lỗi có nút tải lại thay vì để NextX báo timeout |
| Trang trong khung (App Bridge v2) | Trang cài đặt/page/hộp thoại: mở lần đầu không vé ⇒ trang khởi động xin vé qua `@nextxai/app-bridge@2` rồi tải lại kèm header `x-nextx-session` (vé không nằm trên URL); trang gọi API của app bằng `nxApi` (vé mới mỗi lần); giao diện NextX sáng/tối bằng bộ `app-bridge/ui`; `nxToast`, `nxClose`. Bridge 1 (`?nx_ticket=`) vẫn nhận |
| CSDL | Kiểu SQLite: `sql.js` (máy, test) hoặc Cloudflare D1; mọi bảng có `workspace_id` |
| An toàn | Nhật ký JSON tự che SĐT, email, token; AES-GCM cho bí mật của khách; ký trạng thái biểu mẫu |

**Đo trên sandbox (07/12/2026)** bằng app mẫu `mau`:

| Kiểm | Kết quả |
|---|---|
| Thẻ trong hồ sơ khách: vé thật ⇒ token theo công ty ⇒ đọc tên khách qua SDK ⇒ đếm lượt theo công ty | Hiện đúng; 368–1 538 ms khi đã có token (lần đầu 2 660 ms do tải khoá + xin token) |
| ⚡ gọi từ luật tự động (kích hoạt hẹn giờ) | Chạy đúng một lần, ghi 1 dòng; `app logs`: `automation.action ok 1166 ms` |
| Xác thực lời gọi ⚡ (tài liệu chưa nói) | NextX gửi vé ngữ cảnh ở `Authorization: Bearer`; `Idempotency-Key` dạng `auto:<mã luật>:<mã lượt chạy>` |

### Khung — App Bridge v2 (07/12/2026, sau T2)
Trang trong khung NextX (cài đặt, page, hộp thoại) dùng `@nextxai/app-bridge@2`. **Đo trên sandbox** bằng nút "Cài lời chào (app mẫu)" trong menu "…" của hồ sơ khách:

| Kiểm | Kết quả |
|---|---|
| NextX mở hộp thoại | URL có `nx_bridge=2`, **không có vé** trên URL |
| Trang khởi động ⇒ xin vé ⇒ tải lại kèm `x-nextx-session` | Trang hiện đủ (Network: `settings` 200 document ⇒ 200 fetch) |
| Lưu bằng `nxApi` (vé ở `Authorization: Bearer`) | 200, thông báo của NextX "Đã lưu cài đặt"; thẻ ở hồ sơ hiện lời chào mới |

Lưu ý khi chạy thử: `nextx app dev` chỉ chuyển thẻ và ⚡ qua đường hầm; trang trong khung do trình duyệt tải thẳng URL của bản khai. Thử trang thì deploy bản khai tạm trỏ đường hầm:
```powershell
node scripts/ban-khai-dev.mjs <app> https://<đường-hầm>.trycloudflare.com   # ghi .dev/<app>.nextx.app.json, phiên bản theo giờ
nextx --sandbox app deploy .dev\<app>.nextx.app.json --client <client_id>
```

### App 03 — Báo Slack khi khách VIP nhắn tin (09/12/2026)
Hồ sơ: [báo cáo bài](apps/bao-slack/docs/bao-cao.md) · [wireframe](apps/bao-slack/docs/wireframe.html) · [nghiệm thu](apps/bao-slack/nghiem-thu/README.md).

Khách có thẻ (mặc định `VIP`) hoặc hạng VIP nhắn vào bất kỳ kênh chat nào ⇒ một tin vào kênh Slack của đội. Lõi NextX không có tích hợp Slack (đã tra tài liệu công khai trước khi làm).

| Phần | Cách làm |
|---|---|
| Nhận tin | Webhook `message.received` (cần quyền `comm.conversations.handle`); bỏ tin chiều đi |
| Nhận diện VIP | `GET /crm/contacts/{id}` (quyền `crm.contacts.view`) ⇒ so `tags[].name` (không phân biệt hoa thường) hoặc `tier` |
| Chống ồn | Giãn cách theo hội thoại (mặc định 10 phút, 0 = mọi tin); webhook giao trùng chỉ xử lý một lần |
| Gửi Slack | Incoming Webhook, hết giờ 5 s; Slack 429/5xx/lỗi mạng ⇒ trả 503 để NextX giao lại; 4xx ⇒ ghi "URL hỏng" |
| Cài đặt (hộp thoại, Bridge v2) | Mở từ menu "…" của hồ sơ khách (trang `settings.app` chưa có lối mở khi app ở Development mode). URL Slack mã hoá AES-GCM, chỉ hiện 4 ký tự cuối; nút Gửi tin thử; 10 lượt gần nhất |
| Riêng tư | Không lưu nội dung tin; nhật ký chỉ có mã tin, mã hội thoại, kết quả |

**Đo trên sandbox (09/12/2026):**

| Kiểm | Kết quả |
|---|---|
| Xác minh URL webhook + sự kiện thử của cổng | Xác minh thành công; sự kiện thử 200 |
| Cài app (2 quyền) | Máy chủ nhận `app.installed` |
| Lưu URL Slack + Gửi tin thử | Thông báo NextX "Đã lưu cài đặt"; kênh Slack nhận tin thử |
| Khách mẫu gắn thẻ VIP nhắn tin (sự kiện đúng schema, ký bằng khoá webhook thật) | Kênh Slack nhận "⭐ Khách VIP … vừa nhắn qua …" kèm nội dung; nhật ký "Đã báo Slack" |
| Tin thứ hai cùng hội thoại sau 5 giây | Không báo lại; nhật ký "Bỏ qua (vừa báo hội thoại này)" |

Sandbox chỉ có kênh chat mẫu nên không sinh được `message.received` thật, và sự kiện thử của cổng không theo schema công bố. Thử trọn luồng ở máy:
```powershell
node --env-file=.env scripts/gui-tin-thu.mjs <crmContactId> "nội dung tin"   # ký bằng BAO_SLACK_WEBHOOK_SECRET, gửi tới app đang chạy
```

### App 10 — Ticket Jira từ hội thoại (09/12/2026)
Hồ sơ: [báo cáo bài](apps/jira-ticket/docs/bao-cao.md) · [wireframe](apps/jira-ticket/docs/wireframe.html) · [nghiệm thu](apps/jira-ticket/nghiem-thu/README.md).

Khách báo lỗi trong chat ⇒ nhân viên bấm "Tạo ticket Jira" ngay trên khung phải hội thoại ⇒ ticket vào Jira Cloud của công ty, mã ticket và trạng thái Jira hiện trên hội thoại và hồ sơ khách. Lõi NextX không có chiều này (chỉ có nhập Jira vào Văn phòng).

| Phần | Cách làm |
|---|---|
| Thẻ hội thoại | `chat.conversation.sidebar`: rỗng / ticket mới nhất + trạng thái Jira (nhớ 60 s) / các ticket trước |
| Thẻ hồ sơ khách | `crm.contact.sidebar`: ticket của khách (khi hội thoại đã gắn khách CRM) |
| Tạo ticket | Hộp thoại điền sẵn tiêu đề + 8 tin gần nhất (bỏ ghi chú nội bộ) ⇒ `POST /rest/api/3/issue` (ADF, nhãn `nextx`); khoá chống tạo trùng |
| Ghi về NextX | Trường app `app.ticket-jira.jira_ticket / jira_trang_thai` trên hội thoại (lọc được); sự kiện dòng thời gian khách |
| Cài đặt | ⋯ trên hồ sơ khách › "Cài Ticket Jira": site `*.atlassian.net` (chặn địa chỉ khác), email, API token (mã hoá AES-GCM), project key, loại ticket — Lưu = kiểm kết nối thật |
| Hộp thoại từ nút thẻ | NextX không gắn `nx_origin` (không có bridge) ⇒ thẻ ký vé ngắn hạn 15 phút `{ws, uid, conv}` vào URL nút |

**Đo trên sandbox (09/12/2026):** token app ghi được `app-fields` và `app-events` (openapi ghi chỉ `api_key`); tạo KAN-4, KAN-5 từ hai hội thoại mẫu; thẻ đổi sang mã ticket + "To Do"; Jira có đủ tiêu đề, mô tả, nhãn; chuyển Done trên Jira ⇒ thẻ hiện Done sau ~18 giây. `nextx app check`: Đạt.

Đo quyền bằng token app trước khi viết mã:
```powershell
node --env-file=.env scripts/do-quyen.mjs JIRA_TICKET <workspace_id> GET "/api/v1/comm/conversations?pageSize=1"
```

### App 04 — Đơn bán từ Google Sheet (09/12/2026)
Hồ sơ: [báo cáo bài](apps/don-sheet/docs/bao-cao.md) · [wireframe](apps/don-sheet/docs/wireframe.html) · [nghiệm thu](apps/don-sheet/nghiem-thu/README.md).

Shop gõ đơn vào Google Sheet ⇒ mỗi phút app đọc Sheet và tạo **đơn bán Nháp** trong NextX (khách theo SĐT, hàng theo mã hàng; nhiều dòng cùng Mã đơn = một đơn). Lõi có API "đẩy đơn từ hệ thống ngoài" nhưng không có nguồn Google Sheet.

| Phần | Cách làm |
|---|---|
| Đọc Sheet | Tài khoản dịch vụ Google của app (JWT RS256 bằng WebCrypto, chạy cả Node và Worker); khách chia sẻ quyền **Xem**; Sheets API v4 `values.get` |
| Tạo đơn | Nhóm dòng theo Mã đơn, vân tay SHA-256; chỉ tạo khi **giữ nguyên qua hai lần đọc**; `POST /sales/open/orders` với `externalOrderId = gs:<Mã đơn>` (NextX chống trùng); tối đa 20 đơn/lần |
| Lỗi | Theo dòng, tiếng Việt; NextX 4xx ⇒ chờ dòng được sửa; 5xx/429 ⇒ thử lại lần sau; SĐT mất số 0 đầu ⇒ tự thêm |
| Cài đặt | ⋯ trên hồ sơ khách › "Cài Đơn từ Google Sheet": link, tab, nguồn đơn, "chỉ lấy đơn mới" ⇒ **Kiểm** (báo trước số đơn sẽ tạo/lỗi) ⇒ Bật |
| Trang kết quả | Mở từ hộp thoại cài đặt (trang `nav.sales` không hiện trong menu — D4): Mã đơn Sheet, dòng, Đã tạo/Lỗi/Đang chờ, Đồng bộ ngay, Tạm dừng |

**Đo trên sandbox (09/12/2026):** Sheet 4 dòng ⇒ SO00002, SO00003 (2 mặt hàng, giá Sheet + giá NextX) sau ~1,5 phút; DH-003 "Dòng 5: thiếu SĐT"; đọc lại không tạo trùng. `nextx app check`: Đạt. Nền tảng chặn: thẻ `sales.order.sidebar` không có chỗ hiện (G-33), bridge báo sai theme (G-32).

Chạy ở máy: `.env` có `GSHEET_SA_FILE=<đường dẫn khoá JSON ngoài repo>`; đo API bằng token app:
```powershell
node --env-file=.env scripts/do-don.mjs <workspace_id> danh-muc
```

### Luồng một lời gọi thẻ
```mermaid
sequenceDiagram
  participant U as Người dùng NextX
  participant N as NextX
  participant A as Dịch vụ này
  U->>N: mở hồ sơ khách
  N->>A: POST /<app>/cards/... (vé ngữ cảnh)
  A->>A: kiểm vé (JWKS, aud, hạn)
  A->>N: token công ty (client_credentials, có bộ nhớ đệm)
  A->>N: GET API (qua @nextxai/sdk)
  A-->>N: khối thẻ (≤ 2,5 s)
  N-->>U: thẻ trong cột trái
```

## Cấu trúc
```
apps/<app>/nextx.app.json     bản khai từng app
src/core/                     khung dùng chung
  ticket.ts    kiểm vé ngữ cảnh
  nextx.ts     token theo công ty + client @nextxai/sdk; raw() cho đường ngoài openapi
  app.ts       webhook vòng đời, route thẻ, route ⚡ chống trùng, route trang + API trang, cài đặt theo công ty
  bridge.ts    App Bridge v2: trang khởi động, hàm dùng chung trong trang (nxApi, nxToast, nxClose)
  html.ts      khung HTML trang app (nạp bridge + bộ giao diện), esc()
  blocks.ts    khối thẻ; thẻ rỗng/lỗi; giới hạn kích thước
  idem.ts      chạy đúng một lần theo Idempotency-Key
  store.ts     sql.js · D1; xoá dữ liệu theo công ty
  secure.ts    ký trạng thái, AES-GCM
  format.ts    tiền VND, %, ngày giờ Việt Nam
  log.ts       nhật ký JSON có che dữ liệu
src/apps/<app>/               mã riêng từng app; đăng ký ở src/apps/index.ts
src/node.ts · src/worker.ts   chạy trên máy (Node) · Cloudflare Workers
db/*.sql                      lược đồ, chạy lần lượt, idempotent
test/                         vitest; test/fixtures = schema công khai tải 07/12/2026
```
App `mau` chỉ để kiểm khung, không tính vào 10 app.

## Chạy trên máy
Cần Node ≥ 20, `@nextxai/cli` (`npm i -g @nextxai/cli`), đã `nextx login --sandbox`.
```powershell
npm ci
npm run check                      # kiểm kiểu + 78 test
Copy-Item .env.example .env        # điền khoá app; nhập bí mật bằng Read-Host -AsSecureString, không dán vào chat/log
npm run dev                        # http://127.0.0.1:3000 ; /health liệt kê app có đủ khoá
```
Cửa sổ thứ hai, cho NextX sandbox gọi về máy:
```powershell
nextx --sandbox app deploy apps\<app>\nextx.app.json --client <client_id>
nextx --sandbox app dev --port 3000 --client <client_id>
```
Kiểm: `nextx --sandbox app preview card:<surface>:1 --record <mã>` · `nextx --sandbox app logs --client <client_id>`.

Biến môi trường mỗi app: `<APP>_CLIENT_ID`, `<APP>_CLIENT_SECRET`, `<APP>_WEBHOOK_SECRET` (khoá `whsec_` hiện một lần khi deploy bản khai có webhook). Thiếu một trong ba ⇒ app không được nạp.

## Thêm một app mới
1. `apps/<app>/nextx.app.json` — bản khai (kiểm bằng test schema + `nextx app validate`).
2. `src/apps/<app>/index.ts` — `AppDef` gồm `routes` (dùng `cardRoute`, `actionRoute`, `pageRoute` + `pageApiRoute` cho trang trong khung), `tables`, tuỳ chọn `onEvent`, `jobs`. Có trang ⇒ bản khai thêm `embed: { origins, bridge: 2 }`.
3. `db/<nn>_<app>.sql` — bảng có cột `workspace_id`.
4. Đăng ký ở `src/apps/index.ts`; test trong `test/<app>.test.ts` (vé sai, chạy lại, hai công ty, xoá dữ liệu).

## Quy trình git
- `develop` là nhánh chính; chỉ tiến bằng PR có CI xanh.
- Mỗi việc một nhánh: `git switch -c feat/<việc> develop` (vd `feat/app01-hoa-hong`); sửa lỗi `fix/<việc>`.
- Commit: `feat(<phạm vi>): <mô tả>` — phạm vi `khung`, `mau`, `app01`…; cũng dùng `fix`, `test`, `docs`, `ci`.
- Trước khi mở PR: `npm run check` đạt; có bằng chứng chạy sandbox; diff chỉ chứa tệp của việc; đã đọc `git diff --staged`.
- Gộp **Squash and merge**, xoá nhánh sau khi gộp. Trạng thái: Chưa làm → ⏳ Đang làm → 🟡 Chờ duyệt (có bằng chứng) → ✅ Xong (mentor xác nhận). **Mỗi PR xong một task cập nhật bảng Tiến độ và mục "Đã làm được gì" của README.**

## Luật
- Chỉ sandbox (`NEXTX_API_URL=https://api-dev.nextx.vn` là mặc định). Không công ty thật, không prod.
- Không commit `.env`, không in vé/token/secret ra nhật ký; CI quét chuỗi giống bí mật.
- Khác biệt giữa khách nằm ở cài đặt theo công ty, không rẽ nhánh code theo khách.
- App có quyền `gym.*` tạo ở cổng nhà phát triển Gym Master, không ở cổng NextX.
