# Tìm tin tức giá gạo trực tuyến

Ứng dụng web tĩnh giúp tìm tin mới về giá lúa, giá gạo trong nước và giá gạo xuất khẩu.

## Tính năng

- Tìm theo từ khóa tự nhập, ví dụ `giá lúa OM5451` hoặc `giá gạo ST25`.
- Lọc tin trong 24 giờ, 7 ngày hoặc 30 ngày qua.
- Gợi ý nhanh các chủ đề giá gạo, giá lúa và thị trường lúa gạo đồng bằng sông Cửu Long.
- Hiển thị tiêu đề, nguồn báo và thời gian đăng, bấm để mở bài gốc.
- Nếu không tải trực tiếp được danh sách tin, ứng dụng đưa liên kết dự phòng tới Google News, Bing News và tìm kiếm web.
- Kết quả tìm kiếm được lưu đệm 10 phút trong phiên trình duyệt, mỗi lần gọi API có giới hạn chờ 8 giây, tin trùng bị loại và tin mới nhất hiển thị trước.
- Tin được lấy qua API riêng `GET /api/news?q=...&when=1d|7d|30d` chạy trên Vercel: máy chủ gọi Google News RSS thay trình duyệt (không qua proxy công cộng), lưu đệm 15 phút, giới hạn 60 yêu cầu/phút cho mỗi địa chỉ IP, nguồn tin lỗi thì trả bản lưu cũ. Bản GitHub Pages gọi sang API của bản Vercel.
- Bảng giá nông sản đã kiểm chứng qua `GET /api/prices` (lúa gạo, cà phê, hồ tiêu, sầu riêng, cao su): quan sát giá lưu trong Neon Postgres, dữ liệu hạt giống đã duyệt ở `data/seed-observations.json` được đồng bộ vào cơ sở dữ liệu. Chỉ công bố giá khi ít nhất 2 nguồn độc lập, cùng loại/đơn vị/khu vực, quan sát trong vòng 3 ngày, chênh không quá 5% và khoảng giá giao nhau; nguồn chênh nhau hoặc mới có một nguồn thì ghi "đang kiểm chứng", không công bố giá.

Thiết kế hệ thống và lộ trình mở rộng theo giai đoạn nằm ở [ARCHITECTURE.md](ARCHITECTURE.md).

Nguồn tin lấy từ Google News RSS. Ứng dụng không tự bịa giá, hãy mở bài gốc để kiểm chứng giá và ngày đăng trước khi mua bán.

## Chạy thử

Mở trực tiếp `index.html` trong trình duyệt, hoặc chạy máy chủ tĩnh:

```bash
python3 -m http.server 8000
```

Rồi mở http://localhost:8000

## Đưa lên GitHub Pages

Trong repo, vào **Settings → Pages**, chọn nhánh `main` và thư mục gốc `/`, rồi lưu. GitHub sẽ cấp địa chỉ trang web công khai cho ứng dụng.
