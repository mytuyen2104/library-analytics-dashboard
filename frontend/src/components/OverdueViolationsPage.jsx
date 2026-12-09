import React, { useEffect, useRef, useState } from 'react';
import '../styles/OverdueViolationsPage.css';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TRIMMED_API_URL = String(RAW_API_URL).trim().replace(/\/+$/, '');
const API_URL = TRIMMED_API_URL.endsWith('/api')
  ? TRIMMED_API_URL
  : `${TRIMMED_API_URL}/api`;

const STATUS_FILTER_OPTIONS = [
  'Tất cả',
  'Chưa liên hệ',
  'Đã nhắc nhở',
  'Đã xử lý',
];

const STATUS_EDIT_OPTIONS = [
  'Chưa liên hệ',
  'Đã nhắc nhở',
  'Đã xử lý',
];

const STATUS_SORT_PRIORITY = {
  'Chưa liên hệ': 0,
  'Đã nhắc nhở': 1,
  'Đã xử lý': 2,
};

const RETURNED_LOANS_STORAGE_KEY = 'lib_returned_overdue_loans_v1';
const RETURNED_SETTLED_NOTE = 'Đã trả sách và thanh toán mức phạt';
const FINE_PER_DAY = 1000;
const PAGE_SIZE = 25;

const getReturnedLoansMap = () => {
  try {
    const raw = localStorage.getItem(RETURNED_LOANS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const parseLocalDateOnly = (val) => {
  if (!val) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return new Date(val.getFullYear(), val.getMonth(), val.getDate());
  }
  const str = String(val).trim();
  const ymdMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    return new Date(
      Number(ymdMatch[1]),
      Number(ymdMatch[2]) - 1,
      Number(ymdMatch[3])
    );
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

const getEffectiveDueDate = (row) =>
  row?.HanTraSauGiaHan ||
  row?.NgayHanTraMoi ||
  row?.HanTraMoi ||
  row?.HanTra ||
  null;

// Chỉ coi là "đã trả sách" khi mã phiếu nằm trong danh sách phiếu vừa được trả
// hoặc trạng thái gốc của phiếu là "Đã trả"
const isBookReturned = (row) => {
  const code = String(row?.MaMuon || '').trim().toUpperCase();
  const returnedMap = getReturnedLoansMap();
  if (code && returnedMap[code]) return true;

  const statusText = String(row?.TrangThai || '').trim().toLowerCase();
  return statusText === 'đã trả';
};

const getOverdueDaysAndFine = (row, now = new Date()) => {
  const effectiveDueRaw = getEffectiveDueDate(row);
  const dueMidnight = parseLocalDateOnly(effectiveDueRaw);
  const code = String(row?.MaMuon || '').trim().toUpperCase();
  const returnedMap = getReturnedLoansMap();
  const returned = isBookReturned(row);

  const returnedAtRaw =
    returnedMap[code]?.returnedAt || row?.NgayTraThucTe || row?.NgayTra || null;
  const returnedMidnight =
    returned && returnedAtRaw ? parseLocalDateOnly(returnedAtRaw) : null;

  const endMidnight =
    returned && returnedMidnight
      ? returnedMidnight
      : new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const msPerDay = 1000 * 60 * 60 * 24;
  let computedDays = 0;

  if (dueMidnight) {
    computedDays = Math.max(
      0,
      Math.floor((endMidnight.getTime() - dueMidnight.getTime()) / msPerDay)
    );
  }

  const overdueDays = dueMidnight
    ? computedDays
    : Math.max(0, Number(row?.SoNgayTreHan ?? row?.SoNgayTre ?? 0));
  const fineAmount = overdueDays * FINE_PER_DAY;

  return {
    overdueDays,
    fineAmount,
    effectiveDueRaw,
    returnedAtRaw,
  };
};

// Chỉ cập nhật sang "Đã xử lý" và tự điền mô tả cho đúng phiếu đã được trả sách
const applyReturnSettlement = (row) => {
  if (!isBookReturned(row)) {
    return {
      ...row,
      TrangThaiXuLy: row?.TrangThaiXuLy || 'Chưa liên hệ',
      GhiChu: row?.GhiChu || '',
    };
  }

  const currentNote = String(row?.GhiChu || '').trim();
  return {
    ...row,
    TrangThaiXuLy: 'Đã xử lý',
    GhiChu: currentNote || RETURNED_SETTLED_NOTE,
  };
};

// Chưa liên hệ -> Đã nhắc nhở -> Đã xử lý (đẩy xuống cuối)
const sortByHandlingStatus = (list) =>
  [...list].sort((a, b) => {
    const pa = STATUS_SORT_PRIORITY[a.TrangThaiXuLy] ?? 99;
    const pb = STATUS_SORT_PRIORITY[b.TrangThaiXuLy] ?? 99;
    if (pa !== pb) return pa - pb;

    const daysA = getOverdueDaysAndFine(a).overdueDays;
    const daysB = getOverdueDaysAndFine(b).overdueDays;
    return daysB - daysA;
  });

const formatVnd = (amount) =>
  `${Math.max(0, Number(amount || 0)).toLocaleString('vi-VN')}đ`;

const cleanEmailText = (val) => {
  if (!val) return 'Chưa cập nhật';
  const s = String(val).trim();
  if (
    !s ||
    s === '-' ||
    s.toLowerCase() === 'null' ||
    s.includes('Chua c?p nh?t') ||
    s.includes('Chưa c?p nh?t')
  ) {
    return 'Chưa cập nhật';
  }
  return s;
};

const formatDateTime = (val) => {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).replace('T', ' ').slice(0, 19);
  return d.toLocaleString('vi-VN');
};

const escapeCsvField = (v) => {
  const s = String(v ?? '');
  return `"${s.replace(/"/g, '""')}"`;
};

const escapeHtmlCell = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export default function OverdueViolationsPage() {
  const pageRef = useRef(null);
  const [items, setItems] = useState([]);
  const [blockedReaders, setBlockedReaders] = useState([]);
  const [statusFilter, setStatusFilter] = useState('Tất cả');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [edits, setEdits] = useState({});
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // State cho modal Lịch sử
  const [showHistory, setShowHistory] = useState(false);
  const [historyList, setHistoryList] = useState([]);
  const [historyMonths, setHistoryMonths] = useState([]);
  const [historyMonth, setHistoryMonth] = useState('all');
  const [historyKeyword, setHistoryKeyword] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);

  const fetchOverdue = async (
    nextStatus = statusFilter,
    nextKeyword = keyword,
    { keepFeedback = false } = {}
  ) => {
    setLoading(true);
    if (!keepFeedback) {
      setFeedback({ type: '', text: '' });
    }
    try {
      const params = new URLSearchParams({
        trangThai: nextStatus,
        q: nextKeyword.trim(),
      });
      const url = `${API_URL}/qua-han?${params.toString()}`;
      const [res, resLoans] = await Promise.all([
        fetch(url),
        fetch(`${API_URL}/muon-tra`),
      ]);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Lỗi tải dữ liệu quá hạn');

      const activeItems = Array.isArray(data.items) ? data.items : [];
      const existingCodes = new Set(
        activeItems.map((r) => String(r.MaMuon || '').trim().toUpperCase())
      );

      let settledOverdueItems = [];
      if (resLoans.ok) {
        const allLoans = await resLoans.json();
        const returnedMap = getReturnedLoansMap();
        if (Array.isArray(allLoans)) {
          settledOverdueItems = allLoans
            .filter((loan) => {
              const code = String(loan.MaMuon || '').trim().toUpperCase();
              if (!code || existingCodes.has(code)) return false;

              const isReturned =
                String(loan.TrangThai || '').trim().toLowerCase() === 'đã trả' ||
                Boolean(parseLocalDateOnly(loan.NgayTra));
              if (!isReturned) return false;

              const dueDate = parseLocalDateOnly(getEffectiveDueDate(loan));
              const returnDate = parseLocalDateOnly(loan.NgayTra);
              const wasOverdue =
                Boolean(returnedMap[code]) ||
                (dueDate && returnDate && returnDate > dueDate);

              if (!wasOverdue) return false;

              const kw = nextKeyword.trim().toLowerCase();
              if (!kw) return true;
              return (
                code.toLowerCase().includes(kw) ||
                String(loan.MaDocGia || '').toLowerCase().includes(kw) ||
                String(loan.MaSach || '').toLowerCase().includes(kw) ||
                String(loan.TenSach || '').toLowerCase().includes(kw)
              );
            })
            .map((loan) => ({
              ...loan,
              TrangThaiXuLy: 'Đã xử lý',
              GhiChu: String(loan.GhiChu || '').trim() || RETURNED_SETTLED_NOTE,
            }));
        }
      }

      const combinedRaw = [...activeItems, ...settledOverdueItems].filter((row) => {
        if (!nextStatus || nextStatus === 'Tất cả') return true;
        const settledRow = applyReturnSettlement(row);
        return settledRow.TrangThaiXuLy === nextStatus;
      });

      const list = sortByHandlingStatus(combinedRaw.map(applyReturnSettlement));
      const blocked = Array.isArray(data.blockedReaders) ? data.blockedReaders : [];

      setItems(list);
      setBlockedReaders(blocked);
      setPage(1);

      const nextEdits = {};
      list.forEach((row) => {
        nextEdits[row.MaMuon] = {
          trangThaiXuLy: row.TrangThaiXuLy || 'Chưa liên hệ',
          ghiChu: row.GhiChu || '',
        };
      });
      setEdits(nextEdits);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  const fetchHistory = async (q = historyKeyword, m = historyMonth) => {
    setHistoryLoading(true);
    try {
      const params = new URLSearchParams({
        q: q.trim(),
        month: m || 'all',
      });
      const res = await fetch(`${API_URL}/qua-han/lich-su?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Lỗi tải lịch sử');

      const list = Array.isArray(data.history) ? data.history : [];
      const currentYm = new Date().toISOString().slice(0, 7);
      const dbMonths = Array.isArray(data.months) ? data.months : [];
      const mergedMonths = Array.from(new Set([currentYm, ...dbMonths])).sort().reverse();

      setHistoryList(list);
      setHistoryMonths(mergedMonths);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    fetchOverdue('Tất cả', '');
  }, []);

  useEffect(() => {
    if (feedback.text && pageRef.current) {
      pageRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [feedback.text]);

  const handleOpenHistory = () => {
    setShowHistory(true);
    fetchHistory(historyKeyword, historyMonth);
  };

  const getExportSuffix = () =>
    historyMonth && historyMonth !== 'all' ? `thang-${historyMonth}` : 'toan-bo';

  const buildHistoryRows = () =>
    historyList.map((h) => {
      const { overdueDays, fineAmount } = getOverdueDaysAndFine(h);
      return {
        'Thời gian': formatDateTime(h.NgayThucHien),
        'Mã phiếu': h.MaMuon || '',
        'Mã độc giả': h.MaDocGia || '',
        'Email': cleanEmailText(h.Email),
        'Mã sách': h.MaSach || '',
        'Tên sách': h.TenSach || '',
        'Số ngày trễ': overdueDays,
        'Phí phạt': formatVnd(fineAmount),
        'Trạng thái xử lý': h.TrangThaiXuLy || '',
        'Ghi chú': h.GhiChu || '',
        'Trạng thái email': h.TrangThaiGuiEmail || '',
      };
    });

  const handleExportCsv = () => {
    const rows = buildHistoryRows();
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const csvLines = [
      headers.map(escapeCsvField).join(','),
      ...rows.map((r) => headers.map((col) => escapeCsvField(r[col])).join(',')),
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lich-su-qua-han-${getExportSuffix()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = () => {
    const rows = buildHistoryRows();
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const thead = `<tr>${headers.map((h) => `<th>${escapeHtmlCell(h)}</th>`).join('')}</tr>`;
    const tbody = rows
      .map(
        (r) =>
          `<tr>${headers.map((col) => `<td>${escapeHtmlCell(r[col])}</td>`).join('')}</tr>`
      )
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
    const a = document.createElement('a');
    a.href = url;
    a.download = `lich-su-qua-han-${getExportSuffix()}.xls`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteHistoryItem = async (id) => {
    if (!window.confirm('Bạn có chắc muốn xóa bản ghi lịch sử này?')) return;
    try {
      const res = await fetch(`${API_URL}/qua-han/lich-su/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Xóa thất bại');
      await fetchHistory(historyKeyword, historyMonth);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleDeleteHistoryBulk = async (deleteAll = false) => {
    const targetLabel = deleteAll
      ? 'TOÀN BỘ lịch sử xử lý quá hạn'
      : `lịch sử tháng ${historyMonth}`;
    if (!deleteAll && (!historyMonth || historyMonth === 'all')) {
      setFeedback({ type: 'error', text: 'Hãy chọn một tháng cụ thể trước khi xóa theo tháng.' });
      return;
    }
    if (!window.confirm(`Bạn có chắc muốn xóa ${targetLabel}?`)) return;

    try {
      const query = deleteAll
        ? '?all=true'
        : `?month=${encodeURIComponent(historyMonth)}`;
      const res = await fetch(`${API_URL}/qua-han/lich-su${query}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Xóa lịch sử thất bại');

      const nextMonth = deleteAll ? 'all' : historyMonth;
      if (deleteAll) {
        setHistoryMonth('all');
      }
      await fetchHistory(historyKeyword, nextMonth);
      setFeedback({ type: 'success', text: data.message || `Đã xóa ${targetLabel}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleFilterSubmit = (e) => {
    if (e) e.preventDefault();
    fetchOverdue(statusFilter, keyword);
  };

  const handleReset = () => {
    setStatusFilter('Tất cả');
    setKeyword('');
    fetchOverdue('Tất cả', '');
  };

  const handleSaveRow = async (maMuon) => {
    const current = edits[maMuon] || { trangThaiXuLy: 'Chưa liên hệ', ghiChu: '' };
    const matchedRow = items.find((r) => r.MaMuon === maMuon);
    try {
      const res = await fetch(`${API_URL}/qua-han/${encodeURIComponent(maMuon)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(current),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Cập nhật thất bại');

      const info = data.item || matchedRow;
      const { overdueDays, fineAmount } = getOverdueDaysAndFine(info || matchedRow || {});
      const bookSummary = info
        ? ` — Sách quá hạn: "${info.TenSach}" (${info.MaSach}), độc giả ${info.MaDocGia}, trễ ${overdueDays} ngày, phí phạt: ${formatVnd(fineAmount)}, hạn/trả: ${info.NgayTra ? String(info.NgayTra).slice(0, 10) : '-'}`
        : '';

      let mailStatus = '';
      if (current.trangThaiXuLy === 'Đã nhắc nhở') {
        mailStatus = data.emailResult?.sent
          ? ` | Đã gửi nhắc nhở quá hạn tới ${data.emailResult.to}`
          : ` | Chưa gửi email nhắc nhở (${data.emailResult?.reason || 'không rõ nguyên nhân'})`;
      }

      setFeedback({
        type: current.trangThaiXuLy === 'Đã nhắc nhở' && !data.emailResult?.sent ? 'error' : 'success',
        text: `${data.message || `Đã cập nhật phiếu ${maMuon}`}${bookSummary}${mailStatus}`,
      });

      await fetchOverdue(statusFilter, keyword, { keepFeedback: true });
      if (showHistory) {
        await fetchHistory(historyKeyword, historyMonth);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const unresolvedCount = items.filter((r) => r.TrangThaiXuLy !== 'Đã xử lý').length;

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleItems = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="overdue-page" ref={pageRef}>
      <div className="overdue-header">
        <h2 className="overdue-title">Quản lý Quá hạn &amp; Xử lý vi phạm</h2>
        <p className="overdue-subtitle">
          Theo dõi phiếu quá hạn, số ngày trễ, phí phạt (+1.000đ/ngày kể từ ngày bắt buộc trả hoặc hạn trả mới sau khi gia hạn), trạng thái/ghi chú xử lý và danh sách độc giả đang bị hạn chế mượn mới.
        </p>
      </div>

      <div className="overdue-stats">
        <div className="overdue-stat-card">
          <div className="overdue-stat-label">Phiếu quá hạn đang hiển thị</div>
          <div className="overdue-stat-value">{items.length}</div>
        </div>
        <div className="overdue-stat-card overdue-stat-card--danger">
          <div className="overdue-stat-label">Chưa giải quyết</div>
          <div className="overdue-stat-value">{unresolvedCount}</div>
        </div>
        <div className="overdue-stat-card overdue-stat-card--warn">
          <div className="overdue-stat-label">Độc giả vướng quá hạn</div>
          <div className="overdue-stat-value">{blockedReaders.length}</div>
        </div>
      </div>

      <form onSubmit={handleFilterSubmit} className="overdue-filter-bar">
        <select
          value={statusFilter}
          onChange={(e) => {
            const val = e.target.value;
            setStatusFilter(val);
            fetchOverdue(val, keyword);
          }}
          className="overdue-select"
        >
          {STATUS_FILTER_OPTIONS.map((st) => (
            <option key={st} value={st}>
              Trạng thái: {st}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="Tìm mã phiếu, mã độc giả, tên sách..."
          className="overdue-input"
        />

        <button type="submit" className="overdue-btn-primary">
          Lọc / Tìm kiếm
        </button>

        <button type="button" onClick={handleReset} className="overdue-btn-secondary">
          Đặt lại
        </button>

        <div className="overdue-filter-actions">
          <button type="button" onClick={handleOpenHistory} className="overdue-btn-secondary">
            Lịch sử
          </button>
        </div>
      </form>

      {feedback.text && (
        <div className={`overdue-alert ${feedback.type === 'error' ? 'overdue-alert--error' : 'overdue-alert--success'}`}>
          {feedback.text}
        </div>
      )}

      {loading ? (
        <p>Đang tải danh sách quá hạn...</p>
      ) : (
        <>
          <div className="overdue-table-wrap">
            <table className="overdue-table">
              <thead>
                <tr>
                  <th>Mã phiếu</th>
                  <th>Mã độc giả</th>
                  <th>Email</th>
                  <th>Đầu sách</th>
                  <th>Hạn / Ngày trả</th>
                  <th>Số ngày trễ &amp; Phí phạt</th>
                  <th>Trạng thái xử lý</th>
                  <th>Ghi chú</th>
                  <th>Cập nhật</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.length === 0 ? (
                  <tr>
                    <td colSpan="9" className="overdue-empty">
                      Không có phiếu quá hạn nào khớp điều kiện lọc.
                    </td>
                  </tr>
                ) : (
                  visibleItems.map((row) => {
                    const edit = edits[row.MaMuon] || {
                      trangThaiXuLy: row.TrangThaiXuLy || 'Chưa liên hệ',
                      ghiChu: row.GhiChu || '',
                    };
                    const { overdueDays, fineAmount, effectiveDueRaw, returnedAtRaw } =
                      getOverdueDaysAndFine(row);
                    const displayDate =
                      returnedAtRaw
                        ? String(returnedAtRaw).slice(0, 10)
                        : effectiveDueRaw
                        ? String(effectiveDueRaw).slice(0, 10)
                        : '-';

                    return (
                      <tr key={row.MaMuon}>
                        <td className="overdue-bold">{row.MaMuon}</td>
                        <td className="overdue-bold">{row.MaDocGia || '-'}</td>
                        <td>{cleanEmailText(row.Email)}</td>
                        <td>
                          <div className="overdue-bold">{row.TenSach}</div>
                          <div className="overdue-sub">{row.MaSach}</div>
                        </td>
                        <td>{displayDate}</td>
                        <td>
                          <span className="overdue-days">{overdueDays} ngày</span>
                          <div className="overdue-sub" style={{ color: '#991b1b', fontWeight: 600 }}>
                            Phạt: {formatVnd(fineAmount)}
                          </div>
                        </td>
                        <td>
                          <select
                            value={edit.trangThaiXuLy}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [row.MaMuon]: { ...edit, trangThaiXuLy: e.target.value },
                              }))
                            }
                            className="overdue-select"
                          >
                            {STATUS_EDIT_OPTIONS.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="text"
                            value={edit.ghiChu}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [row.MaMuon]: { ...edit, ghiChu: e.target.value },
                              }))
                            }
                            placeholder="Ghi chú liên hệ / xử lý..."
                            className="overdue-input"
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => handleSaveRow(row.MaMuon)}
                            className="overdue-btn-save"
                          >
                            Lưu
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {items.length > PAGE_SIZE && (
            <div className="overdue-pagination">
              <span>
                Hiển thị {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, items.length)} / {items.length} phiếu
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="overdue-btn-secondary"
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="overdue-btn-secondary"
                >
                  Trang sau
                </button>
              </div>
            </div>
          )}

          <h3 className="overdue-section-title">
            Độc giả đang bị hạn chế mượn mới (do có phiếu quá hạn chưa giải quyết)
          </h3>
          <div className="overdue-table-wrap">
            <table className="overdue-table">
              <thead>
                <tr>
                  <th>Mã độc giả</th>
                  <th>Email</th>
                  <th>Số phiếu quá hạn</th>
                  <th>Trễ cao nhất &amp; Phí phạt</th>
                </tr>
              </thead>
              <tbody>
                {blockedReaders.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="overdue-empty">
                      Hiện không có độc giả nào bị hạn chế mượn mới.
                    </td>
                  </tr>
                ) : (
                  blockedReaders.map((r) => {
                    const maxDays = Math.max(0, Number(r.TreCaoNhat ?? 0));
                    const maxFine = maxDays * FINE_PER_DAY;
                    return (
                      <tr key={r.MaDocGia}>
                        <td className="overdue-bold">{r.MaDocGia || '-'}</td>
                        <td>{cleanEmailText(r.Email)}</td>
                        <td>{r.SoPhieuQuaHan}</td>
                        <td>
                          <span className="overdue-days">{maxDays} ngày</span>
                          <div className="overdue-sub" style={{ color: '#991b1b', fontWeight: 600 }}>
                            Phạt: {formatVnd(maxFine)}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {showHistory && (
        <div className="overdue-modal-backdrop" onClick={() => setShowHistory(false)}>
          <div className="overdue-modal" onClick={(e) => e.stopPropagation()}>
            <div className="overdue-modal-header">
              <h3 className="overdue-modal-title">
                Lịch sử xử lý &amp; nhắc nhở quá hạn ({historyList.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="overdue-btn-secondary"
              >
                Đóng
              </button>
            </div>

            <div className="overdue-modal-toolbar">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  value={historyMonth}
                  onChange={(e) => {
                    const nextM = e.target.value;
                    setHistoryMonth(nextM);
                    fetchHistory(historyKeyword, nextM);
                  }}
                  className="overdue-select"
                >
                  <option value="all">Tải / Xem: Toàn bộ</option>
                  {historyMonths.map((m) => (
                    <option key={m} value={m}>
                      Tháng {m}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={historyKeyword}
                  onChange={(e) => setHistoryKeyword(e.target.value)}
                  placeholder="Lọc lịch sử theo mã phiếu, độc giả, sách..."
                  className="overdue-input"
                />
                <button
                  type="button"
                  onClick={() => fetchHistory(historyKeyword, historyMonth)}
                  className="overdue-btn-primary"
                >
                  Tìm
                </button>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={!historyList.length}
                  className="overdue-btn-secondary"
                >
                  Tải CSV ({historyMonth === 'all' ? 'Toàn bộ' : historyMonth})
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={!historyList.length}
                  className="overdue-btn-save"
                >
                  Tải Excel ({historyMonth === 'all' ? 'Toàn bộ' : historyMonth})
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteHistoryBulk(false)}
                  disabled={historyMonth === 'all' || !historyList.length}
                  className="overdue-btn-secondary"
                >
                  Xóa tháng này
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteHistoryBulk(true)}
                  disabled={!historyList.length}
                  className="overdue-btn-secondary"
                >
                  Xóa tất cả
                </button>
              </div>
            </div>

            <div className="overdue-modal-body">
              {historyLoading ? (
                <p>Đang tải lịch sử...</p>
              ) : (
                <div className="overdue-table-wrap">
                  <table className="overdue-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Mã phiếu</th>
                        <th>Mã độc giả</th>
                        <th>Email</th>
                        <th>Đầu sách</th>
                        <th>Trễ &amp; Phí phạt</th>
                        <th>Trạng thái</th>
                        <th>Ghi chú</th>
                        <th>Xóa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyList.length === 0 ? (
                        <tr>
                          <td colSpan="9" className="overdue-empty">
                            Chưa có bản ghi lịch sử nào.
                          </td>
                        </tr>
                      ) : (
                        historyList.map((h) => {
                          const { overdueDays, fineAmount } = getOverdueDaysAndFine(h);
                          return (
                            <tr key={h.Id}>
                              <td>{formatDateTime(h.NgayThucHien)}</td>
                              <td className="overdue-bold">{h.MaMuon}</td>
                              <td className="overdue-bold">{h.MaDocGia || '-'}</td>
                              <td>{cleanEmailText(h.Email)}</td>
                              <td>
                                <div className="overdue-bold">{h.TenSach || '-'}</div>
                                <div className="overdue-sub">{h.MaSach || '-'}</div>
                              </td>
                              <td>
                                <span className="overdue-days">{overdueDays} ngày</span>
                                <div className="overdue-sub" style={{ color: '#991b1b', fontWeight: 600 }}>
                                  Phạt: {formatVnd(fineAmount)}
                                </div>
                              </td>
                              <td className="overdue-bold">{h.TrangThaiXuLy}</td>
                              <td>{h.GhiChu || '-'}</td>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteHistoryItem(h.Id)}
                                  className="overdue-btn-secondary"
                                >
                                  Xóa
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}