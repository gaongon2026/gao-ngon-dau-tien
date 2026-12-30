# Thiết kế hệ thống ứng dụng tin tức giá gạo

Áp dụng skill **Thiết kế hệ thống & phỏng vấn kỹ thuật** (`system_design_tech_interviews`) ngày 2026-12-30.
Nguyên tắc xuyên suốt: chỉ thêm thành phần khi có số đo chứng minh điểm nghẽn, không xây kiến trúc lớn cho ứng dụng còn nhỏ.

## 1. Hiện trạng (đã kiểm tra code và bản chạy thật)

- Một file tĩnh `index.html`, chạy trên GitHub Pages và Vercel (`gao-ngon-dau-tien.vercel.app`).
- Trình duyệt của người dùng gọi Google News RSS qua hai proxy CORS công cộng (`api.allorigins.win`, `api.codetabs.com`), lấy tối đa 30 tin, hiển thị tiêu đề, nguồn, thời gian đăng.
- Neon Postgres `gao-ngon-db` (Singapore) đã gắn vào dự án Vercel nhưng ứng dụng chưa dùng tới.
- Chưa có backend, API riêng, cache, giới hạn tần suất hay giám sát.

Điểm mạnh: đơn giản, chi phí 0, không tự bịa giá, mở bài gốc để kiểm chứng.
Điểm yếu theo thứ tự nghiêm trọng:

1. **Phụ thuộc proxy công cộng**: proxy chậm, sập hoặc đổi chính sách là ứng dụng mất tin; mỗi lượt tìm của mỗi người dùng đều gọi qua proxy và Google News.
2. **Không cache**: cùng một từ khóa bị tải lại liên tục, chậm và dễ bị nguồn tin giới hạn tần suất.
3. **Không timeout**: một proxy treo có thể làm người dùng chờ vô hạn trước khi chuyển sang dự phòng.
4. **Tin trùng và chưa sắp xếp**: cùng một tin từ nhiều báo có thể lặp, thứ tự chưa chắc mới nhất trước.
5. **Chưa đo được gì**: không biết bao nhiêu người dùng, lỗi ở đâu, chậm bao nhiêu, nên chưa có căn cứ nâng cấp.

## 2. Yêu cầu và ước lượng quy mô

- Người dùng chính: nông dân, thương lái, người quan tâm giá lúa gạo miền Tây; đọc là chính, không đăng nhập, không giao dịch trên ứng dụng.
- Tỉ lệ đọc/ghi: gần như 100% đọc. Dữ liệu ghi duy nhất trong tương lai là tin và giá quan sát được hệ thống tự thu thập.
- Kịch bản quy mô để quyết định kiến trúc:
  - **Hiện tại, dưới 1.000 lượt xem/ngày**: kiến trúc tĩnh + cache phía trình duyệt là đủ.
  - **10.000 lượt xem/ngày**: cần API riêng có cache phía máy chủ để không dội tải lên Google News/proxy.
  - **100.000 lượt xem/ngày trở lên**: mới cần hàng đợi thu thập tin nền, cơ sở dữ liệu chứa tin đã chuẩn hoá, CDN cache mạnh và giám sát nghiêm túc.
- Yêu cầu phi chức năng: trang mở nhanh trên điện thoại mạng yếu, tin hiển thị kèm nguồn và thời gian, lỗi nguồn tin thì hiện liên kết dự phòng thay vì trang trắng.

## 3. Kiến trúc đích theo giai đoạn

### Giai đoạn 1 — ngay bây giờ, không tốn chi phí (đã chuẩn bị trong code)

- Cache kết quả tìm kiếm trong phiên trình duyệt 10 phút theo cặp từ khóa + khoảng thời gian.
- Timeout 8 giây cho mỗi proxy, hết giờ tự chuyển dự phòng.
- Khử tin trùng theo liên kết/tiêu đề, sắp xếp tin mới nhất trước.
- Giữ nguyên dự phòng Google News/Bing khi mọi nguồn trực tiếp đều lỗi.

### Giai đoạn 2 — API riêng bỏ proxy (Gạo chọn làm luôn ngày 2026-12-30, không chờ ngưỡng tải)

Thêm một API mỏng trên Vercel làm **API Gateway** duy nhất:

```text
GET /api/news?q=gia+gao+ST25&when=7d
→ { items: [{ title, link, source, published_at }], cached_at, stale }
```

- Máy chủ gọi Google News RSS thay trình duyệt, bỏ hẳn proxy công cộng.
- Cache phía máy chủ/CDN 10–30 phút cho mỗi cặp `q + when`; người dùng sau nhận bản cache, nguồn tin chỉ bị gọi một lần cho nhiều người.
- **Token Bucket Rate Limiter**: giới hạn theo IP, ví dụ 60 yêu cầu/phút, chống lạm dụng và bảo vệ quota nguồn tin.
- Khi nguồn tin lỗi, trả bản cache cũ kèm cờ `stale` thay vì lỗi trắng.
- Ghi nhật ký: thời gian phản hồi, tỉ lệ trúng cache, lỗi nguồn tin.

### Giai đoạn 3 — bảng giá thật trên Neon (Gạo chọn làm luôn ngày 2026-12-30)

Dùng Neon Postgres đã có, kết hợp skill **Bảng giá gạo nhiều nguồn**:

- Bảng `articles` (tiêu đề, liên kết, nguồn, thời gian đăng, từ khóa) với chỉ mục theo thời gian và nguồn.
- Bảng `price_observations` (loại lúa/gạo, vùng, đơn vị, giá, nguồn, thời gian quan sát, trạng thái kiểm chứng). Chỉ công bố giá khi 2–3 nguồn độc lập khớp trong ngưỡng, đúng quy tắc skill bảng giá.
- Việc thu thập tin/giá chạy nền theo lịch (cron) đưa vào hàng đợi đơn giản, không chạy trong yêu cầu của người dùng; mỗi lần thu thập ghi trạng thái để lỗi thì chạy lại, không trùng dữ liệu nhờ khoá duy nhất theo liên kết.
- API đọc từ cơ sở dữ liệu + cache, nhanh và ổn định kể cả khi Google News lỗi.

### Chưa cần, và dấu hiệu cho thấy đã cần

- **Load Balancing / Horizontal Scaling**: Vercel đã tự chia tải cho trang tĩnh và API; chỉ nghĩ thêm khi tự vận hành máy chủ.
- **Distributed Cache riêng (Redis)**: chỉ khi cache CDN/API không đủ, ví dụ dữ liệu cá nhân hoá theo người dùng.
- **Message Queue lớn (Kafka)**: chỉ khi lượng sự kiện thu thập vượt khả năng cron + hàng đợi đơn giản, tức hàng chục nghìn tin/giờ.
- **Database Sharding**: chỉ khi một Neon Postgres không chứa/không truy vấn nổi, tức dữ liệu hàng chục GB và truy vấn đã tối ưu chỉ mục vẫn chậm. Tin tức giá gạo khó chạm ngưỡng này trong nhiều năm.

## 4. Đánh đổi đã chọn

- **Mới nhất tuyệt đối vs ổn định**: chấp nhận tin chậm tối đa 10–30 phút do cache để đổi lấy tốc độ và không bị nguồn tin chặn. Giá gạo không đổi theo giây nên đánh đổi này đúng.
- **Đơn giản vs tự chủ**: giai đoạn 1 còn phụ thuộc proxy công cộng nhưng chi phí 0; giai đoạn 2 tự chủ bằng API riêng khi có số đo cho thấy cần.
- **Nhất quán vs sẵn sàng**: tin tức ưu tiên sẵn sàng, bản cache cũ vẫn tốt hơn trang lỗi; riêng giá công bố ở giai đoạn 3 ưu tiên nhất quán và kiểm chứng nhiều nguồn.

## 5. Vận hành và đo lường

- Đo trước khi nâng cấp: lượt xem/ngày, thời gian tải tin, tỉ lệ lỗi proxy/nguồn, tỉ lệ trúng cache.
- Ngưỡng kích hoạt giai đoạn 2: trên 1.000 lượt xem/ngày, hoặc lỗi tải tin trên 5% lượt tìm, hoặc thời gian chờ trung vị trên 3 giây.
- Ngưỡng kích hoạt giai đoạn 3: khi Gạo muốn hiển thị bảng giá thật, biểu đồ giá theo thời gian, hoặc cảnh báo giá cho người dùng.
- Mỗi lần nâng cấp ghi lại: vấn đề đo được, chi phí thêm, cách quay lui. Quay lui giai đoạn 1 chỉ là khôi phục `index.html` cũ; giai đoạn 2 quay lui bằng cách trỏ giao diện về gọi RSS trực tiếp như hiện tại.

## 6. Kiểm chứng

- Giai đoạn 1 đạt khi: tìm cùng từ khóa lần hai hiện kết quả ngay từ cache, proxy treo quá 8 giây thì tự chuyển dự phòng, không còn tin trùng, tin mới nhất đứng đầu.
- Toàn bộ thiết kế đạt khi mỗi thành phần thêm vào đều trả lời được: điểm nghẽn đo được nào nó giải quyết, chi phí bao nhiêu, quay lui thế nào.
