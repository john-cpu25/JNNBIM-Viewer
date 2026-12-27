# CẨM NANG HƯỚNG DẪN SỬ DỤNG — JNN BIM VIEWER (v0.6.0)

Chào mừng bạn đến với **JNN BIM Viewer** — Trình xem và phân tích mô hình BIM thế hệ mới trên nền tảng Web & Desktop, được tối ưu hóa cho kỹ sư kết cấu, kiến trúc và điều phối BIM (BIM Coordinator).

---

## 1. KHỞI CHẠY & NẠP MÔ HÌNH

### 1.1. Khởi chạy Ứng dụng
- **Chạy trực tiếp từ mã nguồn:**
  ```bash
  cd apps/Jnn.Web
  npm ci
  npm run dev
  ```
  Truy cập ứng dụng tại địa chỉ: `http://localhost:5173`.
- **Bản phát hành trên web (GitHub Pages):** Mở trực tiếp trên mọi trình duyệt hiện đại (Chrome, Edge, Firefox, Safari) mà không cần cài đặt thêm bất kỳ phần mềm nào.

### 1.2. Nạp Mô hình BIM (IFC & Đa mô hình Federated)
- **Kéo & Thả (Drag & Drop):** Kéo trực tiếp một hoặc nhiều file `.ifc` (IFC2X3 hoặc IFC4) từ máy tính và thả vào khung nhìn 3D Viewport.
- **Mở file IFC từ máy tính:** Nhấn nút **"Mở IFC"** trên thanh công cụ trên cùng (TopBar) để mở mô hình đơn lẻ.
- **Phối hợp Đa mô hình (Federated BIM):** Nhấn **"Thêm model"** để nạp thêm các bộ môn khác (Kiến trúc + Kết cấu + Cơ điện MEP) vào chung một tọa độ không gian.
- **Bộ nhớ đệm thông minh (IndexedDB Cache):** Mô hình sau khi nạp lần đầu sẽ được băm SHA-256 và lưu vào bộ nhớ cục bộ trình duyệt. Các lần mở sau diễn ra gần như tức thì (**~60–800 ms**, nhanh hơn **4x – 26x**). Quản lý và dọn dẹp cache dễ dàng qua cửa sổ Cài đặt.

---

## 2. ĐIỀU HƯỚNG 3D & KHAI THÁC DỮ LIỆU MÔ HÌNH

### 2.0. Điều hướng mặc định kiểu Autodesk Viewer & Tự xoay

Sơ đồ chuột mặc định là **Autodesk Viewer**. Máy đang dùng sơ đồ Tiêu chuẩn được chuyển sang **một lần**. Muốn dùng lại kiểu cũ: **Cài đặt** → **Điều hướng** → chọn **Tiêu chuẩn**, **Revit** hoặc **Cổ điển**.

| Thao tác | Sơ đồ Autodesk (mặc định) |
|---|---|
| **Xoay** | Kéo chuột trái. Tâm xoay (chấm tròn) lần lượt là: cấu kiện đang chọn nếu còn trong khung nhìn → điểm trên mô hình dưới con trỏ → tâm phần đang hiển thị |
| **Di chuyển (Pan)** | Kéo chuột giữa hoặc chuột phải; điểm được nắm bám theo con trỏ |
| **Phóng to / thu nhỏ** | Cuộn chuột, zoom vào điểm dưới con trỏ |
| **Phóng tới cấu kiện** | Click đúp vào cấu kiện, hoặc chọn rồi bấm `F` (giữ nguyên hướng nhìn) |
| **Menu nhanh** | Click chuột phải: vừa vùng chọn, cô lập, ẩn, hiện tất cả, hộp cắt quanh vùng chọn, lưu góc nhìn |
| **Thêm / bớt chọn** · **Kéo khung chọn** | `Ctrl` + click · `Ctrl` + kéo trái |

Lưới nền luôn nằm ngay dưới điểm thấp nhất của mô hình và tự co giãn theo kích thước công trình (bật / tắt: `G`).

Bảng cấu trúc bên trái và bảng bên phải thu gọn được bằng nút mũi tên ở mép bảng. Khi thu gọn còn lại một dải biểu tượng, bấm biểu tượng nào thì mở đúng tab đó. Trang nhớ trạng thái này.

**Sơ đồ Tiêu chuẩn (v0.6.0)**

| Thao tác | Sơ đồ Tiêu chuẩn |
|---|---|
| **Xoay** | Kéo chuột trái. Luôn xoay quanh **tâm màn hình** (không đổi tâm theo con trỏ hay cấu kiện đang chọn) |
| **Di chuyển (Pan)** | Kéo chuột giữa **hoặc** kéo chuột phải |
| **Phóng to / thu nhỏ** | Cuộn chuột, zoom vào **giữa màn hình**, có quán tính nhẹ khi thả |
| **Chọn** | Click chuột trái |
| **Thêm / bớt chọn** | `Ctrl` + click |
| **Kéo khung chọn** | `Ctrl` + kéo trái (kéo trái → phải: chọn cấu kiện nằm trọn trong khung; phải → trái: chọn cả cấu kiện bị khung cắt qua). Kết quả được thêm vào vùng chọn hiện có |
| **Đưa cấu kiện đang chọn vào giữa** | Phím `F` |

**Tự xoay (chế độ 3D)**
- Mô hình tự quay chậm quanh trục đứng (1 vòng / 60 giây).
- Nút ở góc trên bên phải vùng mô hình (dưới ViewCube): ghi **"Dừng xoay"** khi đang quay. Bấm vào thì mô hình đứng yên và nút đổi thành **"Xoay"**. Trang nhớ lựa chọn, mở lại vẫn giữ.
- Kéo hay cuộn chuột **không** tắt tự xoay. Trong lúc kéo, mô hình tạm ngừng quay; thả chuột ra là quay tiếp. Chỉ nút trên mới bật / tắt được.
- Tự xoay cũng tạm ngừng khi: đang đo, đang kéo mặt cắt, chế độ đi bộ, camera đang chuyển góc nhìn (ViewCube, phím `1`–`6`, `F`, góc nhìn đã lưu), tab trình duyệt bị ẩn, hoặc đang ở hình chiếu trục đo nhìn thẳng từ trên / dưới.
- Nếu hệ điều hành bật **giảm chuyển động** (Reduce motion) thì mặc định **không** tự xoay.

### 2.1. Sơ đồ Revit & Cổ điển (Mốc 4, vẫn chọn được trong Cài đặt)

JNN BIM Viewer vẫn giữ 2 sơ đồ cũ: **Revit** và **Cổ điển (Classic)**, chọn trong cửa sổ **Cài đặt** (biểu tượng bánh răng trên TopBar). Mục "Xoay quanh đối tượng đang chọn" / "Xoay quanh điểm dưới con trỏ" bên dưới áp dụng cho 2 sơ đồ này và sơ đồ Autodesk.

| Thao tác | Sơ đồ Revit | Sơ đồ Cổ điển (Classic) | Phím tắt |
|---|---|---|---|
| **Xoay góc nhìn (Orbit)** | `Shift` + kéo chuột trái **HOẶC** `Shift` + kéo chuột giữa | Kéo chuột trái | — |
| **Xoay quanh đối tượng chọn** | `Shift` + kéo chuột trái (khi đã chọn cấu kiện) | `Shift` + kéo chuột trái | — |
| **Xoay quanh điểm dưới con trỏ** | `Shift` + kéo chuột trái (tự động bắt điểm bề mặt mô hình kèm chấm pivot) | Kéo chuột trái (tự động bắt điểm bề mặt mô hình kèm chấm pivot) | — |
| **Di chuyển góc nhìn (Pan)** | Kéo chuột giữa **HOẶC** Kéo chuột phải | Kéo chuột giữa **HOẶC** Kéo chuột phải | — |
| **Thu phóng (Zoom)** | Cuộn bánh xe chuột (Zoom mượt về vị trí con trỏ) | Cuộn bánh xe chuột | — |
| **Chọn phần tử (Select)** | Click chuột trái | Click chuột trái | — |
| **Chọn thêm/bớt cấu kiện** | `Ctrl` + click **HOẶC** `Shift` + click (ngưỡng kéo > 4px) | `Ctrl` + click | — |
| **Bật/tắt lưới trục (Grid)** | Nút lưới trục trên Toolbar | Nút lưới trục trên Toolbar | `G` |
| **Zoom vừa khung hình (Fit View)** | Nút kính lúp trên Toolbar | Nút kính lúp trên Toolbar | `F` |
| **Ẩn cấu kiện đang chọn (Hide)** | Nút mắt gạch chéo | Nút mắt gạch chéo | `H` |
| **Cô lập cấu kiện (Isolate)** | Nút cô lập trên Toolbar | Nút cô lập trên Toolbar | `I` |
| **Hiện lại tất cả (Show All)** | Nút hiện tất cả | Nút hiện tất cả | `A` |
| **Mặt cắt phẳng (Section Plane)** | Nút mặt cắt trên Toolbar | Nút mặt cắt trên Toolbar | `S` |
| **Hộp cắt 3D (Section Box)** | Cắt khối 6 mặt trực quan | Cắt khối 6 mặt trực quan | `B` |
| **Chế độ nhìn xuyên thấu (X-Ray)** | Bật/tắt chế độ mờ nền | Bật/tắt chế độ mờ nền | `X` |
| **Phối cảnh / Trục đo** | Chuyển đổi Perspective ↔ Orthographic | Chuyển đổi Perspective ↔ Orthographic | `P` |
| **Góc nhìn chuẩn (Top, Front, Iso...)** | Bấm trực tiếp trên ViewCube 3D hoặc phím số | Bấm trên ViewCube hoặc phím số | Phím `1` – `6` |
| **Hủy thao tác / Đóng công cụ** | — | — | `Esc` |

> **Tính năng Xoay quanh đối tượng đang chọn (Orbit around selection - v0.4.3):**
> - Khi bạn chọn 1 hoặc nhiều cấu kiện, camera sẽ tự động lấy **tâm hộp bao hình học (Bounding Box Center)** của toàn bộ cấu kiện đang chọn làm điểm xoay cố định. Chấm pivot màu vàng hiển thị chính xác tại tâm đối tượng và đứng yên trong suốt quá trình kéo xoay (áp dụng cho cả xoay chuột và kéo xoay ViewCube).
> - **Thứ tự ưu tiên tâm xoay:**
>   1. *Có cấu kiện được chọn (và bật tùy chọn trong Cài đặt):* Xoay quanh tâm vùng chọn.
>   2. *Không chọn cấu kiện:* Xoay quanh điểm bề mặt cấu kiện dưới con trỏ chuột.
>   3. *Bấm vào khoảng trống:* Fallback xoay quanh tâm mô hình trên mặt phẳng camera.
> - **Bỏ chọn / Ẩn cấu kiện:** Nhấn `Esc` hoặc click ra khoảng trống để bỏ chọn (hoặc nhấn `H` ẩn cấu kiện đang chọn), viewer lập tức chuyển lại chế độ xoay quanh con trỏ chuột.
> - **Bật/Tắt:** Bạn có thể bật hoặc tắt tùy chọn này tại **Cài đặt** (biểu tượng bánh răng) → tab **Điều hướng** → ☑ **"Xoay quanh đối tượng đang chọn"** (mặc định luôn Bật).

### 2.2. Khối Điều Hướng ViewCube 3D (Mốc 4)
- **Tương tác trực quan góc trên bên phải:** Khối ViewCube 3D định hướng góc nhìn thời gian thực theo mô hình.
- **Bấm mặt lập phương:** Bấm mặt TOP, FRONT, BACK, LEFT, RIGHT, BOTTOM để xoay camera mượt mà về hình chiếu tương ứng.
- **Bấm cạnh & góc:** Bấm vào các cạnh viền hoặc 8 góc của khối lập phương để chuyển sang các góc nhìn trục đo đẳng cự (Isometric).
- **La bàn:** Vòng N / E / S / W quanh khối. Bấm chữ để nhìn từ hướng đó, kéo vòng để xoay ngang.
- **Nút Home:** Về góc nhìn Home. Bấm chuột phải vào ViewCube để đặt góc hiện tại làm Home (nhớ theo từng bộ mô hình), đặt lại Home, hoặc đổi Phối cảnh / Trực giao.
- **Mũi tên khi nhìn thẳng một mặt:** Đưa chuột vào ViewCube để chuyển sang mặt kế bên; ở mặt Top / Bottom có thêm nút xoay 90°.
- **Nhìn thẳng một mặt là hình phẳng:** Bấm Top / Bottom / Front / Back / Left / Right (hoặc phím số tương ứng) thì hình chiếu phẳng, không có điểm tụ. Xoay khỏi mặt đó thì tự về phối cảnh. Nếu bạn tự chọn Trực giao thì app giữ nguyên lựa chọn.
- **Theo trục nhà:** Các mặt Front / Right / Top… bám theo trục của công trình, kể cả khi file bị xoay theo Bắc thực. Vòng la bàn vẫn chỉ Bắc thực; bấm chữ N / E / S / W để nhìn theo hướng thật.
- **Kéo xoay tự do:** Giữ chuột trái trên ViewCube và kéo để xoay camera trực tiếp mà không ảnh hưởng tới vùng chọn trong mô hình.

### 2.2b. Chế độ Mặt bằng phẳng (phím `T`)
- Nhìn thẳng từ trên xuống bằng phép chiếu song song: **không có phối cảnh**, không bị xoay. Kéo chuột trái / giữa / phải đều là di chuyển, cuộn để phóng to theo con trỏ.
- Thanh phía trên: chọn tầng (hoặc mũi tên lên / xuống tầng kề), nhập **vùng nhìn** tính từ sàn tầng, bằng mm: **Trên** (mặt phẳng cắt, mặc định 1200) và **Dưới** (nhìn xuống bao sâu, mặc định 1500). Nút bên cạnh có sẵn **Trên 2000**, **Dưới 2000**, **Trên và dưới 2000**. Tường, cột bị cắt được tô đậm.
- **Nhìn kết cấu dưới sàn:** nhập số âm vào ô **Trên**, ví dụ `-400`, để cắt thấp hơn sàn 400 mm. App nhớ vùng nhìn cho lần sau.
- **Hướng Bắc:** File xuất từ Revit theo *Shared Coordinates* bị xoay theo Bắc thực, nên nhà nằm nghiêng. Mặt bằng mặc định đặt thẳng theo **Bắc dự án**; bấm nút hướng Bắc trên thanh để chuyển sang **Bắc thực**. Mũi tên trên nút luôn chỉ Bắc thực.
- Chọn cấu kiện, đo kích thước, lưu góc nhìn và chụp ảnh vẫn dùng được.
- **Vẽ mặt cắt (phím `S` khi đang ở mặt bằng):** Bấm 2 điểm để vẽ đường cắt. Đường tự bắt theo trục nhà (0° / 45° / 90°), giữ `Alt` để vẽ góc tự do, `Esc` để hủy. Mũi tên ở hai đầu chỉ hướng nhìn: vẽ từ trái sang phải thì nhìn lên phía trên mặt bằng, như Revit.
- App mở ngay hình cắt phẳng trong một tab mới, rộng bằng đường vừa vẽ. Thanh phía trên có ô **Nhìn sâu** (mm tính từ đường cắt, để trống là nhìn hết nhà), nút **đảo hướng nhìn**, **xem trọn mặt cắt**, **Về mặt bằng** (hoặc phím `T`) để về đúng chỗ đang xem, và **✕** để đóng mặt cắt, về góc nhìn 3D.
- **Mặt cắt luôn phẳng:** Kéo chuột chỉ di chuyển bản vẽ, không xoay thành 3D, và không có ViewCube. Muốn nhìn mặt cắt trong 3D thì dùng hộp cắt ở mục 2.3.
- **Bấm và dim ngay trên nét cắt:** Phần bị cắt (tô đậm) chọn được, bắt điểm được và sáng cam khi được chọn, kể cả khi chọn ở màn bên kia.
- **Crop mặt cắt:** Kéo bốn cạnh của khung nét đứt trên hình cắt. Cạnh trên / dưới tự bắt vào cốt tầng (giữ `Alt` để bỏ bắt), số bên cạnh là bề rộng hoặc chiều cao còn lại (mm). Nút **khung crop** ẩn / hiện khung, nút cạnh đó trả về toàn nhà.
- **Mặt cắt được tự lưu:** Mỗi đường cắt vẽ xong nằm trong cây của tab **Góc nhìn** (mục 10.1), kèm hướng nhìn, độ sâu và crop. Bấm để mở lại, đổi tên hoặc xóa. Danh sách lưu trên trình duyệt theo từng file (hoặc bộ file ghép), tải lại trang vẫn còn.
- **Ký hiệu mặt cắt:** Các mặt cắt đã lưu hiện trên mọi mặt bằng; bấm vào tên để mở.
- **Crop mặt bằng:** Bấm nút **khung crop** trên thanh mặt bằng rồi kéo bốn cạnh. Crop giữ nguyên khi đổi tầng, đến khi bấm nút bỏ crop.
- Bấm `T` lần nữa để về đúng góc nhìn 3D trước đó, tab mặt bằng vẫn mở. Nút **✕** đóng luôn mặt bằng.

### 2.3. Hộp Cắt 3D & Mặt Cắt Phẳng Nâng Cấp (Mốc 4)
- **6 Tay nắm 3D Kéo Trực Quan:** Khi mở Hộp cắt 3D (`B`), 6 tay nắm mũi tên xuất hiện tại tâm 6 mặt của hộp. Người dùng có thể nhấp và kéo trực tiếp trong không gian 3D để co/giãn vùng cắt mượt mà ở 60 FPS.
- **Cắt nhanh:** Nút mũi tên cạnh hai nút mặt cắt trên thanh công cụ: mặt phẳng X / Y / Z, cắt theo mặt cấu kiện, hộp cắt toàn mô hình, hộp cắt quanh vùng chọn, bỏ mặt cắt.
- **Cắt theo trục nhà:** Mặt cắt X / Y, hộp cắt và lưới nền chạy song song với tường. Số X / Y trong bảng mặt cắt đo theo trục nhà, nên khác tọa độ trong file nếu file bị xoay. Góc nhìn đã lưu trước đây vẫn giữ mặt cắt cũ.
- **Hộp cắt nhỏ (phím `C`):** Bấm vào một điểm trên mô hình, app cắt một hộp nhỏ quanh điểm đó và phóng tới. Đổi cỡ 2 / 4 / 6 / 10 m ngay trên bảng, bấm **Đặt chỗ khác** để chuyển vị trí, hoặc kéo tay nắm để chỉnh từng mặt.
- **View box theo tầng:** Chọn trong menu **Cắt nhanh**. App cắt hộp trùm cả mặt bằng nhà quanh một tầng. Trên bảng: chọn tầng, bấm **Cả tầng**, **Trên 2000**, **Dưới 2000** hoặc **± 2000**, hay tự nhập số mm trên / dưới sàn.
- **Vùng nhìn từ mặt cắt:** Với mặt phẳng X / Y / Z, nhập số mm muốn nhìn thấy tính từ mặt cắt (hoặc bấm 1000 / 2000 / 5000; mặt phẳng Z có **Trên 2000** và **Dưới 2000**). Để trống là nhìn hết nhà.
- **Bảng mặt cắt gọn:** Danh sách tầng nằm trong một ô chọn; nút mũi tên trên tiêu đề thu bảng lại còn một dòng.
- **Bảng Nhập Số Chính Xác:** Bảng điều khiển Section cho phép nhập số chính xác tọa độ Min/Max theo mét cho cả 3 trục X, Y, Z và điều chỉnh qua thanh trượt dải kép (RangePair).
- **Cắt theo Tầng (Storey Crop):** Menu thả xuống danh sách tầng cho phép cắt nhanh mặt bằng ở độ cao 1.2m phía trên sàn tầng được chọn.
- **🎯 Cắt Theo Mặt (Pick-face Cutting):** Bấm nút "Cắt theo mặt" trên panel (hoặc phím tắt) rồi nhấp vào bất kỳ bề mặt cấu kiện nào trong mô hình 3D, mặt phẳng cắt sẽ tự động xoay vuông góc và đặt đúng vị trí mặt phẳng đó.
- **Ẩn/Hiện Khung Cắt:** Nút hình con mắt trên thanh tiêu đề panel cho phép ẩn tạm thời khung dây và tay nắm mà vẫn giữ nguyên lát cắt.

### 2.4. Tô màu theo category (phím `K`)
- Mới mở web, mô hình luôn có màu xám mặc định. Bấm nút bảng màu trên thanh công cụ hoặc phím `K` để vào chế độ tô màu.
- Bấm ô màu cạnh từng category để tự chọn màu. Category chưa chọn thì vẫn giữ màu xám. Bấm **✕** ở từng dòng để bỏ màu, hoặc **Bỏ hết màu**.
- Bấm `K` lần nữa để về màu xám. Các màu đã chọn được nhớ trên trình duyệt, lần sau bật lại là có.
- Trên mặt bằng và mặt cắt, phần bị cắt qua cũng mang màu của category: ruột tô đúng màu đã chọn, viền là sắc đậm hơn của màu đó.

### 2.4b. Tab view như Revit
- Mỗi mặt bằng, mặt cắt và góc nhìn 3D nằm trong một tab phía trên vùng xem. Bấm tab để chuyển, app về đúng chỗ và độ phóng đang xem.
- **Mở thêm:** nút **+** cuối dãy tab liệt kê mặt bằng của mọi tầng, các mặt cắt đã lưu và **Góc nhìn 3D mới**. Bản vẽ đang mở sẵn thì app chuyển tới tab đó, không mở trùng.
- **Đóng:** nút **✕** trên tab hoặc bấm chuột giữa. Mặt cắt đóng rồi vẫn còn trong tab **Góc nhìn**.
- **Riêng từng tab:** ẩn / cô lập, X-ray, mặt cắt, crop và dim. Mặt bằng, mặt cắt mới mở luôn hiện đủ cấu kiện, không theo phần đang ẩn trong 3D. Dim vẽ trên bản vẽ nào thì nằm ở bản vẽ đó.
- **Đang ẩn bao nhiêu:** khi có cấu kiện bị ẩn, cuối dãy tab hiện số lượng và nút **Hiện tất cả**.
- Kéo tab để đổi chỗ, hoặc kéo sang màn bên kia khi đang chia đôi. Không có tab trên điện thoại.

### 2.5. Chia đôi màn hình (phím `D`)
- Bấm nút **hai cột** ở cuối thanh công cụ phía dưới, nút cùng hình trên thanh trên cùng, hoặc phím `D` để mở màn thứ hai cạnh màn đang xem. Kéo vạch giữa để đổi tỉ lệ, bấm đúp để chia đều. Màn hình hẹp thì app tự thu bảng hai bên, đóng màn thứ hai là mở lại.
- **Riêng từng màn:** các tab đang mở, góc nhìn, ẩn / cô lập, X-ray, tô màu, đo và dim, đi bộ. Màn có **viền cam** là màn đang làm việc; phím tắt, cây mô hình và bảng thuộc tính tác động lên màn đó.
- **Dùng chung:** các file đang mở, cấu kiện đang chọn (sáng ở cả hai màn), danh sách góc nhìn và mặt cắt, cài đặt.
- **Vẽ mặt cắt khi đang chia đôi:** Vẽ trên mặt bằng ở một màn, hình cắt mở ở màn kia. Trên mặt bằng, kéo khung của mặt cắt đang mở để đổi hai đầu, dời đường cắt hoặc đổi độ sâu; hình cắt đổi theo ngay.
- **Cùng một mặt cắt ở hai màn:** hai bên luôn giống nhau. Ẩn, hiện, X-ray hay dim ở bên này thì bên kia đổi theo.
- **Tìm cấu kiện ở màn kia:** Bật nút **Tự phóng tới** trên thanh công cụ của một màn, màn đó sẽ tự chạy tới cấu kiện vừa chọn ở màn bên kia.
- Nút **hai cột** trên thanh công cụ của một màn đóng đúng màn đó. Mặt bằng và mặt cắt đang mở ở đó chuyển sang màn còn lại. Không dùng được trên điện thoại.

---

## 3. KIỂM TRA VA CHẠM — CLASH DETECTIVE (MỐC 2)

Hệ thống phát hiện va chạm sử dụng thuật toán **Sweep-and-Prune (Broadphase)** kết hợp cây phân cấp khối bao hình học **ThreeMeshBVH (Narrowphase)** chạy ngầm trên **Web Worker**, đảm bảo khung hình luôn mượt mà 60 FPS.

### 3.1. Thiết lập Bài kiểm tra Va chạm (Clash Test Setup)
1. Chuyển sang thẻ **"Clash"** ở thanh công cụ bên phải (hoặc nhấn nút tia sét trên TopBar).
2. Nhấn **"+ Thêm kiểm tra"** để tạo bài test mới hoặc chọn một trong các **Bộ mẫu có sẵn (Presets)**:
   - *Kiến trúc vs Kết cấu* (Architecture vs Structure).
   - *Cơ điện MEP vs Kết cấu* (MEP vs Structure).
   - *Phần tử Trùng lặp* (Duplicates Detection).
3. **Cấu hình Tập A & Tập B:**
   - Chọn mô hình nguồn (Tất cả mô hình hoặc mô hình cụ thể).
   - Chọn bộ lọc theo lớp cấu kiện (Tất cả, Tường, Dầm, Cột, Sàn...).
4. **Loại va chạm & Dung sai:**
   - **Hard Clash:** Va chạm giao cắt thể tích vật lý thực tế.
   - **Clearance Clash:** Kiểm tra vi phạm khoảng cách an toàn (cần nhập dung sai $> 0$).
   - **Duplicates:** Phát hiện các phần tử bị vẽ trùng lắp hoàn toàn trong cùng tọa độ.

### 3.2. Chạy Kiểm tra & Quản lý Kết quả (Clash Review)
- Nhấn **"Chạy kiểm tra"**: Tiến trình xử lý diễn ra ngầm trong Worker. Bạn có thể nhấn **"Hủy"** bất kỳ lúc nào.
- **Bảng Kết quả Tương tác:**
  - Nhấp vào từng hàng va chạm: Viewer tự động chuyển camera góc nhìn cận cảnh, đồng bộ hộp cắt 3D quanh điểm va chạm và highlight: **Cấu kiện A màu ĐỎ**, **Cấu kiện B màu XANH LÁ**.
  - **Điều hướng Bàn phím Siêu tốc:** Dùng phím mũi tên `↑` / `↓` để duyệt qua từng va chạm (< 10ms/va chạm).
  - **Thay đổi Trạng thái:** Nhấn các phím số `1` (New), `2` (Active), `3` (Reviewed), `4` (Approved), `5` (Resolved).
  - **Bộ lọc & Tìm kiếm:** Lọc nhanh theo trạng thái (New, Active, Resolved...) hoặc tìm kiếm theo tên/GUID của cấu kiện.

---

## 4. XUẤT BÁO CÁO & PHỐI HỢP BCF (MỐC 3)

### 4.1. Xuất Báo cáo Đa định dạng (CSV, Excel, HTML)
Tại góc trên của Bảng kết quả va chạm, mở menu thả xuống **"Xuất báo cáo"**:
- **Xuất CSV (.csv):** Xuất bảng dữ liệu chuẩn RFC 4180 có gắn **UTF-8 BOM**, mở trực tiếp trên Microsoft Excel tiếng Việt không bị lỗi font chữ. Tiêu đề cột tự động dịch theo ngôn ngữ VI hoặc EN đang chọn.
- **Xuất Excel (.xlsx):** Tạo bảng tính Excel chuyên nghiệp 2 trang tính ("Tổng quan" & "Kết quả" / "Overview" & "Results"), cố định dòng tiêu đề (Freeze Panes), bật tự động lọc (AutoFilter) và định dạng màu sắc có điều kiện.
- **Xuất HTML Tự chứa (.html):** Sinh file báo cáo HTML độc lập duy nhất (không phụ thuộc mạng hay thư viện ngoài). Tích hợp sẵn chức năng tìm kiếm, sắp xếp 2 chiều ngay trên trình duyệt và thiết kế sẵn khổ in ấn (`@media print`) cho phép xuất ra file PDF chất lượng cao theo ngôn ngữ hiện hành.

### 4.2. Xuất & Nhập BCF 2.1 (BIM Collaboration Format)
- **Xuất BCF (.bcf):** Nhấn **"Xuất BCF (.bcf)"** để đóng gói toàn bộ danh sách va chạm thành tệp chuẩn BCF 2.1 zip.
  - Lưu giữ đầy đủ thông tin: Tiêu đề, mức độ ưu tiên, trạng thái, người được giao, điểm va chạm và **Góc nhìn 3D (Viewpoint Perspective Camera)** kèm danh sách GUID của cấu kiện.
  - Mở và tương tác hoàn hảo trên các phần mềm BIM quốc tế: **BIMcollab, Solibri, OpenProject, Navisworks, Revit (BCF Plugin)**.
- **Nhập BCF (.bcf):** Nhấn nút **"Nhập BCF"** trên thanh tiêu đề bài kiểm tra:
  - Chọn file `.bcf` từ đối tác thiết kế.
  - Hệ thống tự động phân tích các chủ đề (Topics), ánh xạ cấu kiện qua mã GUID vào mô hình hiện tại và nạp thêm các ghi chú/trạng thái mới.

---

## 5. KIỂM TRA CHẤT LƯỢNG MÔ HÌNH THEO QUY TẮC — RULE CHECKER (MỐC 3)

### 5.1. Giới thiệu 5 Quy tắc Kiểm tra Cốt lõi
Chuyển sang tab **"Rules"** ở thanh bên phải để truy cập bảng kiểm tra chất lượng mô hình:
1. **R-GEO-01 — Phần tử thiếu hình học 3D (Mức độ: ERROR 🔴):**
   - Phát hiện các cấu kiện vật lý (Tường, Cột, Dầm, Sàn, Mái...) bị lỗi mesh, bounding box bị rỗng hoặc suy biến thành một điểm.
2. **R-SPA-01 — Phần tử không thuộc tầng nào (Mức độ: WARNING 🟡):**
   - Cảnh báo các cấu kiện không được liên kết vào tầng nào trong cây không gian công trình (`storey` để trống hoặc None).
3. **R-NAM-01 — Phần tử đặt tên mặc định (Mức độ: WARNING 🟡):**
   - Phát hiện các phần tử chưa được đặt tên theo quy chuẩn đặt mã hiệu (giữ nguyên tên mặc định: `Generic`, `Default`, `Unnamed`, `Copy of`...).
4. **R-PROP-01 — Thiếu thuộc tính BIM bắt buộc (Mức độ: WARNING 🟡):**
   - Kiểm tra các thông số hình học cốt lõi: Tường phải có bề dày (`Width`/`Thickness`), Sàn phải có chiều dày (`Thickness`), Cột và Dầm phải có kích thước tiết diện (`Width` & `Depth`).
   - Chấp nhận cả tên tương đương (`b`, `h`, `bf`, `d`, `Default Thickness`...) và khối lượng Qto. Thuộc tính có tên nhưng để trống vẫn tính là thiếu.
   - Nếu gần như mọi cấu kiện đều bị báo, file IFC thường được xuất không kèm thuộc tính kích thước. Khi xuất từ Revit, hãy bật *Export Revit property sets* hoặc *Export base quantities*.
5. **R-DUP-01 — Phần tử trùng lặp hình học (Mức độ: ERROR 🔴):**
   - Rà soát các phần tử bị dựng trùng lắp hình học trong cùng không gian (cùng loại IFC, mọi đỉnh lệch không quá 1 mm). Không cần chạy bài kiểm tra va chạm trước.

### 5.2. Chạy Kiểm tra & Tương tác 3D
- Bật/tắt các quy tắc muốn áp dụng bằng hộp kiểm (Checkbox).
- Nhấn **"Chạy kiểm tra"**: Hệ thống phân tích toàn bộ cấu kiện trong vài giây (mô hình khoảng 7.300 cấu kiện mất khoảng 10 giây).
- **Thống kê:** Xem ngay tổng số vi phạm, số lượng Lỗi nghiêm trọng và Cảnh báo.
- **Tương tác trực quan:** Nhấp vào bất kỳ dòng vi phạm nào trong danh sách:
  - Mô hình 3D tự động zoom đến phần tử đó.
  - Phần tử được tô màu cảnh báo (**ĐỎ** cho Lỗi, **VÀNG** cho Cảnh báo).
- **Xuất Báo cáo Kiểm tra HTML:** Nhấn **"Xuất HTML"** để tải về tệp báo cáo chất lượng kiểm tra toàn diện song ngữ VI/EN.

---

## 6. HỖ TRỢ SONG NGỮ ANH / VIỆT — i18n (MỐC 4)
- **Chuyển Đổi Tức Thì Không Cần Tải Lại Trang:** Nhấp vào nút **VI / EN** trên thanh TopBar (cạnh nút chuyển giao diện sáng/tối) hoặc lựa chọn trong cửa sổ Cài đặt.
- **Bao phủ Toàn Bộ Giao Diện:** Tất cả thanh công cụ, cây thư mục, thuộc tính, hộp thoại cài đặt, thông báo hệ thống và xuất báo cáo đều tự động đổi ngôn ngữ tức thì.
- **Ghi Nhớ Tùy Chọn Cá Nhân:** Ngôn ngữ được tự động lưu vào `localStorage` của trình duyệt để sẵn sàng cho các phiên làm việc tiếp theo.

---

## 7. LƯU Ý KỸ THUẬT & TỐI ƯU HÓA
- **Trình duyệt khuyến nghị:** Google Chrome, Microsoft Edge hoặc Firefox phiên bản mới nhất hỗ trợ WebGL 2.0 và WebAssembly.
- **Độ phân giải hiển thị:** Giao diện co giãn tự động tối ưu trên cả màn hình máy tính để bàn (≥ 1280px), máy tính bảng (768–1279px) và điện thoại di động (< 768px).

---

## 8. CHỌN NHIỀU CẤU KIỆN — MULTI-SELECT & BOX SELECTION (MỐC 5)

### 8.1. Chọn nhiều cấu kiện linh hoạt
- **Phím tắt Ctrl + A:** Chọn tức thì tất cả các cấu kiện đang hiển thị trong khung nhìn (tự động loại trừ các cấu kiện đã bị ẩn hoặc bị mặt cắt Section cắt bỏ).
- **Phím Ctrl + Click:** Thêm hoặc bớt từng cấu kiện vào vùng chọn hiện thời. Hỗ trợ thao tác đồng bộ trực tiếp trên không gian 3D lẫn trên Cây mô hình Explorer.
- **Huy hiệu số lượng chọn (Selection Badge):** Hiển thị trực quan số cấu kiện đang được chọn trên thanh công cụ Toolbar kèm nút hủy chọn nhanh (`Esc`).
- **Tổng hợp khối lượng tự động:** Bảng thuộc tính bên phải tính thể tích, diện tích sàn và bảng chi tiết theo loại cho mọi cấu kiện đang chọn. Bấm vào tên tầng trên cây mô hình là có ngay khối lượng cả tầng.
- **Đổi màu cấu kiện đang chọn:** Mặc định là màu cam. Vào **Cài đặt** (biểu tượng bánh răng) → **Màu khi chọn đối tượng**, bấm một màu có sẵn hoặc **Màu khác** để tự chọn. Màu này dùng cho cả 3D, mặt bằng và mặt cắt, và được nhớ trên trình duyệt.

### 8.2. Kéo khung chọn vùng (Window & Crossing Selection)
Thao tác rê chuột kéo khung trên nền mô hình 3D theo chuẩn CAD/BIM chuyên nghiệp:
- **Kéo từ TRÁI sang PHẢI (Window Selection):**
  - Khung chữ nhật hiển thị viền **xanh dương nét liền** (solid).
  - Chỉ chọn các cấu kiện nằm **hoàn toàn bên trong** khung chọn.
- **Kéo từ PHẢI sang TRÁI (Crossing Selection):**
  - Khung chữ nhật hiển thị viền **xanh lá cây nét đứt** (dashed).
  - Chọn mọi cấu kiện **chạm vào hoặc giao cắt** với khung chọn.
- **Hủy chọn nhanh:** Rê kéo chuột tại bất kỳ vùng trống nào ở góc màn hình để xóa nhanh vùng chọn hiện tại.

---

## 9. CÔNG CỤ ĐO LƯỜNG 3D — MEASUREMENT TOOLS (MỐC 5)

### 9.1. Bảng công cụ Đo đạc (MeasurePanel)
Nhấn phím tắt **`M`** hoặc nhấp vào biểu tượng chiếc thước kẻ (**Ruler**) trên Toolbar để mở bảng điều khiển đo lường:
- **Dim:** Ghi kích thước như Revit: bấm điểm hoặc cạnh thứ nhất, bấm điểm hoặc cạnh thứ hai, rồi đưa chuột ra chỗ đặt đường dim và bấm lần ba. Dim có đường gióng, gạch chéo hai đầu và số nằm dọc theo đường dim.
- **Cạnh (Edge):** Bấm vào một cạnh rồi đặt đường dim để có chiều dài cạnh đó.
- **Đo góc (Angle):** Đo góc hợp bởi các đường thẳng hoặc giữa hai mặt phẳng cấu kiện.
- **Diện tích (Area):** **Cả tầng** lấy diện tích sàn của tầng, chỗ sàn chồng nhau chỉ tính một lần và đã trừ lỗ mở. **Cấu kiện** lấy mặt lớn nhất của cấu kiện. **Vẽ vùng**: bấm các đỉnh của đa giác, **Enter** để kết thúc.
- **Thể tích (Volume):** **Cả tầng** hoặc **Cấu kiện**. Với cả tầng, bấm một cấu kiện bất kỳ của tầng đó hoặc chọn tầng trong danh sách. Mũi tên cạnh kết quả mở bảng chi tiết theo loại cấu kiện.

Diện tích và thể tích luôn tính bằng m² và m³, từ hình khối trong file IFC. Khi mở nhiều file, bấm vào cấu kiện chỉ lấy tầng của file chứa nó, nên tường trong bản shop drawing không bị cộng hai lần.

### 9.1b. Mặt phẳng dim, kiểu dim và dim chuỗi
- **Mặt phẳng dim:** Ở mặt bằng và mặt cắt, dim nằm trên chính bản vẽ đang mở và bắt được các góc, cạnh của nét cắt. Trong 3D có ba cách: **Tự động** (mặt đang nhìn thẳng, hoặc mặt phẳng của nhà đi qua hai điểm), **Chọn mặt** (bấm vào một mặt cấu kiện) và **Theo tầng**. Lưới màu cam cho thấy mặt phẳng đang chọn.
- **Thẳng hàng / Ngang, đứng:** Đo theo đường nối hai điểm, hoặc theo phương ngang / đứng của nhà tùy chỗ đặt đường dim.
- **Dim chuỗi:** Bấm tiếp các điểm sau trên cùng một đường dim, `Esc` để kết thúc.
- Đường dim tự bắt thẳng hàng với dim đã có gần đó. Dim có trong ảnh chụp màn hình, ảnh góc nhìn đã lưu và báo cáo. Dim không lưu lại khi tải lại trang.

### 9.2. Bắt điểm thông minh & Tùy chọn hiển thị
- **Chế độ bắt điểm (Snapping):** Bật/tắt linh hoạt các chế độ bắt điểm:
  - **Đỉnh (Vertex):** Bắt chính xác vào các góc, đỉnh hình học của cấu kiện.
  - **Trung điểm:** Bắt vào giữa cạnh.
  - **Vuông góc:** Khi đã có điểm đầu, rê vào một cạnh là bắt đúng chân đường vuông góc tới cạnh đó, dù con trỏ nằm ở đâu trên cạnh.
  - **Cạnh (Edge):** Bắt vào mép các cạnh thẳng, kể cả mép bị mặt cắt cắt qua.
  - **Mặt (Face):** Bắt điểm nằm trên bề mặt phẳng của cấu kiện.
- **Chuyển đổi đơn vị tức thì:** Chuyển đổi linh hoạt giữa các đơn vị `mm`, `cm`, `m` — nhãn kích thước trên không gian 3D và bảng đo sẽ cập nhật ngay lập tức.
- **Độ chính xác (Precision):** Tùy chỉnh làm tròn từ 0 đến 3 chữ số sau dấu phẩy.
- **Tương thích với Mặt cắt (Section):** Các đường gióng và nhãn đo tự động ẩn đi nếu nằm trong vùng không gian đã bị mặt cắt Section che khuất.
- **Xuất bảng kết quả đo ra CSV:** Nhấn nút **"Xuất CSV"** để tải về danh sách các phép đo định dạng UTF-8 BOM, sẵn sàng mở bằng Microsoft Excel.

---

## 10. BỘ CÔNG CỤ CHUYÊN NGHIỆP KIỂU AUTODESK VIEWER (MỐC 5)

### 10.1. Lưu và Khôi phục Góc nhìn (Saved Views / Viewpoints)
- **Truy cập:** Mở tab **"Góc nhìn"** ở bảng bên phải. Góc nhìn và mặt cắt nằm chung một cây.
- **Thư mục:** Nút **Tạo thư mục** ở phía trên. Đưa chuột vào một thư mục để lưu góc nhìn hiện tại vào đó, tạo thư mục con, đổi tên hoặc xóa. Xóa thư mục không xóa những gì bên trong.
- **Sắp xếp:** Kéo thả góc nhìn, mặt cắt hoặc cả thư mục vào thư mục khác, hoặc chọn trong ô **Thư mục** ở cuối bảng. Cái chưa xếp nằm ở hai nhóm **Góc nhìn** và **Mặt cắt** cuối cây.
- **Lưu góc nhìn (+ Lưu góc nhìn hiện tại):** Hệ thống tự động trích xuất:
  - Vị trí và hướng nhìn camera (Perspective / Orthographic).
  - Trạng thái mặt cắt Section (Section Box / Plane).
  - Danh sách cấu kiện ẩn/hiện hoặc cô lập (`isolate`).
  - Chế độ trong suốt X-ray.
  - **Ảnh chụp khung nhìn** gắn kèm góc nhìn, dùng cho cả báo cáo.
- **Lưu nhanh:** Phím `V`, nút trên thanh công cụ, hoặc menu chuột phải.
- **Ghi chú & báo cáo:** Ô ghi chú, ảnh và thông tin của góc nhìn đang chọn nằm ở cuối bảng. Nút **Xuất báo cáo HTML** tạo một file gồm ảnh, mặt cắt, trạng thái ẩn / hiện và ghi chú của mọi góc nhìn; mở file rồi bấm **In / Lưu PDF** nếu cần PDF.
- **Khôi phục góc nhìn:** Nhấp vào một góc nhìn trong cây để camera mượt mà bay về vị trí đã lưu và phục hồi đầy đủ trạng thái mô hình.
- **Quản lý dữ liệu:**
  - Tự động lưu trữ cục bộ theo từng mô hình (hoặc từng bộ mô hình ghép) vào `localStorage` (tối đa 50 góc nhìn/mô hình).
  - Hỗ trợ đổi tên, xóa góc nhìn.
  - **Xuất / Nhập JSON:** Dễ dàng xuất toàn bộ danh sách góc nhìn ra file `.json` để gửi cho đồng nghiệp, kèm thư mục của từng góc nhìn. File này chưa có mặt cắt.

### 10.2. Chế độ Toàn màn hình (Fullscreen)
- Nhấn nút **Toàn màn hình** (góc trên bên phải TopBar) hoặc phím tắt **`F11`** / **`Shift + F`** để mở rộng không gian quan sát mô hình ra toàn bộ màn hình trình duyệt.

### 10.3. Chụp ảnh Màn hình chất lượng cao (Screenshot PNG)
- Nhấp biểu tượng **Máy ảnh (Camera)** trên Toolbar để lưu ảnh khung nhìn hiện tại.
- Xử lý đồng bộ buffer render giúp ảnh tải về **luôn rõ nét, đúng tỷ lệ viewport và không bao giờ bị trắng ảnh**. Tên file lưu tự động theo quy chuẩn: `JNN_<TênModel>_<ThờiGian>.png`.

### 10.4. Lọc cấu kiện theo Tầng (Levels Dropdown)
- Menu thả xuống **"Tầng"** (icon `Layers`) trên thanh công cụ Toolbar:
  - Liệt kê toàn bộ các tầng của công trình kèm cao độ chuẩn (`+0.00m`, `+3.60m`...).
  - **Chọn tầng:** Lập tức cô lập (`isolate`) các cấu kiện thuộc tầng đó để kiểm tra chuyên sâu.
  - **Hiện mờ các tầng khác (Ghost):** Bật chế độ X-ray trong suốt cho phần còn lại của tòa nhà thay vì ẩn hoàn toàn.
  - **Cắt hộp theo tầng (Section Box):** Tự động tạo Section Box ôm sát không gian tầng đã chọn.
  - Chọn **"Tất cả tầng"** để khôi phục toàn bộ tòa nhà về trạng thái ban đầu.

### 10.5. Chế độ Đi bộ góc nhìn thứ nhất (First-person Walk)
- Nhấn biểu tượng bước chân (**Footprints**) trên Toolbar để kích hoạt chế độ đi bộ thị sát công trình:
  - **W / S:** Di chuyển tiến tới / lùi lại.
  - **A / D:** Đi ngang sang trái / sang phải (strafe).
  - **Q / E:** Nâng cao độ lên / hạ xuống.
  - **Chuột trái:** Rê chuột để xoay hướng nhìn tự nhiên.
  - **Thanh trượt tốc độ:** Lựa chọn tốc độ đi bộ 1x, 3x, 6x.
  - **Thoát an toàn (Esc):** Nhấn phím `Esc` để thoát chế độ đi bộ, hệ thống tự động quay về chế độ xoay Orbit và **giữ nguyên toàn bộ cấu hình chuột cùng điểm tụ pivot** an toàn tuyệt đối.
