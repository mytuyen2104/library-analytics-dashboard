# 📊 Library Analytics Dashboard — Nhóm 4 (UTH)

> **Đồ án Học kỳ Doanh nghiệp (HKDN)**  
> **Đơn vị:** Trung tâm Thông tin – Thư viện, Trường Đại học Giao thông vận tải TP. Hồ Chí Minh (UTH)  
> **Quản lý dự án & Mã nguồn:** Jira Scrum & Git/GitHub  
> **Cổng truy cập trực tuyến:** `https://uth.dashboardg4.click`

---

## 📖 GIỚI THIỆU DỰ ÁN

Dự án **UTH Library Analytics Dashboard** được xây dựng nhằm số hóa nghiệp vụ quản trị thư viện và cổng tra cứu/đặt sách cho độc giả kết hợp phân tích dữ liệu trực quan cho **Trung tâm Thông tin – Thư viện UTH**.

Hệ thống vận hành trên cơ sở dữ liệu **Microsoft SQL Server 2022** (`LibraryAnalyticsDB`), lưu trữ các bảng nghiệp vụ cốt lõi (`Sach`, `DocGia`, `MuonTra`) cùng các phân hệ quản lý mở rộng (đợt nhập bổ sung, đặt trước sách, quá hạn & xử lý vi phạm, kiểm kê & thanh lý tài liệu, thông báo/tin nhắn độc giả) và các tập dữ liệu khởi tạo mẫu trong thư mục `data/`. Thông qua sự kết hợp giữa **Metabase BI** (Docker), **Backend RESTful API & Gemini AI** (Node.js/Express) và giao diện Web **React + Vite**, hệ thống hỗ trợ cán bộ thư viện theo dõi KPI thời gian thực, thao tác mượn/trả/gia hạn/nhập bổ sung/kiểm kê/thanh lý/quản lý độc giả, gửi email thông báo tự động, phục vụ độc giả tại `/reader` và hỏi đáp dữ liệu bằng ngôn ngữ tự nhiên tiếng Việt.

---

## 🛠️ CÔNG NGHỆ SỬ DỤNG

- **Cơ sở dữ liệu:** Microsoft SQL Server 2022 (T-SQL, các bảng quan hệ PK/FK cốt lõi `Sach`, `DocGia`, `MuonTra` cùng các bảng phân hệ mở rộng như `DotNhapBoSung`, `ChiTietDotNhap`, `DatTruocSach`, `LichSuDatTruoc`, `XuLyQuaHan`, `LichSuXuLyQuaHan`, `DotKiemKe`, `ChiTietKiemKe`, `DeXuatThanhLy`, `ThanhLyTaiLieu`, `ThongBaoThuVien`, `TinNhanThuVien`).
- **Backend, Email & Trợ lý AI:** Node.js, Express.js, `mssql` (Transaction & Parameterized Queries), `nodemailer` (Gmail SMTP), Google Gemini API (`@google/genai` cơ chế Text-to-SQL).
- **Nền tảng Phân tích & BI:** Metabase BI (triển khai qua Docker Container, kết nối JDBC).
- **Giao diện Người dùng (Frontend):** React, Vite, React Router DOM, Lucide React, `sessionStorage` auth.
- **Hạ tầng & CI/CD:** VPS / AWS EC2 (`t3.small`, Ubuntu, `ap-southeast-2`), Docker, GitHub Actions CI/CD (`deploy-backend.yml`), Cloudflare Tunnel (`cloudflared` — `api.dashboardg4.click`, `dashboard.dashboardg4.click`) và Cloudflare (`uth.dashboardg4.click`).
- **Quản lý dự án:** Jira (Scrum/Sprint) & Git/GitHub.

---

## 🏗️ KIẾN TRÚC & MÔ HÌNH TRIỂN KHAI

Hệ thống kết hợp luồng phân tích BI và luồng tác nghiệp quản lý trên cùng cơ sở dữ liệu `LibraryAnalyticsDB`, triển khai các dịch vụ nền trên máy chủ ảo VPS / AWS EC2 và định tuyến HTTPS qua Cloudflare:

```text
┌───────────────────────────────────────────────────────────────────┐
│                VPS / AWS EC2 (t3.small, ap-southeast-2)           │
│                                                                   │
│  ┌─────────────────────┐   TCP/IP (1433)   ┌───────────────────┐  │
│  │ Microsoft SQL Server│ ─────────────────►│ Metabase (Docker) │  │
│  │(LibraryAnalyticsDB) │ ◄──┐              │  Port 3000        │  │
│  └─────────────────────┘    │              └─────────┬─────────┘  │
│                             │ (CRUD + AI SQL)        │            │
│                 ┌───────────┴───────────┐            │            │
│                 │ Backend Node/Express  │            │            │
│                 │ • REST API & Email    │            │            │
│                 │ • Gemini Text-to-SQL  │            │            │
│                 │   Port 5000           │            │            │
│                 └───────────┬───────────┘            │            │
│                             │                          │            │
│                             ▼                          ▼            │
│                 ┌────────────────────────────────────────┐          │
│                 │   Cloudflare Tunnel (cloudflared)      │          │
│                 └───────────────────┬────────────────────┘          │
└────────────────────────────────────┼──────────────────────────────┘
                                     │ HTTPS (TLS)
        ┌────────────────────────────┴────────────────────────────┐
        ▼                                                         ▼
┌──────────────────────────────┐                  ┌──────────────────────────────┐
│  dashboard.dashboardg4.click │                  │   api.dashboardg4.click      │
│  (Metabase BI)               │                  │   (Backend REST API)         │
└──────────────────────────────┘                  └──────────────────────────────┘
                                     ▲
                                     │ HTTPS
                    ┌────────────────┴────────────────┐
                    │     uth.dashboardg4.click       │
                    │     React + Vite Web Portal     │
                    └─────────────────────────────────┘

📂 CẤU TRÚC MÃ NGUỒN

library-analytics-dashboard/
├── backend/                        # Máy chủ API, Email & Trợ lý AI (Node.js + Express)
│   ├── config/
│   │   └── db.js                   # Cấu hình kết nối SQL Server (Connection Pool)
│   ├── utils/
│   │   └── helpers.js              # Đồng bộ quá hạn 60 ngày, sinh mã tự động, xử lý JSON kho
│   ├── services/
│   │   └── emailService.js         # Dịch vụ Nodemailer gửi email cấp thẻ, mượn, trả, gia hạn & nhắc hạn
│   │   ├── routes/
│   │   ├── authRoutes.js           # API xác thực đăng nhập quản trị (/api/auth)
│   │   ├── bookRoutes.js           # API kho sách, kiểm tra trùng, xóa & chi tiết kho (/api/sach)
│   │   ├── chatRoutes.js           # API Trợ lý ảo Gemini Text-to-SQL (/api/chat)
│   │   ├── loanRoutes.js           # API lập phiếu mượn 60 ngày, trả sách & gia hạn (/api/muon-tra)
│   │   ├── overdueRoutes.js        # API theo dõi phiếu quá hạn & xử lý vi phạm (/api/qua-han)
│   │   ├── procurementRoutes.js    # API quản lý đợt nhập bổ sung & chốt kho (/api/dot-nhap)
│   │   ├── readerPortalRoutes.js   # API cổng độc giả, đặt sách online & thông báo (/api/reader-portal)
│   │   ├── readerRoutes.js         # API quản lý hồ sơ độc giả & gửi email nhắc hạn (/api/doc-gia)
│   │   ├── reservationRoutes.js    # API xử lý yêu cầu đặt trước sách (/api/dat-truoc)
│   │   └── stocktakingRoutes.js    # API kiểm kê & đề xuất/duyệt thanh lý tài liệu (/api/kiem-ke)
│   ├── server.js                   # Điểm khởi chạy chính của Backend
│   ├── inventory-history.json
│   ├── .env                        # Biến môi trường
│   └── package.json                # Cấu hình thư viện Backend
├── dashboard/                      # Lưu trữ cấu hình Metabase BI
│   ├── metabase.db.mv.db           # Dữ liệu Dashboard, biểu đồ và cấu hình chia sẻ
│   ├── metabase.db.trace.db        # Nhật ký hoạt động của Metabase
│   └── README.md                   # Hướng dẫn kỹ thuật phân hệ Dashboard
├── database/                       # Tập lệnh khởi tạo & cập nhật cơ sở dữ liệu
│   ├── schema.sql                  # DDL khởi tạo cấu trúc bảng ban đầu
│   └── schema_full.sql             # Script cấu trúc & dữ liệu xuất từ LibraryAnalyticsDB
├── queries/                        # Các tập lệnh T-SQL phân tích nghiệp vụ
│   ├── borrowing_statistics.sql    # Truy vấn thống kê lượt mượn & Top 10 sách
│   ├── demand_analysis.sql         # Truy vấn phân tích nhu cầu theo thể loại
│   └── UuTienBoSungSach.sql        # Truy vấn tính điểm ưu tiên bổ sung sách
├── frontend/                       # Ứng dụng Web React + Vite
│   ├── src/
│   │   ├── components/             # Header, Sidebar, ChatWidget AI, Login, Quản lý nghiệp vụ...
│   │   ├── pages/                  # Các trang Home, About, Reader, phân hệ thống kê & quản lý
│   │   └── styles/                 # Hệ thống CSS theo từng phân hệ
│   ├── package.json                # Cấu hình thư viện Frontend
│   └── vite.config.js              # Cấu hình Vite
├── docker-compose.yml              # Cấu hình khởi chạy dịch vụ container
└── README.md                       # Tài liệu tổng quan dự án


📌 YÊU CẦU TIÊN QUYẾT
Trước khi chạy hệ thống (trên máy cục bộ hoặc máy chủ), cần chuẩn bị:

Docker: Đang hoạt động để chạy Metabase và/hoặc các dịch vụ đóng gói container.

Microsoft SQL Server: Đã khởi tạo LibraryAnalyticsDB, chạy script từ thư mục database/ (database/schema_full.sql hoặc database/schema.sql) và đồng bộ dữ liệu phù hợp với môi trường.

Cấu hình mạng SQL Server: Bật giao thức TCP/IP (cổng 1433) và chế độ xác thực phù hợp.

Node.js: Phiên bản hỗ trợ chạy Backend Express và Frontend React + Vite.

🚀 HƯỚNG DẪN TRIỂN KHAI
1. Môi trường trực tuyến (Production)
Frontend: Triển khai tại https://uth.dashboardg4.click.

Backend & Metabase: Chạy trên VPS / AWS EC2 (t3.small, ap-southeast-2), kết nối qua Cloudflare Tunnel tại https://api.dashboardg4.click và https://dashboard.dashboardg4.click.

CI/CD Backend: Tự động cập nhật Backend qua GitHub Actions khi merge/push lên nhánh main (yêu cầu cấu hình đúng các secret như EC2_HOST, EC2_USER, EC2_SSH_KEY).

2. Chạy trên máy cục bộ (Local Development)
Bước 1 — Khởi chạy Metabase (Docker):
docker compose up -d
Truy cập Metabase tại http://localhost:3000.

Bước 2 — Cấu hình và chạy Backend API (Port 5000):

Tạo file backend/.env với các biến môi trường cần thiết:
DB_USER=sa
DB_PASSWORD=your_password
DB_SERVER=localhost
DB_NAME=LibraryAnalyticsDB
GEMINI_API_KEY=your_gemini_api_key
MAIL_USER=your_gmail_address
MAIL_PASS=your_gmail_app_password
ADMIN_ACCOUNTS=****
PORT=5000

Sau đó chạy:
cd backend
npm install
node server.js

Bước 3 — Chạy Frontend React + Vite:

cd frontend
npm install
npm run dev

📊 CÁC PHÂN HỆ CHỨC NĂNG TRÊN HỆ THỐNG
## 📊 CÁC PHÂN HỆ CHỨC NĂNG TRÊN HỆ THỐNG

Hệ thống tích hợp các nhóm chức năng thống kê BI, quản lý nghiệp vụ, cổng độc giả và trợ lý AI:

| Nhóm / Phân hệ | Đường dẫn / Thành phần | Công nghệ / Cơ chế | Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| Đăng nhập theo phiên | `/login` | Auth API & `sessionStorage` | Xác thực tài khoản nội bộ, chặn truy cập khi chưa đăng nhập; tự động kết thúc phiên khi đóng trình duyệt. |
| Trang chủ & Giới thiệu | `/` & `/about` | React Router & UI Components | Giới thiệu tổng quan hệ thống, số liệu thống kê và điều hướng tới các phân hệ. |
| Cổng Độc giả & Thông báo | `/reader` & `ReaderBellCenter` | Reader Auth & Notification UI | Độc giả đăng nhập bằng Email + Mã độc giả, tra cứu sách, đặt trước trực tuyến và xem lịch sử/thông báo cá nhân. |
| Tổng quan thư viện | `/overview` | KPI Cards & Metabase | Hiển thị các chỉ số tổng quan về đầu sách, bản sách, độc giả, lượt mượn và truy cập. |
| Thống kê lượt mượn | `/borrowing` | Metabase Line & Bar Charts | Theo dõi biến động lượt mượn theo thời gian và Top 10 đầu sách mượn nhiều nhất. |
| Truy cập điện tử | `/electronic-access` | Metabase Line & Column Charts | Theo dõi thống kê truy cập học liệu số trên nền tảng phân tích. |
| Phân tích nhu cầu | `/demand-analysis` | Metabase Donut & Multi-line | Phân tích cơ cấu và xu hướng mượn sách theo thể loại tài liệu. |
| Gợi ý bổ sung tài liệu | `/acquisition` | Priority Table & Highlight | Tính điểm ưu tiên dựa trên lượt mượn và số bản hiện có để gợi ý bổ sung sách và đưa vào kỳ nhập. |
| Chi tiết nhật ký | `/log-details` | Interactive Data Table | Tra cứu và đối soát lịch sử giao dịch mượn trả. |
| Quản lý mượn trả & Gia hạn | `/management` | SQL Transaction & Nodemailer | Lập phiếu mượn (60 ngày), khóa mượn khi có sách quá hạn, trả sách, gia hạn tối đa 1 lần/lượt (tối đa 30 ngày) và gửi email biên nhận. |
| Quản lý kho sách | `/management` | REST API & Stock Modal | Tìm kiếm, lọc tồn kho thấp/hết bản, thêm đầu sách mới (chống trùng), nhập thêm bản sách và xuất CSV. |
| Quản lý độc giả | `/management` | CRUD API & Email Service | Quản lý hồ sơ độc giả, kiểm tra trùng thông tin, xem lịch sử mượn, gửi email nhắc hạn và xuất CSV chuẩn UTF-8. |
| Đợt nhập bổ sung | `/procurement-batches` | Batch Workflow & Stock Sync | Quản lý các đợt nhập bổ sung, chi tiết đầu sách và chốt đợt 1 lần duy nhất để cộng dồn tồn kho, chống cộng trùng. |
| Đặt trước sách | `/reservations` | Reservation Workflow | Theo dõi và xử lý các yêu cầu đặt trước sách từ độc giả. |
| Quá hạn & Xử lý vi phạm | `/overdue-violations` | Overdue & Violation Log | Theo dõi phiếu quá hạn, xử lý vi phạm và lưu lịch sử xử lý (`LichSuXuLyQuaHan`). |
| Kiểm kê & Thanh lý tài liệu | `/stocktaking-disposal` | Stocktaking & Disposal | Quản lý đợt kiểm kê đối chiếu tồn kho, đề xuất và duyệt thanh lý tài liệu. |
| Trợ lý ảo AI Thư viện | `ChatWidget` | Google Gemini Text-to-SQL | Chuyển câu hỏi tiếng Việt thành truy vấn T-SQL `SELECT` được kiểm duyệt (chặn lệnh ghi/xóa) và trả lời trực tiếp. |

🛠️ CÁC LỆNH QUẢN TRỊ DOCKER
Tại thư mục chứa file docker-compose.yml:

Tạm dừng: docker compose stop

Bật lại: docker compose start

Xem logs: docker compose logs -f

Khởi động lại: docker compose restart

Gỡ bỏ container: docker compose down

© 2026 - Nhóm 4 | Đồ án Học kỳ Doanh nghiệp (HKDN) — Trường Đại học Giao thông vận tải TP. Hồ Chí Minh (UTH).
