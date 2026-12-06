import React, { useEffect, useState } from 'react';
import '../styles/StocktakingDisposalPage.css';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TRIMMED_API_URL = String(RAW_API_URL).trim().replace(/\/+$/, '');
const API_URL = TRIMMED_API_URL.endsWith('/api')
  ? TRIMMED_API_URL
  : `${TRIMMED_API_URL}/api`;

const STORAGE_KEY = 'lib_stocktaking_fallback_v1';

const DEFAULT_CATEGORIES = [
  { TheLoai: 'Công nghệ thông tin', SoDauSach: 0, TongBanHienCo: 0, DaThanhLy: 0 },
  { TheLoai: 'Kinh tế & Quản lý', SoDauSach: 0, TongBanHienCo: 0, DaThanhLy: 0 },
  { TheLoai: 'Khoa học cơ bản', SoDauSach: 0, TongBanHienCo: 0, DaThanhLy: 0 },
  { TheLoai: 'Văn học & Nghệ thuật', SoDauSach: 0, TongBanHienCo: 0, DaThanhLy: 0 },
];

const readLocal = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { categories: DEFAULT_CATEGORIES, disposalLogs: [] };
  } catch {
    return { categories: DEFAULT_CATEGORIES, disposalLogs: [] };
  }
};

const writeLocal = (payload) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {}
};

const downloadCsv = (filename, rows) => {
  const csvContent =
    '\uFEFF' +
    rows
      .map((r) =>
        r
          .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const escapeHtml = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const downloadExcel = (filename, headers, bodyRows) => {
  const thead = `<tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>`;
  const tbody = bodyRows
    .map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
    .join('');
  const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head><meta charset="UTF-8" /></head>
    <body><table border="1">${thead}${tbody}</table></body>
    </html>
  `;
  const blob = new Blob(['\uFEFF' + html], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const getCycleLabel = (log) => {
  const explicit = String(log.MaKy || log.Ky || log.LyDo || '').trim();
  if (explicit) return explicit;
  const ym = log.NgayTao ? String(log.NgayTao).slice(0, 7) : new Date().toISOString().slice(0, 7);
  return `Kiểm kê kỳ ${ym}`;
};

export default function StocktakingDisposalPage() {
  const [categories, setCategories] = useState([]);
  const [disposalLogs, setDisposalLogs] = useState([]);
  const [selectedCycle, setSelectedCycle] = useState('all');
  const [expandedCycles, setExpandedCycles] = useState({});
  const [rowEdits, setRowEdits] = useState({});
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const currentMonthCycle = `Kiểm kê kỳ ${new Date().toISOString().slice(0, 7)}`;

  const initRowEdits = (cats) => {
    const next = {};
    cats.forEach((c) => {
      next[c.TheLoai] = {
        soThucTe: Number(c.TongBanHienCo ?? 0),
        lyDo: currentMonthCycle,
      };
    });
    setRowEdits(next);
  };

  const resolveLogMetrics = (log) => {
    const matchedCat = categories.find((c) => c.TheLoai === log.TheLoai);
    const catSystemCount = Number(matchedCat?.TongBanHienCo ?? 0);
    const rawSystem =
      log.SoHeThong !== undefined && log.SoHeThong !== null
        ? Number(log.SoHeThong)
        : catSystemCount;

    const sysCount = rawSystem === 0 && catSystemCount > 0 ? catSystemCount : rawSystem;
    const actCount = Number(log.SoThucTe ?? log.SoLuongThanhLy ?? 0);
    const diff = actCount - sysCount;

    return { sysCount, actCount, diff };
  };

  const loadData = async ({ keepFeedback = false } = {}) => {
    setLoading(true);
    if (!keepFeedback) setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${API_URL}/kiem-ke`);
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('API chưa kết nối — đang dùng dữ liệu cục bộ');
      }
      if (!res.ok) throw new Error(data.message || 'Lỗi tải dữ liệu kiểm kê');

      const cats = Array.isArray(data.categories) ? data.categories : [];
      const logs = Array.isArray(data.disposalLogs) ? data.disposalLogs : [];
      writeLocal({ categories: cats, disposalLogs: logs });
      setCategories(cats);
      setDisposalLogs(logs);
      initRowEdits(cats);
    } catch (err) {
      const local = readLocal();
      const cats = local.categories?.length ? local.categories : DEFAULT_CATEGORIES;
      const logs = local.disposalLogs || [];
      setCategories(cats);
      setDisposalLogs(logs);
      initRowEdits(cats);
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const saveAuditRecord = async (catName, actualVal, reasonVal) => {
    const actualNum = Number(actualVal);
    if (!catName || Number.isNaN(actualNum) || actualNum < 0) {
      setFeedback({ type: 'error', text: 'Số sách thực tế phải là số nguyên lớn hơn hoặc bằng 0.' });
      return;
    }
    const cleanActual = Math.floor(actualNum);
    const matchedCat = categories.find((c) => c.TheLoai === catName);
    const systemCount = Number(matchedCat?.TongBanHienCo ?? 0);
    const diff = cleanActual - systemCount;
    const cleanReason = String(reasonVal || '').trim() || currentMonthCycle;

    setFeedback({ type: '', text: '' });

    try {
      const res = await fetch(`${API_URL}/kiem-ke/thanh-ly`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theLoai: catName,
          soLuongThanhLy: cleanActual,
          soThucTe: cleanActual,
          soHeThong: systemCount,
          chenhLech: diff,
          maKy: cleanReason,
          lyDo: cleanReason,
        }),
      });
      const text = await res.text();
      const data = JSON.parse(text);
      if (!res.ok) throw new Error(data.message || 'Lưu kỳ kiểm kê thất bại');

      const finalSys = data.soHeThong !== undefined ? Number(data.soHeThong) : systemCount;
      const finalDiff = cleanActual - finalSys;

      setExpandedCycles((prev) => ({ ...prev, [cleanReason]: true }));
      setFeedback({
        type: 'success',
        text: `Đã lưu vào nhóm "${cleanReason}" — ${catName}: Hệ thống ${finalSys}, Thực tế ${cleanActual}, Chênh lệch ${finalDiff >= 0 ? `+${finalDiff}` : finalDiff}.`,
      });
      await loadData({ keepFeedback: true });
    } catch {
      const local = readLocal();
      const cats = (local.categories?.length ? local.categories : DEFAULT_CATEGORIES).map((c) =>
        c.TheLoai === catName ? { ...c, SoThucTe: cleanActual } : c
      );
      const newEntry = {
        Id: Date.now(),
        MaKy: cleanReason,
        TheLoai: catName,
        SoHeThong: systemCount,
        SoThucTe: cleanActual,
        ChenhLech: diff,
        SoLuongThanhLy: cleanActual,
        LyDo: cleanReason,
        NgayTao: new Date().toISOString(),
      };
      const logs = [newEntry, ...(local.disposalLogs || [])];
      writeLocal({ categories: cats, disposalLogs: logs });
      setCategories(cats);
      setDisposalLogs(logs);
      setExpandedCycles((prev) => ({ ...prev, [cleanReason]: true }));
      setFeedback({
        type: 'success',
        text: `Đã lưu vào nhóm "${cleanReason}" — ${catName}: Hệ thống ${systemCount}, Thực tế ${cleanActual}, Chênh lệch ${diff >= 0 ? `+${diff}` : diff}.`,
      });
    }
  };

  const groupedCycles = React.useMemo(() => {
    const map = new Map();
    disposalLogs.forEach((log) => {
      const cycleName = getCycleLabel(log);
      if (!map.has(cycleName)) {
        map.set(cycleName, {
          cycleName,
          logs: [],
          latestDate: log.NgayTao ? String(log.NgayTao).slice(0, 10) : '-',
          totalSys: 0,
          totalActual: 0,
          totalDiff: 0,
        });
      }
      const grp = map.get(cycleName);
      const { sysCount, actCount, diff } = resolveLogMetrics(log);
      grp.logs.push(log);
      grp.totalSys += sysCount;
      grp.totalActual += actCount;
      grp.totalDiff += diff;
      const dStr = log.NgayTao ? String(log.NgayTao).slice(0, 10) : '';
      if (dStr && (!grp.latestDate || dStr > grp.latestDate)) {
        grp.latestDate = dStr;
      }
    });
    return Array.from(map.values());
  }, [disposalLogs, categories]);

  const cycleOptions = groupedCycles.map((g) => g.cycleName);

  const visibleGroups =
    selectedCycle === 'all'
      ? groupedCycles
      : groupedCycles.filter((g) => g.cycleName === selectedCycle);

  const toggleCycleExpand = (cycleName) => {
    setExpandedCycles((prev) => ({
      ...prev,
      [cycleName]: !prev[cycleName],
    }));
  };

  const getExportRowsForCycle = (targetCycle = 'all') => {
    const sourceGroups =
      targetCycle === 'all'
        ? groupedCycles
        : groupedCycles.filter((g) => g.cycleName === targetCycle);

    const headers = [
      'Kỳ',
      'Thể loại',
      'Số trên hệ thống',
      'Số thực tế thư viện',
      'Chênh lệch',
      'Thông tin / Lý do',
      'Ngày ghi nhận',
    ];

    const bodyRows = [];
    sourceGroups.forEach((grp) => {
      grp.logs.forEach((l) => {
        const { sysCount, actCount, diff } = resolveLogMetrics(l);
        bodyRows.push([
          grp.cycleName,
          l.TheLoai || '',
          sysCount,
          actCount,
          diff > 0 ? `+${diff}` : diff,
          l.LyDo || grp.cycleName,
          l.NgayTao ? String(l.NgayTao).slice(0, 10) : '',
        ]);
      });
    });

    return { headers, bodyRows };
  };

  const makeSuffix = (targetCycle = 'all') =>
    targetCycle === 'all'
      ? 'toan-bo'
      : targetCycle.replace(/[^a-zA-Z0-9-_]+/g, '-');

  const handleDownloadCsv = (targetCycle = 'all') => {
    const { headers, bodyRows } = getExportRowsForCycle(targetCycle);
    downloadCsv(
      `kiem-ke-${makeSuffix(targetCycle)}-${new Date().toISOString().slice(0, 10)}.csv`,
      [headers, ...bodyRows]
    );
  };

  const handleDownloadExcel = (targetCycle = 'all') => {
    const { headers, bodyRows } = getExportRowsForCycle(targetCycle);
    downloadExcel(
      `kiem-ke-${makeSuffix(targetCycle)}-${new Date().toISOString().slice(0, 10)}.xls`,
      headers,
      bodyRows
    );
  };

  const handleDeleteLog = async (id) => {
    if (!window.confirm('Xóa bản ghi chi tiết này khỏi kỳ?')) return;
    try {
      await fetch(`${API_URL}/kiem-ke/lich-su/${id}`, { method: 'DELETE' });
    } catch {}
    const nextLogs = disposalLogs.filter((l) => l.Id !== id);
    const local = readLocal();
    writeLocal({ ...local, disposalLogs: nextLogs });
    setDisposalLogs(nextLogs);
  };

  const handleDeleteByCycleOrAll = async (deleteAll = false, cycleOverride = null) => {
    const cycleToDelete = cycleOverride || selectedCycle;
    const targetLabel = deleteAll
      ? 'TOÀN BỘ lịch sử kiểm kê'
      : `nhóm lịch sử "${cycleToDelete}"`;

    if (!deleteAll && (!cycleToDelete || cycleToDelete === 'all')) {
      setFeedback({ type: 'error', text: 'Hãy chọn một kỳ cụ thể trước khi xóa theo kỳ.' });
      return;
    }
    if (!window.confirm(`Bạn có chắc muốn xóa ${targetLabel}?`)) return;

    try {
      const q = deleteAll ? '?all=true' : `?ky=${encodeURIComponent(cycleToDelete)}`;
      await fetch(`${API_URL}/kiem-ke/lich-su${q}`, { method: 'DELETE' });
    } catch {}

    const nextLogs = deleteAll
      ? []
      : disposalLogs.filter((l) => getCycleLabel(l) !== cycleToDelete);

    if (deleteAll) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {}
      setSelectedCycle('all');
    } else {
      const local = readLocal();
      writeLocal({ ...local, disposalLogs: nextLogs });
      if (selectedCycle === cycleToDelete) {
        setSelectedCycle('all');
      }
    }

    setDisposalLogs(nextLogs);
    setFeedback({ type: 'success', text: `Đã xóa ${targetLabel}.` });
  };

  return (
    <div className="stock-page">
      <div className="stock-header">
        <div>
          <h2 className="stock-title">Kiểm kê &amp; Thanh lý theo thể loại</h2>
          <p className="stock-subtitle">
            Đối chiếu số sách thực tế trên thư viện và số sách trên hệ thống, gom nhóm theo kỳ, tải báo cáo và quản lý lịch sử.
          </p>
        </div>
      </div>

      {feedback.text && (
        <div className={`stock-alert ${feedback.type === 'error' ? 'stock-alert--error' : 'stock-alert--success'}`}>
          {feedback.text}
        </div>
      )}

      {loading ? (
        <p>Đang tải dữ liệu kiểm kê...</p>
      ) : (
        <>
          <div className="stock-table-wrap">
            <table className="stock-table">
              <thead>
                <tr>
                  <th>Kỳ / Thể loại</th>
                  <th>Số đầu sách</th>
                  <th>Số trên hệ thống</th>
                  <th>Số thực tế thư viện</th>
                  <th>Thông tin / Lý do kỳ</th>
                  <th>Lưu kỳ</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((c) => {
                  const edit = rowEdits[c.TheLoai] || {
                    soThucTe: Number(c.TongBanHienCo ?? 0),
                    lyDo: currentMonthCycle,
                  };
                  return (
                    <tr key={c.TheLoai}>
                      <td className="stock-bold">{c.TheLoai}</td>
                      <td>{c.SoDauSach}</td>
                      <td>{c.TongBanHienCo}</td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          value={edit.soThucTe}
                          onChange={(e) =>
                            setRowEdits((prev) => ({
                              ...prev,
                              [c.TheLoai]: { ...edit, soThucTe: e.target.value },
                            }))
                          }
                          className="stock-input stock-input--sm"
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          value={edit.lyDo}
                          onChange={(e) =>
                            setRowEdits((prev) => ({
                              ...prev,
                              [c.TheLoai]: { ...edit, lyDo: e.target.value },
                            }))
                          }
                          placeholder="Tên kỳ / Ghi chú kiểm kê..."
                          className="stock-input stock-input--inline"
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => saveAuditRecord(c.TheLoai, edit.soThucTe, edit.lyDo)}
                          className="stock-btn-save-row"
                        >
                          Lưu
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <h3 className="stock-section-title">Lịch sử kỳ kiểm kê &amp; thanh lý đã lưu</h3>

          <div className="stock-card stock-history-toolbar">
            <select
              value={selectedCycle}
              onChange={(e) => setSelectedCycle(e.target.value)}
              className="stock-select"
            >
              <option value="all">Xem tất cả ({groupedCycles.length} kỳ)</option>
              {cycleOptions.map((cy) => (
                <option key={cy} value={cy}>
                  {cy}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => handleDownloadCsv('all')}
              disabled={!disposalLogs.length}
              className="stock-btn-download"
            >
              Tải tất cả (.CSV)
            </button>

            <button
              type="button"
              onClick={() => handleDownloadExcel('all')}
              disabled={!disposalLogs.length}
              className="stock-btn"
            >
              Tải tất cả (.XLS)
            </button>

            <button
              type="button"
              onClick={() => handleDeleteByCycleOrAll(true)}
              disabled={!disposalLogs.length}
              className="stock-btn-save-row"
            >
              Xóa tất cả
            </button>
          </div>

          <div className="stock-table-wrap">
            <table className="stock-table">
              <thead>
                <tr>
                  <th>Kỳ kiểm kê</th>
                  <th>Số thể loại</th>
                  <th>Tổng hệ thống</th>
                  <th>Tổng thực tế</th>
                  <th>Chênh lệch</th>
                  <th>Ngày ghi nhận</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {visibleGroups.length === 0 ? (
                  <tr>
                    <td colSpan="7">Chưa có kỳ kiểm kê / thanh lý nào được lưu.</td>
                  </tr>
                ) : (
                  visibleGroups.map((grp) => {
                    const isOpen = !!expandedCycles[grp.cycleName];
                    return (
                      <React.Fragment key={grp.cycleName}>
                        <tr
                          style={{ background: '#f8fafc', cursor: 'pointer' }}
                          onClick={() => toggleCycleExpand(grp.cycleName)}
                        >
                          <td className="stock-bold">
                            {isOpen ? '▾ ' : '▸ '}
                            {grp.cycleName}
                          </td>
                          <td>{grp.logs.length} thể loại</td>
                          <td>{grp.totalSys}</td>
                          <td className="stock-bold">{grp.totalActual}</td>
                          <td>{grp.totalDiff > 0 ? `+${grp.totalDiff}` : grp.totalDiff}</td>
                          <td>{grp.latestDate}</td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                onClick={() => toggleCycleExpand(grp.cycleName)}
                                className="stock-btn-download"
                              >
                                {isOpen ? 'Thu gọn' : 'Mở kỳ'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadCsv(grp.cycleName)}
                                className="stock-btn-download"
                              >
                                Tải CSV
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadExcel(grp.cycleName)}
                                className="stock-btn-save-row"
                              >
                                Tải Excel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteByCycleOrAll(false, grp.cycleName)}
                                className="stock-btn-save-row"
                              >
                                Xóa kỳ
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isOpen &&
                          grp.logs.map((log) => {
                            const { sysCount, actCount, diff } = resolveLogMetrics(log);
                            return (
                              <tr key={log.Id}>
                                <td style={{ paddingLeft: 28 }}>{log.TheLoai}</td>
                                <td>1 thể loại</td>
                                <td>{sysCount}</td>
                                <td className="stock-bold">{actCount}</td>
                                <td>{diff > 0 ? `+${diff}` : diff}</td>
                                <td>{log.NgayTao ? String(log.NgayTao).slice(0, 10) : '-'}</td>
                                <td>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteLog(log.Id)}
                                    className="stock-btn-save-row"
                                  >
                                    Xóa
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}