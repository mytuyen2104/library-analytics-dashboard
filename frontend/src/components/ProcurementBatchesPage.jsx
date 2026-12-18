import React, { useEffect, useState, useCallback, useRef } from 'react';
import '../styles/ProcurementBatchesPage.css';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TRIMMED_API_URL = String(RAW_API_URL).trim().replace(/\/+$/, '');
const API_URL = TRIMMED_API_URL.endsWith('/api')
  ? TRIMMED_API_URL
  : `${TRIMMED_API_URL}/api`;

const PERIODS_KEY = 'lib_import_periods_v1';
const ACTIVE_PERIOD_META_KEY = 'lib_active_import_period_meta_v1';
const PERIODS_UPDATED_EVENT = 'lib-import-periods-updated';

const getCurrentMonthKey = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
};

const getDefaultBatchName = (monthKey = getCurrentMonthKey()) =>
  `Kỳ nhập sách ${monthKey}`;

const getInitialPeriodName = () => {
  const currentMonth = getCurrentMonthKey();
  const fallbackName = getDefaultBatchName(currentMonth);
  try {
    const raw = localStorage.getItem(ACTIVE_PERIOD_META_KEY);
    if (!raw) return fallbackName;
    const meta = JSON.parse(raw);
    if (meta && meta.monthKey === currentMonth && String(meta.name || '').trim()) {
      return String(meta.name).trim();
    }
    return fallbackName;
  } catch {
    return fallbackName;
  }
};

const saveActivePeriodMeta = (name) => {
  const currentMonth = getCurrentMonthKey();
  const cleanName = String(name || '').trim() || getDefaultBatchName(currentMonth);
  try {
    localStorage.setItem(
      ACTIVE_PERIOD_META_KEY,
      JSON.stringify({ monthKey: currentMonth, name: cleanName })
    );
  } catch {}
};

const readPeriodsLocal = () => {
  try {
    const raw = localStorage.getItem(PERIODS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writePeriodsLocal = (list) => {
  try {
    localStorage.setItem(PERIODS_KEY, JSON.stringify(list));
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

const getBatchGroupKey = (b) =>
  String(b.TenDot || b.MaDot || getDefaultBatchName()).trim();

export default function ProcurementBatchesPage() {
  const [batches, setBatches] = useState([]);
  const [expandedBatches, setExpandedBatches] = useState({});
  const [tenDot, setTenDot] = useState(() => getInitialPeriodName());
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);
  const downloadMenuRef = useRef(null);

  const getItemKey = (b, idx = 0) =>
    String(b.Id ?? `${getBatchGroupKey(b)}::${b.MaSach || 'ITEM'}::${idx}`);

  const refreshFromStorage = useCallback(() => {
    const expectedPeriod = getInitialPeriodName();
    setTenDot((prev) => {
      const currentMonth = getCurrentMonthKey();
      const defaultName = getDefaultBatchName(currentMonth);
      if (!prev.trim() || prev.trim() === defaultName || !prev.includes(currentMonth)) {
        return expectedPeriod;
      }
      return prev;
    });

    const localRows = readPeriodsLocal().filter(
      (x) => String(x.MaSach || '').trim() !== ''
    );
    setBatches(localRows);
    if (localRows.length > 0) {
      const firstKey = getBatchGroupKey(localRows[0]);
      setExpandedBatches((prev) =>
        Object.keys(prev).length === 0 ? { [firstKey]: true } : prev
      );
    }
  }, []);

  useEffect(() => {
    refreshFromStorage();
    window.addEventListener(PERIODS_UPDATED_EVENT, refreshFromStorage);
    window.addEventListener('focus', refreshFromStorage);
    return () => {
      window.removeEventListener(PERIODS_UPDATED_EVENT, refreshFromStorage);
      window.removeEventListener('focus', refreshFromStorage);
    };
  }, [refreshFromStorage]);

  useEffect(() => {
    saveActivePeriodMeta(tenDot);
  }, [tenDot]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target)) {
        setShowDownloadMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const groupedBatches = React.useMemo(() => {
    const map = new Map();
    batches.forEach((b) => {
      const cleanCode = String(b.MaSach || '').trim();
      if (!cleanCode) return;
      const batchName = getBatchGroupKey(b);
      if (!map.has(batchName)) {
        map.set(batchName, {
          batchName,
          maDot: b.MaDot || batchName,
          items: [],
          totalQty: 0,
        });
      }
      const grp = map.get(batchName);
      const qty = Math.max(1, Number(b.SoLuongNhap ?? 1));

      grp.items.push({
        ...b,
        MaSach: cleanCode,
        TenSach: b.TenSach || 'Sách nhập kho',
        SoLuongNhap: qty,
      });
      grp.totalQty += qty;
    });
    return Array.from(map.values());
  }, [batches]);

  const toggleExpand = (batchName) => {
    setExpandedBatches((prev) => ({ ...prev, [batchName]: !prev[batchName] }));
  };

  const handleDeleteBatchGroup = async (grp) => {
    if (!window.confirm(`Xóa "${grp.batchName}" và toàn bộ sách bên trong?`)) return;
    setFeedback({ type: '', text: '' });
    try {
      await fetch(`${API_URL}/dot-nhap/${encodeURIComponent(grp.maDot)}`, {
        method: 'DELETE',
      });
    } catch {}
    const nextBatches = batches.filter((b) => getBatchGroupKey(b) !== grp.batchName);
    writePeriodsLocal(nextBatches);
    setBatches(nextBatches);
    setFeedback({ type: 'success', text: `Đã xóa "${grp.batchName}".` });
  };

  const handleDeleteSingleItem = (grp, item, idx) => {
    if (!window.confirm(`Xóa sách ${item.MaSach} khỏi "${grp.batchName}"?`)) return;
    const targetKey = getItemKey(item, idx);
    const nextBatches = batches.filter((b, i) => getItemKey(b, i) !== targetKey);
    writePeriodsLocal(nextBatches);
    setBatches(nextBatches);
  };

  const buildExportData = (targetBatchName = null) => {
    const sourceGroups = targetBatchName
      ? groupedBatches.filter((g) => g.batchName === targetBatchName)
      : groupedBatches;

    const headers = ['Tên kỳ nhập sách', 'Mã kỳ', 'Mã sách', 'Tên sách', 'Số lượng đã nhập'];
    const bodyRows = [];
    sourceGroups.forEach((grp) => {
      grp.items.forEach((item) => {
        bodyRows.push([
          grp.batchName,
          grp.maDot,
          item.MaSach || '',
          item.TenSach || '',
          item.SoLuongNhap,
        ]);
      });
    });
    return { headers, bodyRows };
  };

  const handleDownloadCsv = (targetBatchName = null) => {
    const { headers, bodyRows } = buildExportData(targetBatchName);
    const suffix = targetBatchName
      ? targetBatchName.replace(/[^a-zA-Z0-9-_]+/g, '-')
      : 'tat-ca-ky';
    downloadCsv(`ky-nhap-sach-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`, [
      headers,
      ...bodyRows,
    ]);
    setShowDownloadMenu(false);
  };

  const handleDownloadExcel = (targetBatchName = null) => {
    const { headers, bodyRows } = buildExportData(targetBatchName);
    const suffix = targetBatchName
      ? targetBatchName.replace(/[^a-zA-Z0-9-_]+/g, '-')
      : 'tat-ca-ky';
    downloadExcel(
      `ky-nhap-sach-${suffix}-${new Date().toISOString().slice(0, 10)}.xls`,
      headers,
      bodyRows
    );
    setShowDownloadMenu(false);
  };

  return (
    <div className="proc-page">
      <div className="proc-header">
        <div>
          <h2 className="proc-title">Kỳ nhập sách</h2>
          <p className="proc-subtitle">
            Tự động tổng hợp sách và số lượng đã nhập từ tab Kho sách vào từng kỳ (số lượng đã nhập được khóa cố định theo thực tế nhập kho).
          </p>
        </div>
      </div>

      <div
        className="proc-card"
        style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}
      >
        <span className="proc-bold">Kỳ nhập đang chọn:</span>
        <input
          type="text"
          value={tenDot}
          onChange={(e) => setTenDot(e.target.value)}
          placeholder={getDefaultBatchName()}
          className="proc-input"
          style={{ maxWidth: 340 }}
        />
      </div>

      {feedback.text && (
        <div
          className={`proc-alert ${
            feedback.type === 'error' ? 'proc-alert--error' : 'proc-alert--success'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          marginTop: 20,
          marginBottom: 12,
        }}
      >
        <h3 className="proc-section-title" style={{ margin: 0 }}>
          Danh sách các kỳ nhập sách
        </h3>

        <div ref={downloadMenuRef} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setShowDownloadMenu((prev) => !prev)}
            disabled={!groupedBatches.length}
            className="proc-btn-download"
          >
            ↓ Tải tất cả kỳ ▾
          </button>

          {showDownloadMenu && (
            <div
              style={{
                position: 'absolute',
                right: 0,
                top: 'calc(100% + 6px)',
                background: '#fff',
                border: '1px solid #cbd5e1',
                borderRadius: 8,
                boxShadow: '0 8px 20px rgba(15, 23, 42, 0.12)',
                minWidth: 180,
                zIndex: 20,
                overflow: 'hidden',
              }}
            >
              <button
                type="button"
                onClick={() => handleDownloadExcel()}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '10px 14px',
                  background: 'transparent',
                  border: 'none',
                  borderBottom: '1px solid #f1f5f9',
                  cursor: 'pointer',
                  fontSize: 14,
                }}
              >
                Tải file Excel (.XLS)
              </button>
              <button
                type="button"
                onClick={() => handleDownloadCsv()}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '10px 14px',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 14,
                }}
              >
                Tải file CSV (.CSV)
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="proc-table-wrap">
        <table className="proc-table">
          <thead>
            <tr>
              <th>Kỳ nhập / Mã sách</th>
              <th>Tên sách đã nhập / Số đầu sách</th>
              <th>Số lượng nhập</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {groupedBatches.length === 0 ? (
              <tr>
                <td colSpan="4">
                  Chưa có sách nào được nhập vào kỳ. Hãy sang tab Kho sách để thêm sách hoặc bấm + Nhập thêm.
                </td>
              </tr>
            ) : (
              groupedBatches.map((grp) => {
                const isOpen = !!expandedBatches[grp.batchName];
                return (
                  <React.Fragment key={grp.batchName}>
                    <tr
                      style={{ background: '#f8fafc', cursor: 'pointer' }}
                      onClick={() => toggleExpand(grp.batchName)}
                    >
                      <td className="proc-bold">
                        {isOpen ? '▾ ' : '▸ '}
                        {grp.batchName}
                      </td>
                      <td>{grp.items.length} đầu sách</td>
                      <td className="proc-bold">{grp.totalQty} quyển</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="proc-actions-cell">
                          <button
                            type="button"
                            onClick={() => toggleExpand(grp.batchName)}
                            className="proc-btn-mini"
                          >
                            {isOpen ? 'Thu gọn' : 'Mở kỳ'}
                          </button>
                          {isOpen && (
                            <button
                              type="button"
                              onClick={() => handleDownloadExcel(grp.batchName)}
                              className="proc-btn-mini"
                            >
                              Tải kỳ
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteBatchGroup(grp)}
                            className="proc-btn-mini"
                          >
                            Xóa kỳ
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isOpen &&
                      grp.items.map((item, idx) => (
                        <tr key={getItemKey(item, idx)}>
                          <td style={{ paddingLeft: 28 }} className="proc-bold">
                            {item.MaSach}
                          </td>
                          <td>
                            <strong>{item.TenSach}</strong>
                          </td>
                          <td className="proc-bold">{item.SoLuongNhap} quyển</td>
                          <td>
                            <button
                              type="button"
                              onClick={() => handleDeleteSingleItem(grp, item, idx)}
                              className="proc-btn-mini"
                            >
                              Xóa
                            </button>
                          </td>
                        </tr>
                      ))}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
