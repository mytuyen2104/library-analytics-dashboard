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

const PAGE_SIZE = 25;

const cleanContactText = (val) => {
  if (!val) return 'Chưa cập nhật';
  const s = String(val).trim();
  if (!s || s.includes('Chua c?p nh?t') || s.includes('Chưa c?p nh?t')) {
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
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Lỗi tải dữ liệu quá hạn');

      const list = Array.isArray(data.items) ? data.items : [];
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
    historyList.map((h) => ({
      'Thời gian': formatDateTime(h.NgayThucHien),
      'Mã phiếu': h.MaMuon || '',
      'Mã độc giả': h.MaDocGia || '',
      'Họ tên': h.HoTen || '',
      'Email': cleanContactText(h.Email),
      'Mã sách': h.MaSach || '',
      'Tên sách': h.TenSach || '',
      'Số ngày trễ': h.SoNgayTreHan ?? 0,
      'Trạng thái xử lý': h.TrangThaiXuLy || '',
      'Ghi chú': h.GhiChu || '',
      'Trạng thái email': h.TrangThaiGuiEmail || '',
    }));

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
    try {
      const res = await fetch(`${API_URL}/qua-han/${encodeURIComponent(maMuon)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(current),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Cập nhật thất bại');

      const info = data.item;
      const bookSummary = info
        ? ` — Sách quá hạn: "${info.TenSach}" (${info.MaSach}), độc giả ${info.HoTen || info.MaDocGia} (${info.MaDocGia}), trễ ${info.SoNgayTreHan ?? 0} ngày, hạn/trả: ${info.NgayTra ? String(info.NgayTra).slice(0, 10) : '-'}`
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
          Theo dõi phiếu quá hạn, số ngày trễ, trạng thái/ghi chú xử lý và danh sách độc giả đang bị hạn chế mượn mới.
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
                  <th>Độc giả</th>
                  <th>Liên hệ</th>
                  <th>Đầu sách</th>
                  <th>Hạn / Ngày trả</th>
                  <th>Số ngày trễ</th>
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
                    return (
                      <tr key={row.MaMuon}>
                        <td className="overdue-bold">{row.MaMuon}</td>
                        <td>
                          <div className="overdue-bold">{row.HoTen || row.MaDocGia}</div>
                          <div className="overdue-sub">{row.MaDocGia}</div>
                        </td>
                        <td>
                          <div>{cleanContactText(row.SoDienThoai)}</div>
                          <div className="overdue-sub">{cleanContactText(row.Email)}</div>
                        </td>
                        <td>
                          <div className="overdue-bold">{row.TenSach}</div>
                          <div className="overdue-sub">{row.MaSach}</div>
                        </td>
                        <td>{row.NgayTra ? String(row.NgayTra).slice(0, 10) : '-'}</td>
                        <td>
                          <span className="overdue-days">{row.SoNgayTreHan ?? 0} ngày</span>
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
                  <th>Họ tên</th>
                  <th>Email</th>
                  <th>Số phiếu quá hạn</th>
                  <th>Trễ cao nhất</th>
                </tr>
              </thead>
              <tbody>
                {blockedReaders.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="overdue-empty">
                      Hiện không có độc giả nào bị hạn chế mượn mới.
                    </td>
                  </tr>
                ) : (
                  blockedReaders.map((r) => (
                    <tr key={r.MaDocGia}>
                      <td className="overdue-bold">{r.MaDocGia}</td>
                      <td>{r.HoTen || r.MaDocGia}</td>
                      <td>{cleanContactText(r.Email)}</td>
                      <td>{r.SoPhieuQuaHan}</td>
                      <td>
                        <span className="overdue-days">{r.TreCaoNhat ?? 0} ngày</span>
                      </td>
                    </tr>
                  ))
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
                        <th>Độc giả</th>
                        <th>Đầu sách</th>
                        <th>Trễ</th>
                        <th>Trạng thái</th>
                        <th>Ghi chú</th>
                        <th>Email</th>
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
                        historyList.map((h) => (
                          <tr key={h.Id}>
                            <td>{formatDateTime(h.NgayThucHien)}</td>
                            <td className="overdue-bold">{h.MaMuon}</td>
                            <td>
                              <div className="overdue-bold">{h.HoTen || h.MaDocGia || '-'}</div>
                              <div className="overdue-sub">{h.MaDocGia || '-'}</div>
                            </td>
                            <td>
                              <div className="overdue-bold">{h.TenSach || '-'}</div>
                              <div className="overdue-sub">{h.MaSach || '-'}</div>
                            </td>
                            <td>
                              <span className="overdue-days">{h.SoNgayTreHan ?? 0} ngày</span>
                            </td>
                            <td className="overdue-bold">{h.TrangThaiXuLy}</td>
                            <td>{h.GhiChu || '-'}</td>
                            <td>{h.TrangThaiGuiEmail || '-'}</td>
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
                        ))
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