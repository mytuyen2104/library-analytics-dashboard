import { useState } from "react";
import "../styles/DemandAnalysis.css";

const base = "https://dashboard.dashboardg4.click/public/question/";
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const charts = [
  {
    id: "demand-by-category",
    title: "Nhu cầu tài liệu theo thể loại",
    description:
      "Biểu đồ thể hiện chi tiết số lượng và tỷ trọng mượn sách theo từng thể loại chuyên ngành.",
    url: `${base}71ca7650-b6b6-4487-af3e-a818e38a83d9`,
    filePrefix: "Nhu_Cau_Theo_The_Loai",
  },
  {
    id: "demand-trend",
    title: "Xu hướng nhu cầu mượn tài liệu",
    description:
      "Theo dõi sự thay đổi và dịch chuyển nhu cầu mượn tài liệu giữa các nhóm ngành theo thời gian.",
    url: `${base}4d5ae813-403b-4729-9cc4-e2550e8ca2f1`,
    filePrefix: "Xu_Huong_Nhu_Cau_Muon",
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

export default function DemandAnalysis() {
  const [exportingKey, setExportingKey] = useState("");

  const buildChartDataset = async (chartId) => {
    const [loansRes, booksRes] = await Promise.all([
      fetch(`${API_URL}/muon-tra`),
      fetch(`${API_URL}/sach`),
    ]);

    if (!loansRes.ok) {
      throw new Error("Không thể lấy dữ liệu phiếu mượn từ máy chủ");
    }

    const loansData = await loansRes.json();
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
        headers: ["Thể loại / Chuyên ngành", "Số lượt mượn", "Tỷ trọng (%)"],
        rows: records.map((r) => [r.TheLoai, r.SoLuotMuon, r.TyTrongPhanTram]),
        records,
      };
    }

    const trendMap = {};
    loans.forEach((loan) => {
      const code = loan.MaSach || "";
      const period = parsePeriodKey(
        loan.NgayMuon || loan.NgayTao || loan.NgayDangKy
      );
      const category =
        loan.TheLoai || bookMap[code]?.TheLoai || "Chưa phân loại";
      const key = `${period}__${category}`;

      if (!trendMap[key]) {
        trendMap[key] = {
          ThoiGian: period,
          TheLoai: category,
          SoLuotMuon: 0,
        };
      }
      trendMap[key].SoLuotMuon += 1;
    });

    const records = Object.values(trendMap).sort((a, b) => {
      const timeCmp = a.ThoiGian.localeCompare(b.ThoiGian);
      if (timeCmp !== 0) return timeCmp;
      return b.SoLuotMuon - a.SoLuotMuon;
    });

    return {
      headers: ["Tháng / Năm", "Thể loại / Chuyên ngành", "Số lượt mượn"],
      rows: records.map((r) => [r.ThoiGian, r.TheLoai, r.SoLuotMuon]),
      records,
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
    <main className="demand-analysis-page">
      {/* FRAME 01: HEADING */}
      <section className="demand-analysis-heading">
        <div className="heading-content">
          <h1>PHÂN TÍCH NHU CẦU SỬ DỤNG TÀI LIỆU</h1>
          <p>
            Phân hệ tập trung bóc tách cơ cấu nhu cầu đọc và tra cứu tài liệu theo từng lĩnh vực, chuyên ngành đào tạo tại trường.
          </p>
        </div>
      </section>

      {/* FRAME 02: CHART */}
      <section className="demand-analysis-chart">
        <div className="demand-analysis-tag">
          <div className="chart-text">
            <h2>Thống kê chi tiết xu hướng học thuật</h2>
          </div>

          <div className="chart-content">
            {charts.map((item) => (
              <article className="chart-item" key={item.title}>
                <div
                  className="chart-item-text"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "12px",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <h3>{item.title}</h3>
                    <p>{item.description}</p>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => handleDownloadChart(item, "csv")}
                      disabled={Boolean(exportingKey)}
                      className="btn-export-report-csv"
                    >
                      {exportingKey === `${item.id}-csv`
                        ? "Đang tải..."
                        : "⬇ Tải .CSV"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadChart(item, "json")}
                      disabled={Boolean(exportingKey)}
                      className="btn-export-report-csv"
                    >
                      {exportingKey === `${item.id}-json`
                        ? "Đang tải..."
                        : "⬇ Tải .JSON"}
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