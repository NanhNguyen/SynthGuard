# Hướng dẫn toàn diện về Website SynthGuard Run Explorer

Tài liệu này giải thích chi tiết mục đích, kiến trúc, luồng dữ liệu, từng trang giao diện, API backend và cách hoạt động bên trong của website **SynthGuard Run Explorer** để người mới có thể hiểu và sử dụng toàn bộ hệ thống.

---

## 1. Website này là gì?

**SynthGuard Run Explorer** là giao diện web giúp theo dõi trực quan một lần chạy thử nghiệm (experiment run) của pipeline **SynthGuard** — hệ thống tạo dữ liệu tổng hợp (synthetic data) cho các lớp tấn công hiếm trên tập **UNSW-NB15** (`Analysis`, `Backdoor`, `Shellcode`, `Worms`), kiểm soát rủi ro rò rỉ riêng tư theo ngưỡng `tau`, so sánh với các phương pháp baseline, đánh giá quyền riêng tư / độ hữu ích cho IDS và xuất báo cáo tổng hợp (`scorecard.md`, `metrics.json`).

**Điểm quan trọng về dữ liệu:**
- Toàn bộ logic pipeline (chia tập rời nhau `D_G`, `D_S`, `D_H`; vòng lặp sinh–chấm điểm–quyết định; cắt baseline cùng kích thước; kiểm toán `D_H` niêm phong; tính toán các chỉ số) chạy thực sự bằng bộ mô phỏng xác định (deterministic) dựa trên `SeedSequence` của NumPy ở backend.
- Các con số được tạo ra từ cấu hình và `seed` để minh họa luồng dữ liệu và sự đánh đổi giữa riêng tư – độ hữu ích, **không phải** kết quả huấn luyện mô hình thực tế và không dùng để trích dẫn làm bằng chứng thực nghiệm.
- Mọi dữ liệu hiển thị trên web đều lấy trực tiếp từ API backend; frontend không tự tính toán hay hardcode số liệu.

---

## 2. Kiến trúc tổng thể (Frontend – Backend – Artifacts)

```text
Người dùng (Browser - http://localhost:5173)
   │
   ▼  React 18 + TypeScript + Vite + TanStack Query + Recharts + Tailwind CSS
[Frontend: frontend/src/]
   │
   ▼  REST API (JSON / File download) -> http://localhost:8000
[Backend: FastAPI - backend/app/main.py & api/routes.py]
   │
   ▼  Pipeline Engine (M0 -> M8) - backend/app/core/
[Lưu trữ mỗi run: backend/runs/run_YYYYMMDD_HHMMSS_xxxx/]
```

### Nguyên tắc thiết kế cốt lõi
1. **Một nguồn dữ liệu duy nhất**: Backend (`backend/app/core`) tính và ghi toàn bộ artifact khi tạo run. Frontend chỉ gọi API và hiển thị.
2. **Tính tất định (Deterministic)**: Cùng một `RunConfig` và `seed` luôn cho ra kết quả giống hệt nhau nhờ tách 5 luồng `numpy.random.Generator` độc lập (`split`, `generate`, `risk`, `baselines`, `metrics`).
3. **Bảo vệ tập giữ lại niêm phong (`D_H`)**: Nội dung bản ghi `D_H` không bao giờ được trả qua API hay hiển thị trên web. Giao diện chỉ hiển thị số lượng bản ghi và nhật ký truy cập (`dh_access_log` chỉ có giai đoạn `privacy_audit`).
4. **Trạng thái tiến trình theo thời gian thực (`demo_speed`)**: Toàn bộ artifact được tính ngay khi `POST /runs`, nhưng API dựa vào lịch trình thời gian (`stage_schedule` tỷ lệ theo `demo_speed`) để trả trạng thái `pending` / `running` / `completed`. Nếu người dùng mở trang hoặc tải artifact trước khi bước tạo ra nó hoàn tất, backend trả HTTP `409` và frontend hiển thị thông báo **"Not ready yet"** rồi tự kiểm tra lại. Đặt `demo_speed = 0` để hoàn tất tức thì.

---

## 3. Cách website hoạt động (Luồng vận hành từ đầu đến cuối)

Khi người dùng mở website và chạy một thử nghiệm, hệ thống hoạt động theo 5 pha liên tiếp như sau:

### Pha 1: Khởi động & tải cấu hình mặc định (`/`)
1. Khi mở `http://localhost:5173`, React nạp `QueryClientProvider` và `Layout`. Lúc này chưa có `run_id` trên URL nên 7 mục con trong Sidebar bị khóa.
2. Trang **Launcher** tự động gọi đồng thời `GET /presets` (lấy 3 cấu hình mẫu từ backend) và `GET /runs` (lấy danh sách các run cũ đã lưu trong `backend/runs/`).
3. Người dùng chọn một preset (hoặc tự chỉnh `generator`, `quotas`, `tau`, `max_attempts`, `seed`, `baselines`, `demo_speed`). Mỗi thay đổi trên form chỉ cập nhật state cục bộ và dựng lại bản xem trước `config.yaml` ngay lập tức.

### Pha 2: Khởi tạo một Run mới (`POST /runs`)
1. Khi bấm **Start run**, frontend gửi `RunConfig` lên `POST /runs`.
2. Nếu dữ liệu sai quy tắc (ví dụ `tau` ngoài `[0, 1]` hoặc `max_attempts` ngoài `[1, 10]`), FastAPI/Pydantic trả về HTTP `422` và frontend hiển thị lỗi ngay dưới từng ô nhập.
3. Nếu hợp lệ, backend chạy tuần tự toàn bộ engine `M0 → M8` trong `create_run()`:
   - Tách 5 luồng RNG độc lập từ `seed` (`split`, `generate`, `risk`, `baselines`, `metrics`).
   - Chia `D_G` / `D_S` / `D_H`, chạy vòng lặp slot-level với `tau` và `max_attempts`, tạo baselines cùng kích thước thực tế đã phát hành, tính `privacy_metrics` / `utility_metrics`, xuất `scorecard.md` và tính SHA-256 cho mọi file.
   - Ghi toàn bộ file vào thư mục `backend/runs/run_YYYYMMDD_HHMMSS_xxxx/`, kèm lịch trình `stage_schedule` (tính theo `demo_speed`) trong `manifest.json`.
4. Backend trả về `{ "run_id": "..." }` và frontend lập tức chuyển hướng sang `/runs/:id`.

### Pha 3: Theo dõi tiến trình trực tiếp & cơ chế cổng `409` (`/runs/:id`)
1. Khi URL đổi sang `/runs/:id`, `Layout` đọc `id` từ URL và mở khóa toàn bộ 7 trang phân tích trong Sidebar.
2. Trang **Pipeline timeline** gọi `GET /runs/{id}/status` mỗi `1 giây` (TanStack Query `refetchInterval`). Backend tính thời gian đã trôi qua (`now - created_at`) so với `stage_schedule`:
   - Nếu `demo_speed = 0`: mọi bước trả về `completed` ngay lập tức.
   - Nếu `demo_speed > 0`: từng bước chuyển dần từ `pending` → `running` → `completed` và trả ra log CLI tương ứng. Khi tất cả đạt `completed`, frontend tự động dừng polling.
3. Nếu người dùng bấm sang các trang sau (ví dụ `/data`, `/release`, `/evaluation`, `/scorecard`) trong khi bước tạo ra artifact tương ứng chưa `completed`, API sẽ trả về **HTTP `409`** (`"Artifact ... is not available yet"`). Frontend bắt mã `409`, hiển thị màn hình **"Not ready yet"** và tự thử lại mỗi `1.5 giây` cho tới khi sẵn sàng.

### Pha 4: Tương tác What-if & Kiểm tra dữ liệu (`/data`, `/release`, `/baselines`, `/evaluation`)
- **Data & Splits (`/data`)**: Tải `split_manifest.json`, vẽ biểu đồ cột chồng `D_G` / `D_S` / `D_H` (khóa niêm phong) và bảng log truy cập `D_H` (chỉ có `privacy_audit`).
- **Release & What-if (`/release`)**: Tải toàn bộ slot đã lưu từ `attempt_log.parquet` để vẽ lưới ô vuông và bảng phân trang. Khi người dùng kéo thanh trượt **What-if `tau`**, frontend chờ `250 ms` (debounce) rồi gọi `GET /runs/{id}/whatif?tau=...`. Backend chạy lại vòng lặp lọc rủi ro trong bộ nhớ (**không ghi đè file**) và trả về histogram 20 bin + số liệu mới để giao diện cập nhật mượt mà (nhờ `keepPreviousData`).
- **Baselines & Evaluation (`/baselines`, `/evaluation`)**: Đọc `baseline_manifest.json`, `privacy_metrics.json`, `utility_metrics.json` và hiển thị đối chiếu kích thước, khoảng tin cậy 95%, TRTR vs TSTR vs Augmented và chỉ số fidelity.

### Pha 5: Tổng hợp báo cáo & Duyệt artifact (`/scorecard`, `/artifacts`)
- **Scorecard (`/scorecard`)**: Gọi `GET /runs/{id}/scorecard`, dùng `IntersectionObserver` để làm nổi bật mục lục bên trái khi cuộn trang, và cho phép tải trực tiếp `scorecard.md` hoặc `metrics.json` qua `/download`.
- **Artifacts (`/artifacts`)**: Gọi `GET /dataflow` để vẽ sơ đồ `M0–M8` và `GET /runs/{id}/artifacts` để liệt kê tệp. Chọn một tệp sẽ làm nổi bật đường đi `Producer → Consumers` trên sơ đồ và gọi API xem trước 25 dòng đầu (hoặc JSON/text) kèm mã SHA-256.

---

## 4. Các module trong pipeline (M0 – M8)

Hệ thống chia thành 9 module theo sơ đồ kiến trúc:

| Module | Tên gọi | Vai trò chính | Artifact đầu ra |
|---|---|---|---|
| **M0** | Orchestration | Kiểm tra cấu hình, cấp `run_id` và `seed`, kiểm tra SHA-256, lưu metadata | `config.yaml`, `manifest.json` |
| **M1** | Data preparation and splitting | Chia từng lớp thành `D_G` (60%), `D_H` (20% niêm phong), `D_S` (còn lại); giữ nguyên `IDS_TEST` | `split_manifest.json` |
| **M2** | Synthetic generation | Huấn luyện bộ sinh giả lập (`CTGAN` hoặc `TVAE`) trên `D_G` và sinh ứng viên | `candidate_pool.parquet` |
| **M3** | Per-record risk scoring | Chấm điểm rủi ro riêng tư cho từng ứng viên dựa trên tập hiệu chỉnh `D_S` | `candidate_risk.parquet` |
| **M4** | Release policy | Áp dụng ngưỡng `tau` và số lần thử tối đa `max_attempts` để `ACCEPTED`, `REGENERATED` hoặc `DROPPED` | `released.parquet`, `released_risk.parquet`, `attempt_log.parquet` |
| **M5** | Baseline controls | Tạo baseline đối chứng được cắt về **đúng số lượng bản ghi thực tế đã phát hành** | `baseline_<method>.parquet`, `baseline_manifest.json` |
| **M6** | Independent privacy audit | Kiểm toán rủi ro riêng tư thực nghiệm trên tập niêm phong `D_H` | `privacy_metrics.json` |
| **M7** | IDS utility and fidelity | Đánh giá hiệu quả phát hiện xâm nhập (TRTR, TSTR, Augmented, Baselines) và độ trung thực dữ liệu | `utility_metrics.json` |
| **M8** | Reporting and scorecard | Tổng hợp chỉ số và xuất báo cáo Markdown | `metrics.json`, `scorecard.md` |

---

## 5. Khung giao diện chung (`Layout`)

File: `frontend/src/components/Layout.tsx`

Mọi trang đều dùng chung bộ khung gồm:
- **Thanh tiêu đề trên cùng (Top bar)**: Logo SynthGuard, tên **Run Explorer**, huy hiệu `Active run` (khi đang xem một run) và nút chuyển đổi giao diện sáng / tối (**Light / Dark mode**, lưu vào `localStorage`).
- **Thanh điều hướng bên trái (Sidebar)**: Gồm 8 mục tương ứng 8 trang. Trên màn hình nhỏ (`< 1024px`, ví dụ điện thoại 390px), sidebar thu gọn thành menu trượt (drawer). Các mục cần `run_id` sẽ bị khóa (disabled) cho tới khi người dùng chọn hoặc chạy một run.
- **Hệ thống phông chữ & ký hiệu**: Dùng `IBM Plex Sans` cho văn bản, `IBM Plex Mono` cho ID, hash SHA-256, seed và tên file; số liệu trong bảng dùng `tabular-nums` căn phải; trạng thái luôn đi kèm cả **icon + chữ** (không bao giờ chỉ dùng màu sắc).

---

## 6. Giải thích chi tiết 8 trang của website

### Trang 1: Run launcher (`/`)
File: `frontend/src/pages/LauncherPage.tsx`

Đây là trang khởi đầu để cấu hình và chạy một thử nghiệm mới:
- **3 Preset cấu hình sẵn** (lấy từ `GET /presets`):
  - **Typical run**: Cấu hình mặc định (`CTGAN`, `Analysis: 300`, `Backdoor: 300`, `Shellcode: 300`, `Worms: 100` -> `N' = 1,000`, `tau = 0.42`, `max_attempts = 5`, `seed = 42`).
  - **Underfilled rare class**: Ngưỡng chặt hơn (`tau = 0.32`, `max_attempts = 3`, `Worms: 150`) khiến lớp hiếm `Worms` bị thiếu chỉ tiêu (`underfilled`).
  - **High threshold**: Ngưỡng rộng (`tau = 0.65`) cho tỷ lệ lấp đầy cao hơn nhưng rủi ro trung bình cao hơn.
- **Biểu mẫu cấu hình** (tương ứng `config.yaml`): chọn bộ sinh (`CTGAN` / `TVAE`), chỉ tiêu từng lớp (`quotas`), thanh trượt ngưỡng `tau` (`0.00` – `1.00`), `max_attempts` (`1` – `10`), `seed`, `demo_speed` (`0` = chạy tức thì, `1` = tốc độ chuẩn) và các baseline (`uniform_subsampling`, `noise`, `dp` — có chú thích *Not implemented* cho DP).
- **Bảng bên phải**: Xem trước nội dung `config.yaml` theo thời gian thực và lệnh CLI tương đương `synthguard run --config config.yaml` kèm nút Copy.
- **Nút hành động chính**: **Start run** gọi `POST /runs` và tự động chuyển hướng sang `/runs/:id`.
- **Bảng Recent runs**: Liệt kê các run đã lưu từ `GET /runs` kèm trạng thái phát hành (`Complete` / `Underfilled`) để bấm vào xem lại bất kỳ lúc nào.

---

### Trang 2: Pipeline timeline (`/runs/:id`)
File: `frontend/src/pages/TimelinePage.tsx`

Theo dõi trực tiếp tiến trình chạy của run:
- **Cơ chế polling**: Tự động gọi `GET /runs/{id}/status` mỗi `1 giây` trong khi có bước đang chạy, và tự dừng khi tất cả 12 bước đạt `completed`.
- **Thẻ tổng quan**: Thanh tiến độ tổng thể (`%` và số bước hoàn thành / tổng số bước), thời gian đã trôi qua, và thẻ tóm tắt `run_id`, `generator`, `tau`, `seed`, `config_hash`.
- **Dòng thời gian dọc (12 bước)**: Hiển thị từng bước từ *Validate configuration* đến *Render scorecard* kèm module (`M0`–`M8`), thời lượng, trạng thái (`Pending`, `Running`, `Completed`) và link tới các artifact đã mở khóa.
- **Bảng log kiểu CLI**: Hiển thị log nền tối bằng `IBM Plex Mono`, tự cuộn xuống dòng mới. Riêng bước *Generate-score-decide loop* in ra các dòng mẫu lấy trực tiếp từ `attempt_log.parquet` (tô màu phân biệt `ACCEPTED`, `REGENERATED`, `DROPPED`).
- **Nút chính**: **View scorecard** (mở khóa khi toàn bộ pipeline hoàn tất).

---

### Trang 3: Data and splits (`/runs/:id/data`)
File: `frontend/src/pages/DataSplitsPage.tsx`

Giải thích cách chia dữ liệu đầu vào (M1) từ `split_manifest.json`:
- **Thẻ kiểm tra trùng lặp**: Xác nhận `0 shared record hashes among D_G, D_S, D_H` (3 tập hoàn toàn rời nhau).
- **Thẻ `IDS_TEST`**: Hiển thị tổng số lượng mẫu kiểm thử gốc (`82,332`) được giữ nguyên để đánh giá IDS ở M7.
- **Biểu đồ cột chồng (Recharts) & Bảng số liệu**: Hiển thị số lượng `D_G`, `D_S`, `D_H` cho từng lớp (`Analysis`, `Backdoor`, `Shellcode`, `Worms`). Phần `D_H` được vẽ bằng họa tiết gạch chéo (hatched) kèm biểu tượng ổ khóa để nhấn mạnh đây là tập niêm phong.
- **Giải thích vai trò từng tập**: `D_G` (huấn luyện bộ sinh), `D_S` (hiệu chỉnh điểm rủi ro), `D_H` (kiểm toán riêng tư niêm phong).
- **Bảng `D_H access log`**: Chứng minh chỉ có giai đoạn `privacy_audit` chạm vào `D_H` với `0 exposed`.
- **Trình xem `split_manifest.json`**: Có nút đóng/mở để kiểm tra JSON gốc và checksum SHA-256.

---

### Trang 4: Generate, score, release (`/runs/:id/release`)
File: `frontend/src/pages/ReleasePage.tsx`

Đây là trang trọng tâm minh họa cơ chế lọc rủi ro theo từng slot (M2–M4):
- **5 thẻ tóm tắt & cảnh báo thiếu chỉ tiêu**: Hiển thị `Target N'`, `Accepted`, `Dropped slots`, `Regenerated attempts` và `Release status` (`Complete` hoặc `Underfilled`). Nếu bị `underfilled`, một hộp cảnh báo sẽ liệt kê rõ các lớp chưa đủ chỉ tiêu.
- **Thanh trượt What-if `tau`**: Khi kéo thanh trượt `tau` (debounce `250 ms`), frontend gọi `GET /runs/{id}/whatif?tau=` để tính lại ngay lập tức số liệu tóm tắt, bảng từng lớp và **biểu đồ histogram 20 khoảng** (so sánh phân bố rủi ro ứng viên vs đã phát hành kèm vạch đứng tại `tau`). Kết quả này có nhãn **"Recalculated, not saved"** và nút **Reset to run value** để quay về `tau` đã lưu.
- **Bảng theo từng lớp**: Hiển thị `Target`, `Accepted`, `Dropped`, `Regenerated`, `Fill rate` và trạng thái (`Complete` / `Underfilled`).
- **Lưới slot theo lớp (chỉ hiển thị run đã lưu)**: Mỗi ô vuông đại diện cho 1 slot (`Accepted` hoặc `Dropped`). Di chuột vào từng ô sẽ thấy tooltip chi tiết `slot_id`, quyết định cuối, số lần thử và điểm rủi ro từng lần.
- **Bảng `attempt_log.parquet`**: Phân trang (25 dòng/trang) và lọc theo lớp (`attack_cat`) hoặc quyết định (`ACCEPTED`, `REGENERATED`, `DROPPED`).

---

### Trang 5: Baselines (`/runs/:id/baselines`)
File: `frontend/src/pages/BaselinesPage.tsx`

Trình bày các phương pháp đối chứng (M5) từ `baseline_manifest.json`:
- **Thẻ từng phương pháp**:
  - **Uniform subsampling (`D_G`)**: Lấy mẫu đều từ `D_G`.
  - **Noise-based control**: Gây nhiễu Gaussian lên tập đã phát hành.
  - **Differentially private generator (DP)**: Hiển thị trạng thái **Not implemented** (minh bạch các phần chưa cài đặt trong v1).
- **Bảng đối chiếu kích thước (Size-matching)**: So sánh số lượng bản ghi của `SynthGuard released` với từng baseline, kèm giải thích rằng mọi baseline đều được cắt về đúng số lượng thực tế đã phát hành (kể cả khi bị `underfilled`) để so sánh công bằng.
- **Xem trước dữ liệu mẫu**: Hiển thị 10 dòng đầu tiên của `baseline_uniform_subsampling.parquet` và `baseline_noise.parquet`, kèm link mở file trong Artifact Explorer.

---

### Trang 6: Audit and utility (`/runs/:id/evaluation`)
File: `frontend/src/pages/EvaluationPage.tsx`

Hiển thị kết quả đánh giá riêng tư (M6) và hiệu quả mô hình (M7) từ `privacy_metrics.json` và `utility_metrics.json`:
- **Phần kiểm toán riêng tư (`D_H`)**:
  - Hộp `LimitsStatement`: *"Risk is empirical, not guaranteed. A low score means the attacks we tried failed, not that the data is anonymous."*
  - Bảng theo từng lớp và `Overall`: `n_holdout`, `TPR at 1% FPR (95% CI)`, `TPR at 5% FPR (95% CI)`, `ROC-AUC`, `Attack advantage` và nhãn đánh giá. Lớp `Worms` (`n_holdout = 26`) được gắn nhãn **Stress test** vì cỡ mẫu nhỏ tạo ra khoảng tin cậy rộng tự nhiên.
  - Biểu đồ dot-plot kèm thanh sai số (95% CI) bằng Recharts.
- **Phần đánh giá độ hữu ích IDS**:
  - Hộp giải thích **"How to read this"**: phân biệt **TRTR** (Train on Real, Test on Real), **TSTR** (Train on Synthetic, Test on Real) và **Augmented** (Real + Synthetic).
  - Biểu đồ cột nhóm so sánh `Macro-F1` và `Rare-class PR-AUC` giữa các chế độ và baseline.
  - Bảng chi tiết `per_class_recall` (thể hiện trường hợp lớp `Worms` bị giảm recall khi tỷ lệ lấp đầy thấp).
- **Phần độ trung thực dữ liệu (Fidelity)**: 3 thẻ chỉ số kèm giải thích dễ hiểu cho `Distribution similarity`, `Correlation preservation` và `Distance to closest record` (`mean`, `median`, `p05`).

---

### Trang 7: Scorecard (`/runs/:id/scorecard`)
File: `frontend/src/pages/ScorecardPage.tsx`

Báo cáo tổng hợp cuối cùng của run (M8) lấy từ `GET /runs/{id}/scorecard`:
- **Tải về báo cáo**: Hai nút tải trực tiếp file gốc từ backend là **Download metrics.json** và **Download scorecard.md**.
- **Giới hạn & Phát hiện chính**: Hiển thị `LimitsStatement` ở đầu trang và dải **Key findings** gồm 3 câu trung tính tự động sinh từ số liệu của run (không thiên vị khẳng định phương pháp luôn thắng).
- **Mục lục dính bên trái (Sticky index)**: Tự động đánh dấu mục đang đọc khi cuộn trang qua 7 phần theo đúng thứ tự:
  1. *Experiment overview* (thông số cấu hình & metadata tái lập)
  2. *Risk distribution* (histogram rủi ro kèm vạch `tau`)
  3. *Privacy evaluation*
  4. *Utility*
  5. *Fidelity*
  6. *Baseline comparison*
  7. *Limitations*

---

### Trang 8: Artifact explorer (`/runs/:id/artifacts`)
File: `frontend/src/pages/ArtifactsPage.tsx`

Công cụ duyệt toàn bộ tệp đầu ra trong thư mục `backend/runs/<run_id>/`:
- **Sơ đồ luồng dữ liệu M0–M8 (SVG)**: Xây dựng từ `GET /dataflow`. Khi chọn một artifact ở danh sách bên dưới, sơ đồ tự động tô sáng **module tạo ra nó (Producer)**, **các module tiêu thụ (Consumers)** và các đường mũi tên liên kết. Bấm trực tiếp vào một node `M0`–`M8` cũng chọn nhanh artifact đầu tiên của module đó.
- **Cây thư mục bên trái**: Liệt kê toàn bộ artifact từ `GET /runs/{id}/artifacts`, gắn huy hiệu module tạo (`M0`–`M8`) và biểu tượng đã sẵn sàng / đang chờ.
- **Chi tiết & xem trước bên phải**: Hiển thị `Producer`, `Consumers`, số dòng, trạng thái, mã băm **SHA-256** đầy đủ, danh sách cột/khóa, nút **Download** và khung xem trước nội dung (25 dòng đầu dạng bảng cho `.parquet`, JSON định dạng đẹp cho `.json`, văn bản cho `.yaml`/`.md`).

---

## 7. Danh sách API Backend

File: `backend/app/main.py` và `backend/app/api/routes.py`

| Method & Endpoint | Chức năng |
|---|---|
| `GET /health` | Kiểm tra tình trạng API (`{"status": "ok", "simulated": true}`) |
| `GET /presets` | Trả về 3 cấu hình mẫu (`typical`, `underfilled_rare_class`, `high_threshold`) |
| `GET /dataflow` | Trả về các node `M0`–`M8` và các cạnh artifact cho sơ đồ kiến trúc |
| `POST /runs` | Tạo run mới từ `RunConfig` hoặc tên `preset`, chạy pipeline và lưu vào `backend/runs/<run_id>/` |
| `GET /runs` | Liệt kê tất cả các run đã lưu cùng trạng thái và thời gian tạo |
| `GET /runs/{run_id}` | Trả về `manifest`, `config` và `stage_status` hiện tại của run |
| `GET /runs/{run_id}/status` | Trả về tiến độ (`0.0`–`1.0`), trạng thái 12 bước và dòng log CLI |
| `GET /runs/{run_id}/artifacts` | Trả về danh sách artifact, producer, consumers, cột, số dòng, SHA-256 và cờ `available` |
| `GET /runs/{run_id}/artifacts/{name}` | Đọc nội dung artifact (phân trang & lọc cho `.parquet`; toàn bộ cho `.json`/`.yaml`/`.md`; trả `409` nếu bước tạo chưa xong) |
| `GET /runs/{run_id}/artifacts/{name}/download` | Tải tệp gốc trực tiếp |
| `GET /runs/{run_id}/whatif?tau=` | Chạy lại vòng lặp lọc rủi ro trong bộ nhớ với `tau` mới (không ghi file) và trả về histogram 20 bin |
| `GET /runs/{run_id}/scorecard` | Trả về `metrics`, nội dung `scorecard.md` và `limits_statement` |

Tài liệu tương tác Swagger UI của toàn bộ các endpoint này có thể xem trực tiếp khi chạy backend tại `http://localhost:8000/docs`.

---

## 8. Cấu trúc mã nguồn chính

```text
SynthGuard/
  README.md                     # Hướng dẫn cài đặt và chạy cho thành viên mới
  Makefile                      # Lệnh tắt: make dev, make test, make build
  docs/
    PROJECT_BRIEF.md            # Đặc tả yêu cầu & thiết kế mô phỏng
    PROMPTS.md                  # Chuỗi bước xây dựng dự án
    WEBSITE_GUIDE.md            # Tài liệu giải thích toàn bộ website (file này)
  backend/
    requirements.txt            # Thư viện Python (FastAPI, Pydantic, NumPy, Pandas, PyArrow, Pytest)
    app/
      main.py                   # Khởi tạo FastAPI, CORS cho localhost:5173, /health
      api/routes.py             # Toàn bộ REST API endpoints
      core/
        config.py               # RunConfig (Pydantic) và 3 presets
        rng.py                  # Chia 5 luồng RNG độc lập từ seed qua SeedSequence
        splits.py               # Chia D_G, D_S, D_H và kiểm tra không trùng hash
        simulate.py             # Vòng lặp generate-score-decide và simulate_whatif
        baselines.py            # Tạo baseline cắt theo số lượng đã phát hành
        metrics.py              # Tính privacy_metrics, utility_metrics và fidelity
        stages.py               # Lịch trình 12 bước và sinh log CLI từ attempt_log
        artifacts.py            # Ghi file .parquet/.json/.yaml/.md, tính SHA-256, render scorecard.md
        runs.py                 # create_run, list_runs, load_run
    tests/                      # 30 pytest test kiểm tra API, invariants và toàn bộ presets
    runs/                       # Thư mục lưu từng run (được gitignore)
  frontend/
    package.json                # React 18, Vite, TypeScript, Tailwind, TanStack Query, Recharts, Lucide
    .env.example                # VITE_API_URL=http://localhost:8000
    src/
      main.tsx                  # Nạp IBM Plex Sans/Mono và bọc QueryClientProvider + BrowserRouter
      index.css                 # Biến CSS màu sắc Light/Dark mode và tabular-nums
      routes/index.tsx          # Định tuyến 8 trang
      lib/types.ts              # Kiểu TypeScript khớp hoàn toàn với API response
      lib/api.ts                # HTTP client gọi backend
      components/               # Layout, Card, StatusBadge, DataTable, MonoId, LimitsStatement, Button
      pages/                    # LauncherPage, TimelinePage, DataSplitsPage, ReleasePage, BaselinesPage, EvaluationPage, ScorecardPage, ArtifactsPage
```
