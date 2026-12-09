import { useState } from "react";
import "../styles/Borrowing.css";

const base = "https://dashboard.dashboardg4.click/public/question/";
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const charts = [
  {
    id: "loan-trend",
    title: "Xu hướng mượn sách theo tháng / năm",
    description:
      "Theo dõi sự biến động và xu hướng mượn sách của độc giả theo các mốc thời gian.",
    url: `${base}7f315243-8c82-4b68-a8c1-88de10ec368a`,
    filePrefix: "Xu_Huong_Muon_Sach",
  },
  {
    id: "top-10-books",
    title: "Top 10 sách được mượn nhiều nhất",
    description:
      "Thống kê 10 đầu sách có lượt mượn cao nhất, phản ánh mức độ quan tâm của độc giả.",
    url: `${base}d48d143f-e141-45ee-bfea-4e654d478555`,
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

export default function Borrowing() {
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
    <main className="borrowing-page">
      {/* FRAME 01: HEADING */}
      <section className="borrowing-heading">
        <div className="heading-content">
          <h1>PHÂN TÍCH HOẠT ĐỘNG MƯỢN TRẢ</h1>
          <p>
            Theo dõi xu hướng mượn sách và mức độ quan tâm của độc giả
            đối với tài liệu thư viện.
          </p>
        </div>
      </section>

      {/* FRAME 02: CHART */}
      <section className="borrowing-chart">
        <div className="borrowing-tag">
          <div className="chart-text">
            <h2>Thống kê chi tiết lượt mượn sách</h2>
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