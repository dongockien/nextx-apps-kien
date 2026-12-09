# Nghiệm thu — App 04 · Đơn bán từ Google Sheet

Bảng nghiệm thu theo Phụ lục D của plan. Đo ngày 09/12/2026 trên công ty thử. Repo công khai nên ảnh không để ở đây; ảnh đính kèm trên công cụ task.

| Nhóm | Mục | Trạng thái | Bằng chứng |
|---|---|---|---|
| Ý tưởng | Kiểm không trùng lõi | Đạt | `../docs/bao-cao.md` mục Bài toán |
| An toàn | Bảng quyền ↔ lời gọi | Đạt | Mục 1 |
| An toàn | Không vé / vé sai ⇒ 401 | Đạt | Test tự động |
| An toàn | Hai công ty không thấy dữ liệu của nhau | Đạt | Test tự động (thẻ, xoá dữ liệu) |
| An toàn | Không lưu tên / SĐT / địa chỉ khách | Đạt | Test tự động |
| An toàn | Lịch sử mã không có bí mật | Đạt | Mục 2 |
| Kỹ thuật | `nextx app check` | Đạt, 3 cảnh báo (0 ảnh; chưa đủ 20 lượt gọi thẻ) | `../docs/bao-cao.md` |
| Kỹ thuật | Chạy lại không tạo đơn thứ hai | Đạt | Test + sandbox |
| Kỹ thuật | Đang gõ dở không tạo đơn | Đạt | Test |
| Kỹ thuật | Test | Đạt | 105/105 (25 test App 04, gồm kiểm cú pháp script của trang) |
| Trải nghiệm | Wireframe vẽ **trước** mã, 4 trạng thái, điện thoại | Đạt | `../docs/wireframe.html` |
| Trải nghiệm | Ảnh sandbox đặt cạnh wireframe | Một phần | Mục 3 |
| Trải nghiệm | Khổ 360 px | Đạt (trình duyệt máy, khung 360 px) | Bảng thành danh sách thẻ, nút rộng hết màn |
| Trải nghiệm | Theo theme sáng/tối của NextX | Lệch do nền tảng | NextX tối nhưng bridge trả `theme: "light"` `[đo 15:04]`; app làm đúng theo giá trị nhận được ⇒ góp ý G-32 |
| Câu nghiệm thu | Thêm dòng ⇒ đơn trong 5 phút | Đạt | ~1,5 phút (SO00002, SO00003) |
| Câu nghiệm thu | Chạy lại không trùng | Đạt | Đọc lại nhiều lần, vẫn 2 đơn |
| Vòng đời | Gỡ app ⇒ xoá dữ liệu công ty đó | Đạt (test) | Test tự động; gỡ trên sandbox: không áp dụng (giai đoạn này) |
| Vòng đời | Video 2 phút | Không áp dụng (giai đoạn này) | Ảnh nghiệm thu đủ thay thế |

## 1. Quyền ↔ lời gọi
| Quyền | Dùng ở | Nếu thiếu |
|---|---|---|
| `sales.orders.create` | `POST /sales/open/orders`, `GET /sales/open/sources` | Không tạo được đơn |
| `sales.orders.view` | Thẻ `sales.order.sidebar` | Thẻ không hiện |
| `sales.products.view` | `GET /sales/open/products?search=` khi bấm Kiểm | Không báo trước mã hàng sai (đơn vẫn bị NextX từ chối đúng câu) |

Dịch vụ ngoài: Google Sheets API, **chỉ đọc**, chỉ những Sheet khách tự chia sẻ cho email tài khoản dịch vụ của app.

## 2. Quét bí mật
Tìm trong mã sắp gộp: `private_key`, `BEGIN PRIVATE KEY`, `whsec_`, App Secret: không có giá trị thật. Khoá RSA trong test sinh ngẫu nhiên lúc chạy. Khoá tài khoản dịch vụ nằm ngoài repo.

## 3. Ảnh ↔ wireframe
| Màn | Ảnh | Khớp? |
|---|---|---|
| W-02 Cài đặt | Có (14:52, 15:04) | Khớp. Nền sáng do G-32 |
| W-02 Kết quả kiểm | Có (14:52) | Khớp số và câu lỗi |
| W-03 Trang kết quả | Có (14:59) | Khớp; nút "Cài đặt" để quay lại |

Bảng đầy đủ: cuối `../docs/wireframe.html`.
| W-05 Thẻ trên đơn | Có (15:06): đơn SO00003 có 2 mặt hàng, Mã đơn web `gs:DH-002`, ghi chú đúng | **Thẻ không hiện**: màn đơn mở trong danh sách, không có cột phải ⇒ góp ý G-33 |
| W-06 Điện thoại | Ảnh máy, khung 360 px | Khớp bố cục |
