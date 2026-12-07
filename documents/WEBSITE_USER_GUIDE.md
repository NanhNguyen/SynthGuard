# Giới thiệu & Hướng dẫn sử dụng Website SynthGuard Run Explorer

> Tài liệu dành cho thành viên nhóm, người hướng dẫn và người xem demo. Tài liệu tập trung hoàn toàn vào **công dụng của website**, **ý nghĩa từng màn hình** và **cách đọc kết quả** dưới góc độ người dùng — không đi sâu vào kỹ thuật lập trình.

---

## 1. Website này dùng để làm gì?

Khi xây dựng hệ thống phát hiện xâm nhập mạng (IDS), các loại tấn công hiếm (như **Worms**, **Shellcode**, **Backdoor**, **Analysis**) thường có rất ít dữ liệu mẫu để huấn luyện. Một giải pháp phổ biến là tạo thêm dữ liệu tổng hợp (synthetic data). Tuy nhiên, nếu tạo dữ liệu không kiểm soát sẽ gặp hai rủi ro:
- **Rủi ro rò rỉ riêng tư**: dữ liệu mới vô tình sao chép quá giống dữ liệu gốc.
- **Thiếu hiệu quả thực tế**: lọc quá gắt để giữ an toàn khiến không đủ số lượng mẫu cần thiết, làm giảm khả năng nhận diện tấn công.

**SynthGuard Run Explorer** là website giúp bạn **trực quan hóa và kiểm chứng toàn bộ quy trình xử lý đó trong một lần chạy thử**: từ lúc đặt mục tiêu số lượng mẫu, lọc các bản ghi có rủi ro cao, đối chiếu với các cách làm khác, cho tới khi đánh giá mức độ an toàn, độ hữu ích và xuất báo cáo tổng kết.

> **Lưu ý khi đọc số liệu:** Các con số hiển thị trên website được tạo ra để minh họa cách quy trình hoạt động và sự đánh đổi giữa an toàn – hiệu quả. Đây không phải kết quả thí nghiệm thực tế nên không dùng để trích dẫn vào báo cáo khoa học.

---

## 2. Giao diện chung của website

Dù bạn đang ở màn hình nào, website luôn giữ bố cục thống nhất:
- **Thanh trên cùng**: Hiển thị tên **SynthGuard Run Explorer**, mã lần chạy đang mở (`Active run`) và nút chuyển đổi giao diện **Sáng / Tối** (`Light` / `Dark`) ở góc phải.
- **Menu bên trái**: Gồm 8 mục tương ứng với 8 màn hình theo đúng thứ tự của một quy trình. Khi mới vào web (chưa chọn hoặc chưa chạy thử nghiệm nào), 7 mục phía dưới sẽ tạm khóa để tránh bấm nhầm khi chưa có dữ liệu.

---

## 3. Các khái niệm chính xuất hiện trên web

Để đọc hiểu nhanh mọi bảng biểu trên website, bạn chỉ cần nắm 5 khái niệm ngắn gọn sau:

1. **Ngưỡng rủi ro (`tau`)**: Mức rủi ro riêng tư tối đa được phép chấp nhận (từ `0.00` đến `1.00`).
   - `tau` càng **nhỏ** → kiểm duyệt càng **khắt khe** (an toàn hơn nhưng dễ bị loại nhiều mẫu).
   - `tau` càng **lớn** → kiểm duyệt càng **thoáng** (dễ đủ số lượng nhưng rủi ro cao hơn).
2. **Số lần thử tối đa (`max_attempts`)**: Mỗi vị trí cần tạo (`slot`) được phép sinh lại tối đa bao nhiêu lần nếu lần trước vượt ngưỡng `tau`. Hết lượt mà vẫn vượt ngưỡng thì vị trí đó bị loại (`Dropped`).
3. **Đủ chỉ tiêu (`Complete`) vs Thiếu chỉ tiêu (`Underfilled`)**: Nếu tất cả các lớp đều lấy đủ số mẫu mong muốn thì kết quả là `Complete`. Nếu một hoặc nhiều lớp bị loại quá nhiều dẫn đến thiếu mẫu, trạng thái sẽ báo `Underfilled`.
4. **Ba phần dữ liệu gốc (`D_G`, `D_S`, `D_H`) và Tập kiểm tra (`IDS_TEST`)**:
   - `D_G`: phần dữ liệu dùng để học cách tạo dữ liệu mới.
   - `D_S`: phần dữ liệu dùng để chấm điểm rủi ro trước khi quyết định có phát hành bản ghi mới hay không.
   - `D_H`: phần dữ liệu được **niêm phong** (không ai trên web xem được nội dung), chỉ dùng ở bước kiểm toán độc lập cuối cùng để đo xem dữ liệu mới có làm lộ thông tin gốc hay không.
   - `IDS_TEST`: bộ đề thi chuẩn giữ nguyên từ đầu đến cuối để chấm điểm khả năng phát hiện tấn công.
5. **Ba chế độ đánh giá mô hình (`TRTR`, `TSTR`, `Augmented`)**:
   - **Real only (TRTR)**: chỉ dùng dữ liệu thật — làm mốc chuẩn để so sánh.
   - **Synthetic only (TSTR)**: chỉ dùng dữ liệu tổng hợp mới sinh để kiểm tra xem dữ liệu sinh ra có tự đứng vững được không.
   - **Augmented (SynthGuard)**: gộp dữ liệu thật + dữ liệu tổng hợp đã lọc để xem có giúp hệ thống phát hiện tấn công tốt hơn bản gốc không.

---

## 4. Giải thích chi tiết từng màn hình (theo đúng thứ tự sử dụng)

### Màn hình 1: **Launcher** — Thiết lập và bắt đầu một lần chạy
Đây là trang chủ để bạn cấu hình một thử nghiệm mới hoặc mở lại các lần chạy trước đó.

- **Bạn có thể làm gì ở đây?**
  - **Chọn nhanh kịch bản mẫu (Presets)**:
    - *Typical run*: Kịch bản tiêu chuẩn, cân bằng giữa an toàn và số lượng.
    - *Underfilled rare class*: Kịch bản siết chặt ngưỡng an toàn (`tau` thấp) khiến lớp rất hiếm là `Worms` bị thiếu chỉ tiêu.
    - *High threshold*: Kịch bản nới lỏng ngưỡng (`tau` cao), dễ đủ chỉ tiêu nhưng rủi ro trung bình cao hơn.
  - **Tự điều chỉnh thông số**: Chọn bộ sinh (`CTGAN` hoặc `TVAE`), nhập số lượng mẫu mong muốn cho 4 loại tấn công (`Analysis`, `Backdoor`, `Shellcode`, `Worms`), kéo thanh `tau`, chỉnh số lần thử lại `max_attempts`, `seed` (để chạy lại đúng kết quả y hệt) và tốc độ chạy minh họa (`Demo speed`: chọn `0` nếu muốn xong ngay lập tức, chọn `1` nếu muốn xem chạy từng bước).
  - **Xem trước cấu hình**: Cột bên phải hiển thị bảng cấu hình tóm tắt và câu lệnh tương ứng.
  - **Bấm `Start run`**: Bắt đầu chạy và tự động chuyển sang màn hình theo dõi tiến trình.
  - **Xem lại lịch sử (`Recent runs`)**: Bảng bên dưới liệt kê các lần chạy đã thực hiện kèm trạng thái `Complete` / `Underfilled`; bấm vào mã bất kỳ để xem lại kết quả.

---

### Màn hình 2: **Run timeline** — Theo dõi tiến trình chạy từng bước
Ngay sau khi bấm **Start run**, bạn sẽ thấy quy trình 12 bước chạy tuần tự từ kiểm tra cấu hình, chia dữ liệu, sinh và lọc mẫu, tạo đối chứng, kiểm toán cho tới khi xuất báo cáo.

- **Bạn nhìn thấy gì ở đây?**
  - **Thanh tiến độ & thẻ tóm tắt**: Cho biết đã xong bao nhiêu phần trăm và tóm tắt cấu hình của lần chạy.
  - **Dòng thời gian dọc**: Từng bước hiển thị trạng thái rõ ràng (`Pending` – đang chờ, `Running` – đang chạy, `Completed` – đã xong) cùng các tệp kết quả vừa được tạo ra ở bước đó.
  - **Bảng nhật ký chạy (Pipeline log)**: Hiển thị chi tiết những gì đang diễn ra, bao gồm cả các mẫu thật trong vòng lặp sinh–lọc (mẫu nào được nhận, mẫu nào phải thử lại, mẫu nào bị loại).
  - **Nút `View scorecard`**: Sáng lên khi tất cả các bước hoàn tất để bạn đi thẳng tới báo cáo tổng kết.

---

### Màn hình 3: **Data and splits** — Kiểm tra cách chia dữ liệu đầu vào
Màn hình này chứng minh dữ liệu ban đầu được chia tách rạch ròi trước khi sinh dữ liệu mới, đảm bảo tính công bằng khi kiểm toán.

- **Bạn nhìn thấy gì ở đây?**
  - **Kiểm tra trùng lặp**: Khẳng định **0 bản ghi trùng lặp** giữa 3 tập `D_G`, `D_S` và `D_H`.
  - **Số lượng tập `IDS_TEST`**: Hiển thị tách riêng để cho thấy tập kiểm tra cuối cùng hoàn toàn không bị đụng vào.
  - **Biểu đồ cột chồng & bảng số lượng**: So sánh tỷ lệ `D_G`, `D_S`, `D_H` của từng loại tấn công. Phần `D_H` được đánh dấu ổ khóa và gạch chéo để biểu thị đã bị niêm phong.
  - **Nhật ký truy cập `D_H`**: Ghi nhận rõ ràng chỉ duy nhất bước kiểm toán riêng tư (`privacy_audit`) được phép đánh giá trên `D_H` và không có bản ghi thô nào bị lộ ra ngoài.

---

### Màn hình 4: **Generate, score, release** — Trọng tâm lọc rủi ro & thử nghiệm "What-if"
Đây là màn hình quan trọng nhất để hiểu cơ chế hoạt động cốt lõi của SynthGuard: **lọc bỏ rủi ro thay vì phát hành ồ ạt**.

- **Bạn có thể xem và thao tác gì?**
  - **Các thẻ tóm tắt & cảnh báo thiếu chỉ tiêu**: Hiển thị số mẫu mục tiêu (`Target N'`), số mẫu được chấp nhận (`Accepted`), số vị trí bị loại (`Dropped slots`), số lần phải sinh lại (`Regenerated attempts`) và trạng thái chung. Nếu bị `Underfilled`, hộp cảnh báo màu vàng ở trên cùng sẽ chỉ rõ lớp nào đang bị thiếu.
  - **Thanh trượt thử nghiệm `What-if tau`**: Cho phép bạn kéo thử ngưỡng `tau` sang mức khác để xem ngay lập tức: *nếu đổi ngưỡng an toàn thì sẽ nhận được bao nhiêu mẫu, loại bao nhiêu mẫu, và biểu đồ phân bố rủi ro thay đổi thế nào*. Kết quả này chỉ để tham khảo và **không ghi đè** lên lần chạy gốc; bạn có thể bấm **Reset to run value** bất kỳ lúc nào.
  - **Bảng kết quả từng lớp**: Cho biết tỷ lệ lấp đầy (`Fill rate`) của từng loại tấn công và đánh dấu rõ những lớp bị thiếu chỉ tiêu.
  - **Lưới trạng thái từng vị trí (Slot grid)**: Mỗi ô vuông là một vị trí cần sinh của lần chạy gốc (xanh = đạt, đỏ = bị loại). Di chuột vào ô bất kỳ để xem vị trí đó đã phải thử mấy lần và điểm rủi ro mỗi lần là bao nhiêu.
  - **Bảng nhật ký chi tiết (`attempt_log`)**: Cho phép lọc riêng từng loại tấn công (ví dụ chỉ xem `Worms`) và từng loại quyết định (`ACCEPTED`, `REGENERATED`, `DROPPED`) để truy vết tận gốc lý do một bản ghi bị loại.

---

### Màn hình 5: **Baselines** — So sánh với các phương pháp đối chứng
Để đánh giá xem SynthGuard có thực sự tốt hơn cách làm đơn giản hay không, màn hình này đặt SynthGuard cạnh các phương pháp đối chứng khác.

- **Bạn nhìn thấy gì ở đây?**
  - **Danh sách các phương pháp đối chứng**: Lấy mẫu đều từ dữ liệu gốc (`Uniform subsampling`), thêm nhiễu ngẫu nhiên (`Noise-based control`), và phương pháp bảo mật vi phân (`DP` — được ghi rõ là *Not implemented* vì chưa triển khai ở phiên bản này).
  - **Bảng đối chiếu kích thước (Size-matching)**: Chứng minh tất cả các phương pháp đối chứng đều được cắt về **đúng bằng số lượng mẫu thực tế SynthGuard phát hành** (kể cả khi SynthGuard bị thiếu chỉ tiêu) để phép so sánh luôn công bằng.
  - **Xem trước dữ liệu mẫu**: Cho xem 10 dòng đầu tiên của từng tập đối chứng.

---

### Màn hình 6: **Audit and utility** — Đánh giá độ an toàn & hiệu quả nhận diện tấn công
Đây là màn hình trả lời hai câu hỏi lớn nhất của người dùng: **"Dữ liệu sinh ra có an toàn không?"** và **"Dùng nó có giúp nhận diện tấn công tốt hơn không?"**.

- **Phần 1 — Kiểm toán riêng tư (`D_H`)**:
  - Luôn hiển thị thông điệp giới hạn quan trọng: *"Rủi ro được đo bằng thực nghiệm chứ không phải bảo chứng tuyệt đối; điểm số thấp nghĩa là các cuộc tấn công thử nghiệm đã thất bại, không đồng nghĩa dữ liệu hoàn toàn vô danh."*
  - Bảng và biểu đồ sai số cho thấy khả năng kẻ tấn công đoán trúng dữ liệu gốc ở mức sai báo động 1% và 5%, kèm khoảng tin cậy 95%. Lớp `Worms` được gắn nhãn **Stress test** vì có rất ít mẫu kiểm chứng (`26` mẫu) nên biên độ dao động rộng hơn hẳn các lớp khác.
- **Phần 2 — Hiệu quả phát hiện tấn công (IDS Utility)**:
  - Có hộp **How to read this** giải thích ngắn gọn cách đọc `TRTR`, `TSTR` và `Augmented`.
  - Biểu đồ cột và bảng so sánh điểm tổng hợp (`Macro-F1`, `Rare-class PR-AUC`) và tỷ lệ phát hiện đúng từng loại tấn công. Bạn có thể thấy rõ sự đánh đổi thực tế: khi lớp `Worms` bị thiếu mẫu quá nhiều ở kịch bản siết chặt, việc gộp thêm dữ liệu tổng hợp thậm chí có thể làm giảm khả năng nhận diện `Worms` so với chỉ dùng dữ liệu thật.
- **Phần 3 — Độ trung thực dữ liệu (Fidelity)**:
  - 3 thẻ chỉ số giải thích dễ hiểu: dữ liệu mới có giống phân bố gốc không, có giữ được mối liên hệ giữa các thuộc tính không, và khoảng cách tới bản ghi thật gần nhất có đủ xa để tránh sao chép hay không.

---

### Màn hình 7: **Scorecard** — Báo cáo tổng kết & Tải về
Màn hình này gom toàn bộ kết quả của lần chạy thành một bản báo cáo hoàn chỉnh, dễ đọc và dễ chia sẻ trong nhóm.

- **Bạn có thể làm gì ở đây?**
  - **Đọc nhanh 3 phát hiện chính (Key findings)**: Tóm tắt trung lập về tình trạng lấp đầy, kết quả kiểm toán riêng tư và sự thay đổi hiệu quả nhận diện tấn công.
  - **Di chuyển nhanh qua Mục lục bên trái**: Báo cáo được sắp xếp gọn theo 7 phần từ tổng quan cấu hình, phân bố rủi ro, riêng tư, độ hữu ích, độ trung thực, đối chứng đến các giới hạn cần lưu ý.
  - **Tải báo cáo về máy**: Bấm **Download scorecard.md** (báo cáo dạng văn bản/bảng dễ đọc) hoặc **Download metrics.json** (bộ số liệu đầy đủ).

---

### Màn hình 8: **Artifacts** — Kho tệp kết quả & Sơ đồ đường đi dữ liệu
Màn hình này dành cho người muốn kiểm tra từng tệp cụ thể mà quy trình đã tạo ra.

- **Bạn có thể làm gì ở đây?**
  - **Nhìn sơ đồ tổng thể (M0 → M8) ở phía trên**: Khi bạn bấm chọn bất kỳ tệp nào ở danh sách bên trái, sơ đồ sẽ tự động làm nổi bật **bước nào đã tạo ra tệp đó** và **những bước nào dùng đến nó**.
  - **Xem trước & tải từng tệp**: Danh sách bên trái hiển thị toàn bộ các tệp của lần chạy kèm trạng thái sẵn sàng. Bên phải cho xem thông tin tóm tắt, mã kiểm tra toàn vẹn, nội dung xem trước (dạng bảng hoặc văn bản) và nút **Download** riêng cho tệp đó.

---

## 5. Gợi ý 3 bước trải nghiệm nhanh cho người mới

Nếu bạn lần đầu mở website và muốn hiểu hết công dụng chỉ trong vài phút, hãy thử theo thứ tự sau:
1. Tại **Launcher**, chọn preset **Underfilled rare class** rồi đặt **Demo speed = `0`** và bấm **Start run**.
2. Vào **Generate, score, release**, quan sát cảnh báo `Worms` bị thiếu mẫu, sau đó kéo thanh trượt **What-if `tau`** lên khoảng `0.65` rồi kéo xuống `0.25` để thấy trực tiếp ngưỡng an toàn quyết định số lượng mẫu được giữ lại như thế nào.
3. Mở **Audit and utility** để xem tác động của việc thiếu mẫu `Worms` lên khả năng phát hiện tấn công, cuối cùng sang **Scorecard** để xem báo cáo tổng hợp và tải file kết quả.
