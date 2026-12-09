# Báo cáo bài — App 10 · Ticket Jira từ hội thoại

Ngày 09/12/2026 · công ty thử (sandbox) · bản khai `ticket-jira` · mã nguồn nhánh `develop`

## Tóm tắt
- Nhân viên đang chat với khách bấm **Tạo ticket Jira** trên khung phải hội thoại. Ticket vào Jira Cloud của công ty với tiêu đề và trích hội thoại điền sẵn; mã ticket và trạng thái Jira hiện ngay trên hội thoại.
- Đã chạy trọn vòng trên công ty thử: nối Jira, tạo KAN-4 và KAN-5 từ hai hội thoại mẫu, thẻ đổi sang mã ticket + "To Do".
- `nextx app check` đạt; còn 3 cảnh báo: 0 ảnh giới thiệu, chưa đủ 20 lượt gọi thẻ để tính P95 và tỉ lệ lỗi.
- Jira chuyển KAN-4 sang Done ⇒ thẻ hiện Done sau khoảng 18 giây (yêu cầu 5 phút).
- Chưa làm: thẻ hồ sơ khách trên sandbox, video, điện thoại thật.

## Bài toán
| Vào | Ra |
|---|---|
| Hội thoại đang mở (khách báo lỗi, hỏi tính năng chưa có…) | Ticket Jira: tiêu đề `[kênh] Khách: tin cuối`, mô tả trích 8 tin gần nhất, nhãn `nextx` |
| Cài đặt công ty: site, email, API token, project key, loại ticket | Trên hội thoại: thẻ mã ticket + trạng thái Jira; 3 trường app lọc được; dòng thời gian khách (nếu hội thoại gắn khách) |

Không trùng lõi: tài liệu công khai và openapi không có "Jira"; app có sẵn của NextX chỉ **nhập** Jira vào Văn phòng, chiều ngược lại `[nguồn, kiểm 09/12]`.

## Khối nền tảng đã dùng
| Khối | Dùng để | Quyền |
|---|---|---|
| Thẻ `chat.conversation.sidebar` | Nút tạo + trạng thái ticket | — |
| Thẻ `crm.contact.sidebar` | Ticket của khách | — |
| `GET /comm/conversations/{id}`, `/messages` | Tên khách, kênh, khách CRM gắn kèm, 8 tin gần nhất | `comm.conversations.view` |
| `PATCH /comm/conversations/{id}/app-fields` + `data.fields` trong bản khai | Ghi `jira_ticket`, `jira_trang_thai` (bỏ `jira_link`: URL dài đẩy rộng khung phải, thẻ đã có nút mở Jira) | `comm.conversations.handle` |
| `POST /crm/contacts/{id}/app-events` | Dòng thời gian khách "Đã tạo ticket Jira KAN-…" | `crm.contacts.edit` |
| Hành động `crm.contact.more` + trang `settings.app` | Lối vào cài đặt | `crm.contacts.view` |
| Jira Cloud REST v3 (Basic email + API token) | `GET /project/{key}` kiểm, `POST /issue`, `GET /issue/{key}?fields=status` | — |

## Câu nghiệm thu
"Nhân viên tạo ticket từ hội thoại trong 1 bấm; Jira chuyển Done ⇒ thẻ đổi trong 5 phút."

| Bước trên công ty thử | Kết quả `[đo 09/12]` |
|---|---|
| Đo quyền bằng token app trước khi viết mã | Đọc hội thoại/tin 200; `app-fields` 403 khi chưa khai trường, 400 với khoá ngắn, 200 với `app.ticket-jira.<key>`; `app-events` 200 |
| Cài app (4 quyền) | Máy chủ nhận `app.installed` |
| ⋯ › Cài Ticket Jira › Kiểm kết nối và lưu | "Đã nối project kien-test", toast "Đã lưu cài đặt Jira" |
| Mở khung phải hội thoại | Thẻ "Hội thoại này chưa có ticket Jira" + nút Tạo |
| Tạo ticket (Cao Văn Hùng, Hoàng Văn Nam) | KAN-4, KAN-5 trên Jira đúng tiêu đề/mô tả/nhãn; thẻ hiện mã, ngày, "To Do", nút mở Jira; trường app hiện ở "Dữ liệu từ ứng dụng" |
| Chuyển KAN-4 sang Done trên Jira, mở lại hội thoại | Thẻ hiện badge "Done" sau ~18 giây (ảnh Jira 11:32:06, ảnh thẻ 11:32:24); trường "Trạng thái Jira" trên hội thoại tự đổi thành Done |
| Trường app trong "Dữ liệu từ ứng dụng" | Có giá trị (đọc API) nhưng bị đẩy khuất vì URL dài của trường Link ⇒ bỏ trường Link, deploy `0.1.2612091133` |

## Kết quả `nextx app check` (09/12)
| Mục | Kết quả |
|---|---|
| Bản khai, tagline, email hỗ trợ, chính sách riêng tư, iframe HTTPS, webhook xoá dữ liệu | Đạt |
| Ảnh giới thiệu | Cảnh báo: 0 |
| Thẻ P95 < 1,5 s, lỗi < 2 % | Cảnh báo: 9/20 lượt gọi tối thiểu. Log máy: thẻ rỗng 2 ms, thẻ có ticket 540 ms |
| Kết luận CLI | "Đạt — sẵn sàng xin công bố" |

## Chống trùng và lỗi
| Tình huống | Xử lý | Kiểm |
|---|---|---|
| Bấm Tạo hai lần / mạng chập chờn gửi lại | Khoá chống trùng mỗi lần mở hộp thoại ⇒ một ticket | Test |
| Jira 401 / 403 / 404 / 429 / 5xx / không trả lời | Câu lỗi tiếng Việt cạnh nút; không ghi gì; bấm lại được | Test |
| Loại ticket không có trong project | Báo danh sách loại hợp lệ | Test |
| Site nhập không phải `*.atlassian.net` | Từ chối (không gọi địa chỉ tuỳ ý) | Test |
| Công ty khác dùng vé của mình tạo ticket vào hội thoại không phải của họ | NextX trả 404 khi đọc hội thoại ⇒ từ chối | Test |
| Vé hộp thoại giả, hết hạn, ký khoá khác | 401 | Test |
| Ghi trường hội thoại / dòng thời gian lỗi | Ticket vẫn tạo; ghi log mức cảnh báo | Mã |
| Đọc trạng thái Jira lỗi | Badge vàng "… (chưa cập nhật)", không lỗi cả thẻ | Mã |

## Số giờ thực tế
Khoảng 3 giờ `[ước tính từ mốc giờ tệp và log 09/12]`: 0,5 giờ chọn app + thiết kế + đo quyền; 1 giờ viết mã + 17 test; 1,5 giờ nghiệm thu trên sandbox, trong đó khoảng 40 phút cho lỗi hộp thoại không có bridge (câu hỏi 1) và lỗi giao diện của tôi.

## Câu hỏi cho nền tảng
| # | Hiện trạng `[đo]` | Đề xuất |
|---|---|---|
| 1 | Hộp thoại mở từ **nút trên thẻ** không có `nx_origin`/`nx_ticket` ⇒ App Bridge báo `not_embedded` (G-26) | Gắn ngữ cảnh bridge cho mọi modal của app |
| 2 | Yêu cầu thẻ không có theme (G-27) ⇒ hộp thoại không bridge không biết sáng/tối | Gửi `theme` trong yêu cầu thẻ hoặc vé |
| 3 | openapi ghi `app-fields`, `app-events` chỉ nhận `api_key`; token app gọi được (G-25) | Sửa `x-auth`; ví dụ dùng khoá đầy đủ `app.{appKey}.{key}` |
| 4 | 11/11 hội thoại mẫu không gắn khách CRM | Gắn sẵn vài hội thoại mẫu với khách mẫu |

## Thiết kế màn hình
`wireframe.html` cùng thư mục: 10 hình W-01…W-10 và bảng đối chiếu ảnh sandbox. Vẽ sau khi chạy được (lệch quy trình đã định).
