# Báo cáo bài — App 03 · Báo Slack khi khách VIP nhắn tin

Ngày 09/12/2026 · công ty thử (sandbox) · bản khai `bao-slack-vip` · mã nguồn ở commit `315763b` nhánh `develop`

## Tóm tắt
- Khách có thẻ hoặc hạng VIP nhắn vào bất kỳ kênh chat nào thì kênh Slack của đội nhận một tin trong vài giây.
- Đã chạy trọn vòng trên công ty thử: cài app, nối Slack, khách VIP nhắn, Slack nhận, tin thứ hai bị giãn cách.
- `nextx app check` đạt, còn 1 cảnh báo: chưa có ảnh giới thiệu cho chợ.
- Chưa làm: video 2 phút, thử gỡ app trên sandbox, ảnh điện thoại thật.

## Bài toán
| Vào | Ra |
|---|---|
| Sự kiện `message.received`, khách gửi tới công ty | Một tin vào kênh Slack của đội: tên khách, kênh chat, giờ, nội dung (tuỳ chọn) |
| Cài đặt của công ty: URL Incoming Webhook, thẻ VIP, hạng VIP, giãn cách | Nhật ký 10 lượt gần nhất trong hộp thoại cài đặt |

Ví dụ: một khách gắn thẻ VIP nhắn qua Zalo OA "Chào shop, mình muốn đặt thêm 50 áo cho cửa hàng". Kênh Slack nhận "⭐ Khách VIP … vừa nhắn qua Zalo OA … lúc 09/12/2026 09:45", kèm nội dung trích. Tin thứ hai cùng hội thoại trong 10 phút sau không báo lại.

Không trùng lõi: tài liệu công khai và danh sách app có sẵn của NextX không có tích hợp Slack `[nguồn, kiểm 07/12]`.

## Khối nền tảng đã dùng
| Khối | Dùng để | Quyền |
|---|---|---|
| Webhook `message.received` | Nhận tin khách gửi | `comm.conversations.handle` |
| `GET /api/v1/crm/contacts/{id}` | Đọc thẻ (`tags[].name`) và hạng (`tier`) của khách | `crm.contacts.view` |
| Hành động `crm.contact.more` mở hộp thoại | Lối vào trang cài đặt | — |
| Trang `settings.app` | Lối vào khi app lên chợ | — |
| App Bridge v2 | Vé ngữ cảnh cho trang trong khung, `nxApi`, `nxToast` | — |
| Webhook vòng đời | `app.installed`, `app.uninstalled`, `app.data_erasure_requested`, `endpoint.verification` | — |

## Câu nghiệm thu
"Khách VIP nhắn tin ⇒ kênh Slack nhận tin trong 30 giây."

| Bước trên công ty thử | Kết quả `[đo 09/12]` |
|---|---|
| Xác minh URL webhook; gửi sự kiện thử từ cổng | Xác minh thành công 785 ms; sự kiện thử 200 trong 620 ms |
| Cài app, chấp nhận 2 quyền | Máy chủ nhận `app.installed` |
| Mở "…" › Cài báo Slack khách VIP; Lưu URL; Gửi tin thử | Toast NextX "Đã lưu cài đặt"; kênh Slack nhận tin thử |
| Tạo thẻ VIP, gắn cho một khách mẫu; khách đó nhắn tin | Slack nhận tin báo trong cùng phút (Slack 9:45, nhật ký 09:45:17); nhật ký "Đã báo Slack" |
| Khách nhắn tin thứ hai sau 5 giây | Không báo; nhật ký "Bỏ qua (vừa báo hội thoại này)" |

Video 2 phút: chưa quay. Ảnh bằng chứng: 15 ảnh, đính kèm trên công cụ task (không đưa lên repo công khai).

## Kết quả `nextx app check` (09/12)
| Mục | Kết quả |
|---|---|
| Bản khai đã deploy | Đạt |
| Tagline, mô tả | Đạt |
| Ảnh giới thiệu | Cảnh báo: 0 ảnh |
| Email hỗ trợ, chính sách riêng tư HTTPS | Đạt |
| iframe chỉ từ HTTPS công khai | Đạt |
| Nhận yêu cầu xoá dữ liệu (webhook) | Đạt |
| Kết luận CLI | "Đạt — sẵn sàng xin công bố" |

App không có thẻ nên không có số đo P95 của thẻ.

## Chống trùng và lỗi
| Tình huống | Xử lý | Kiểm |
|---|---|---|
| NextX giao lại cùng sự kiện | Ghi `webhook-id` đã thấy; lần sau trả 200, không gửi Slack | Test |
| Nhiều tin liền nhau cùng hội thoại | Giãn cách theo hội thoại, mặc định 10 phút; 0 = báo mọi tin | Test + đo sandbox |
| Slack 429, 5xx, mạng lỗi | Trả 503 để NextX giao lại; lần giao lại được xử lý | Test |
| URL Slack đã bị xoá (4xx) | Trả 200, ghi "Lỗi: URL Slack không còn dùng được" | Test |
| Tin do nhân viên gửi | Bỏ qua | Test |
| Khách không gắn hồ sơ CRM, hồ sơ đã xoá | Coi là không VIP | Test |

## Số giờ thực tế
Khoảng 2,5 giờ `[ước tính từ mốc giờ commit và tệp]`:
- 07/12: khoảng 1 giờ đo tài liệu, thiết kế và viết mã;
- 09/12: khoảng 1,5 giờ deploy, cài và nghiệm thu trên sandbox.

Trong 1,5 giờ đó, khoảng 40 phút mất vì CLI báo "0 lỗi" mà không nêu lý do (câu hỏi 1).

## Câu hỏi cho nền tảng
| # | Hiện trạng `[đo]` | Đề xuất |
|---|---|---|
| 1 | Deploy bản khai có `message.received` khi thiếu quyền ⇒ CLI in "Không deploy được — 0 lỗi"; `--dry-run` báo hợp lệ. Gọi thẳng API mới thấy lý do "chưa xin quyền comm.conversations.handle" | CLI in `error.message`; dry-run kiểm quyền; bảng sự kiện ghi quyền cần |
| 2 | Trang Webhooks ghi chữ ký ở header `X-NextX-Signature-256`, NextX thật gửi `webhook-id/timestamp/signature` | Sửa chữ trên trang |
| 3 | "Gửi sự kiện thử" `message.received` có `data.object = {id, message}`, khác schema công bố | Sự kiện thử theo đúng schema |
| 4 | App ở Development mode: `settings.app` không có lối mở; ô app trong menu "Đã cài" dẫn tới "Không tìm thấy ứng dụng này trên chợ" | Có lối mở trang cài đặt cho app đang phát triển |
| 5 | Công ty thử chỉ có kênh chat mẫu, không sinh được `message.received` thật | Cho phép gửi tin thử vào kênh mẫu, hoặc `webhooks trigger` theo đúng schema |
| 6 | API công khai gắn được thẻ có sẵn cho khách nhưng không tạo được thẻ mới | Thêm `POST` danh mục thẻ, hoặc ghi rõ phải tạo trên giao diện |

## Thiết kế màn hình
Wireframe: `wireframe.html` cùng thư mục, gồm 7 hình W-01 đến W-07 và bảng đối chiếu với ảnh sandbox. Wireframe vẽ sau khi app đã chạy.
