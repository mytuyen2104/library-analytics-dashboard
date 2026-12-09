import { useState } from "react";
import MetabaseKPI from "../components/MetabaseKPI";
import "../styles/Overview.css";

const base = "https://dashboard.dashboardg4.click/public/question/";
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const kpis = [
  { title: "Tổng đầu sách", url: `${base}105ebcee-409b-4c7b-8644-4309dbf52af4` },
  { title: "Tổng bản sách", url: `${base}02644f07-fc4f-4706-a701-76eccea8fcd6` },
  { title: "Tổng độc giả", url: `${base}fb5426e9-524d-4549-898e-14bd028ada77` },
  { title: "Tổng lượt mượn", url: `${base}7287d835-cfe8-4a44-bb22-6aa4fb2f8422` },
];

const charts = [
  {
    id: "demand-by-category",
    title: "Xếp hạng nhu cầu mượn sách theo thể loại",
    description: "So sánh nhu cầu sử dụng tài liệu giữa các thể loại.",
    url: `${base}71ca7650-b6b6-4487-af3e-a818e38a83d9`,
    filePrefix: "Xep_Hang_Nhu_Cau_Theo_The_Loai",
  },
  {
    id: "acquisition-suggestions",
    title: "Gợi ý bổ sung tài liệu",
    description:
      "Danh sách sách cần ưu tiên bổ sung dựa trên dữ liệu mượn và số bản hiện có.",
    url: `${base}319f2e6d-492f-4dd7-a442-ab42110e0d5e`,
    filePrefix: "Goi_Y_Bo_Sung_Tai_Lieu",
  },
  {
    id: "loan-trend",
    title: "Xu hướng mượn sách",
    description: "Theo dõi xu hướng và biến động lượt mượn theo thời gian.",
    url: `${base}7f315243-8c82-4b68-a8c1-88de10ec368a`,
    layout: "full",
    filePrefix: "Xu_Huong_Muon_Sach",
  },
  {
    id: "top-10-books",
    title: "Top 10 sách được mượn nhiều nhất",
    description: "Thống kê 10 đầu sách có lượt mượn cao nhất.",
    url: `${base}d48d143f-e141-45ee-bfea-4e654d478555`,
    layout: "full",
    filePrefix: "Top_10_Sach_Muon_Nhieu_Nhat",
  },
];

const triggerFileDownload = (content, mimeType, filename) => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const toCsv = (headers, rows) =>
  "\uFEFF" +
  [
    headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(","),
    ...rows.map((r) =>
      r.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")
    ),
  ].join("\n");

const parsePeriodKey = (dateRaw) => {
  if (!dateRaw) return "Không rõ";
  const str = String(dateRaw).trim();
  const ymd = str.match(/^(\d{4})-(\d{2})/);
  if (ymd) return `${ymd[1]}-${ymd[2]}`;
  const d = new Date(str);
  if (!Number.isNaN(d.getTime())) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    return `${yyyy}-${mm}`;
  }
  return str.slice(0, 7) || "Không rõ";
};

export default function Overview() {
  const [exportingKey, setExportingKey] = useState("");

  const buildChartDataset = async (chartId) => {
    const [loansRes, booksRes] = await Promise.all([
      fetch(`${API_URL}/muon-tra`),
      fetch(`${API_URL}/sach`),
    ]);

    if (!loansRes.ok && !booksRes.ok) {
      throw new Error("Không thể lấy dữ liệu từ máy chủ");
    }

    const loansData = loansRes.ok ? await loansRes.json() : [];
    const booksData = booksRes.ok ? await booksRes.json() : [];

    const loans = Array.isArray(loansData)
      ? loansData
      : loansData.items || loansData.loans || [];
    const books = Array.isArray(booksData)
      ? booksData
      : booksData.items || booksData.books || [];

    const bookMap = {};
    books.forEach((b) => {
      if (b.MaSach) {
        bookMap[b.MaSach] = b;
      }
    });

    if (chartId === "demand-by-category") {
      const categoryCounts = {};
      let totalLoans = 0;

      loans.forEach((loan) => {
        const code = loan.MaSach || "";
        const category =
          loan.TheLoai || bookMap[code]?.TheLoai || "Chưa phân loại";
        categoryCounts[category] = (categoryCounts[category] || 0) + 1;
        totalLoans += 1;
      });

      const records = Object.entries(categoryCounts)
        .map(([TheLoai, SoLuotMuon]) => ({
          TheLoai,
          SoLuotMuon,
          TyTrongPhanTram:
            totalLoans > 0
              ? Number(((SoLuotMuon / totalLoans) * 100).toFixed(2))
              : 0,
        }))
        .sort((a, b) => b.SoLuotMuon - a.SoLuotMuon);

      return {
        headers: ["Thể loại", "Số lượt mượn", "Tỷ trọng (%)"],
        rows: records.map((r) => [r.TheLoai, r.SoLuotMuon, r.TyTrongPhanTram]),
        records,
      };
    }

    if (chartId === "acquisition-suggestions") {
      const loanCountMap = {};
      loans.forEach((log) => {
        if (log.MaSach) {
          loanCountMap[log.MaSach] = (loanCountMap[log.MaSach] || 0) + 1;
        }
      });

      const records = books
        .map((b) => {
          const stock = Number(b.SoBanHienCo ?? 0);
          const count = loanCountMap[b.MaSach] || 0;
          const priorityScore =
            stock === 0 ? count : Number((count / stock).toFixed(2));

          let status = "Đủ đáp ứng";
          if (stock === 0 || priorityScore >= 8) status = "Cực kỳ cấp thiết";
          else if (priorityScore >= 4) status = "Cần bổ sung";

          return {
            MaSach: b.MaSach || "",
            TenSach: b.TenSach || "",
            TacGia: b.TacGia || "",
            TheLoai: b.TheLoai || "",
            SoBanHienCo: stock,
            LuotMuon: count,
            DiemUuTien: priorityScore,
            TrangThaiDeXuat: status,
          };
        })
        .sort((a, b) => b.DiemUuTien - a.DiemUuTien);

      return {
        headers: [
          "Mã sách",
          "Tên sách",
          "Tác giả",
          "Thể loại",
          "Số bản hiện có",
          "Lượt mượn",
          "Điểm ưu tiên",
          "Trạng thái đề xuất",
        ],
        rows: records.map((r) => [
          r.MaSach,
          r.TenSach,
          r.TacGia,
          r.TheLoai,
          r.SoBanHienCo,
          r.LuotMuon,
          r.DiemUuTien,
          r.TrangThaiDeXuat,
        ]),
        records,
      };
    }

    if (chartId === "loan-trend") {
      const periodCounts = {};
      loans.forEach((loan) => {
        const period = parsePeriodKey(
          loan.NgayMuon || loan.NgayTao || loan.NgayDangKy
        );
        periodCounts[period] = (periodCounts[period] || 0) + 1;
      });

      const records = Object.entries(periodCounts)
        .map(([ThoiGian, LuotMuon]) => ({ ThoiGian, LuotMuon }))
        .sort((a, b) => a.ThoiGian.localeCompare(b.ThoiGian));

      return {
        headers: ["Tháng / Năm", "Số lượt mượn"],
        rows: records.map((r) => [r.ThoiGian, r.LuotMuon]),
        records,
      };
    }

    const statsByBook = {};
    loans.forEach((loan) => {
      const code = loan.MaSach || "KHONG_RO";
      const bookInfo = bookMap[code] || {};
      if (!statsByBook[code]) {
        statsByBook[code] = {
          MaSach: code,
          TenSach: loan.TenSach || bookInfo.TenSach || "",
          TacGia: loan.TacGia || bookInfo.TacGia || "",
          TheLoai: loan.TheLoai || bookInfo.TheLoai || "",
          LuotMuon: 0,
        };
      }
      statsByBook[code].LuotMuon += 1;
    });

    const top10 = Object.values(statsByBook)
      .sort((a, b) => b.LuotMuon - a.LuotMuon)
      .slice(0, 10)
      .map((item, idx) => ({
        Hang: idx + 1,
        ...item,
      }));

    return {
      headers: ["Hạng", "Mã sách", "Tên sách", "Tác giả", "Thể loại", "Lượt mượn"],
      rows: top10.map((r) => [
        r.Hang,
        r.MaSach,
        r.TenSach,
        r.TacGia,
        r.TheLoai,
        r.LuotMuon,
      ]),
      records: top10,
    };
  };

  const handleDownloadChart = async (chartItem, format = "csv") => {
    const actionId = `${chartItem.id}-${format}`;
    try {
      setExportingKey(actionId);
      const { headers, rows, records } = await buildChartDataset(chartItem.id);
      if (!records.length) {
        alert("Chưa có dữ liệu để xuất cho biểu đồ này!");
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const prefix = chartItem.filePrefix || chartItem.id;

      if (format === "json") {
        triggerFileDownload(
          JSON.stringify(records, null, 2),
          "application/json;charset=utf-8;",
          `${prefix}_${today}.json`
        );
      } else {
        triggerFileDownload(
          toCsv(headers, rows),
          "text/csv;charset=utf-8;",
          `${prefix}_${today}.csv`
        );
      }
    } catch (err) {
      console.error("Lỗi xuất dữ liệu biểu đồ:", err);
      alert("Lỗi khi tải dữ liệu biểu đồ. Vui lòng kiểm tra kết nối Backend!");
    } finally {
      setExportingKey("");
    }
  };

  return (
    <main className="overview-page">
      {/* FRAME 01: HEADING */}
      <section className="overview-heading">
        <div className="heading-content">
          <h1>TỔNG QUAN THƯ VIỆN</h1>
          <p>Các chỉ số và tình hình khai thác tài nguyên thư viện</p>
        </div>
      </section>

      {/* FRAME 02: NUMBER */}
      <section className="overview-number">
        <div className="tag1">
          <div className="number-text">
            <h2>Chỉ số hoạt động thư viện</h2>
          </div>

          <div className="number-content">
            {kpis.map((kpi) => (
              <div className="number-item" key={kpi.title}>
                <MetabaseKPI title={kpi.title} url={kpi.url} />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FRAME 03: CHART */}
      <section className="overview-chart">
        <div className="overview-tag">
          <div className="chart-text">
            <h2>Phân tích và đề xuất nổi bật</h2>
          </div>

          <div className="chart-content">
            {charts.map((item) => (
              <article
                className={`chart-item chart-item-${item.layout || "default"}`}
                key={item.title}
              >
                <div
                  className="chart-item-text"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "12px",
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h3 style={{ margin: 0 }}>{item.title}</h3>
                    <p style={{ margin: "4px 0 0" }}>{item.description}</p>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      gap: "6px",
                      flexShrink: 0,
                      flexWrap: "nowrap",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleDownloadChart(item, "csv")}
                      disabled={Boolean(exportingKey)}
                      className="btn-export-report-csv"
                      style={{
                        whiteSpace: "nowrap",
                        padding: "6px 10px",
                        fontSize: "12.5px",
                      }}
                    >
                      {exportingKey === `${item.id}-csv`
                        ? "Đang tải..."
                        : "⬇ .CSV"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadChart(item, "json")}
                      disabled={Boolean(exportingKey)}
                      className="btn-export-report-csv"
                      style={{
                        whiteSpace: "nowrap",
                        padding: "6px 10px",
                        fontSize: "12.5px",
                      }}
                    >
                      {exportingKey === `${item.id}-json`
                        ? "Đang tải..."
                        : "⬇ .JSON"}
                    </button>
                  </div>
                </div>

                <div className="chart-item-frame">
                  <iframe
                    title={item.title}
                    src={`${item.url}#bordered=false&titled=false`}
                    loading="lazy"
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>

                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Xem đầy đủ trên Metabase
                </a>
              </article>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}