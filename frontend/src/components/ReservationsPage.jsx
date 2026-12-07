import React, { useEffect, useMemo, useState } from 'react';
import '../styles/OverdueViolationsPage.css';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TRIMMED_API_URL = String(RAW_API_URL).trim().replace(/\/+$/, '');
const API_URL = TRIMMED_API_URL.endsWith('/api')
  ? TRIMMED_API_URL
  : `${TRIMMED_API_URL}/api`;

const FILTER_STATUSES = ['Tất cả', 'Chờ xử lý', 'Sẵn sàng nhận', 'Đã hoàn tất', 'Đã hủy'];
const EDIT_STATUSES = ['Chờ xử lý', 'Sẵn sàng nhận', 'Đã hoàn tất', 'Đã hủy'];
const LOCKED_STATUSES = new Set(['Đã hoàn tất', 'Đã hủy']);

const isLockedStatus = (status) =>
  LOCKED_STATUSES.has(String(status || '').trim());

const toYearMonth = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }
  const match = String(val).match(/(\d{4})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}`;
  const vnMatch = String(val).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (vnMatch) return `${vnMatch[3]}-${vnMatch[2].padStart(2, '0')}`;
  return '';
};

const formatDate = (val) => {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('vi-VN');
};

const formatDateTime = (val) => {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).replace('T', ' ').slice(0, 19);
  return d.toLocaleString('vi-VN');
};

const escapeCsvField = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

const escapeHtmlCell = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export default function ReservationsPage() {
  const [items, setItems] = useState([]);
  const [maSach, setMaSach] = useState('');
  const [maDocGia, setMaDocGia] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const [statusFilter, setStatusFilter] = useState('Tất cả');
  const [monthFilter, setMonthFilter] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [edits, setEdits] = useState({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Modal lịch sử đặt trước
  const [showHistory, setShowHistory] = useState(false);
  const [historyList, setHistoryList] = useState([]);
  const [historyMonths, setHistoryMonths] = useState([]);
  const [historyMonth, setHistoryMonth] = useState('all');
  const [historyKeyword, setHistoryKeyword] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);

  const availableMonths = useMemo(() => {
    const now = new Date();
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const set = new Set([currentYm]);
    items.forEach((row) => {
      const ym = toYearMonth(row.NgayDat);
      if (ym) set.add(ym);
    });
    return Array.from(set).sort().reverse();
  }, [items]);

  const filteredItems = useMemo(() => {
    if (!monthFilter || monthFilter === 'all') return items;
    return items.filter((row) => toYearMonth(row.NgayDat) === monthFilter);
  }, [items, monthFilter]);

  const fetchReservations = async (
    nextStatus = statusFilter,
    nextKeyword = keyword,
    { keepFeedback = false } = {}
  ) => {
    setLoading(true);
    if (!keepFeedback) setFeedback({ type: '', text: '' });
    try {
      const params = new URLSearchParams({
        trangThai: nextStatus,
        q: nextKeyword.trim(),
      });
      const res = await fetch(`${API_URL}/dat-truoc?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Lỗi tải danh sách đặt trước');

      const list = Array.isArray(data.items) ? data.items : [];
      setItems(list);

      const nextEdits = {};
      list.forEach((row) => {
        nextEdits[row.MaDatTruoc] = {
          trangThai: row.TrangThai || 'Chờ xử lý',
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
      const params = new URLSearchParams({ q: q.trim(), month: m || 'all' });
      const res = await fetch(`${API_URL}/dat-truoc/lich-su?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Lỗi tải lịch sử đặt trước');

      const list = Array.isArray(data.history) ? data.history : [];
      const now = new Date();
      const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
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
    fetchReservations('Tất cả', '');
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/dat-truoc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maSach, maDocGia, ghiChu }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Tạo đặt trước thất bại');

      setMaSach('');
      setMaDocGia('');
      setGhiChu('');
      setFeedback({
        type: data.emailResult?.sent ? 'success' : 'error',
        text: data.message,
      });
      await fetchReservations(statusFilter, keyword, { keepFeedback: true });
      if (showHistory) await fetchHistory(historyKeyword, historyMonth);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRow = async (row) => {
    const maDatTruoc = row.MaDatTruoc;
    if (isLockedStatus(row.TrangThai)) return;

    const current = edits[maDatTruoc] || {
      trangThai: row.TrangThai || 'Chờ xử lý',
      ghiChu: row.GhiChu || '',
    };

    try {
      const res = await fetch(`${API_URL}/dat-truoc/${encodeURIComponent(maDatTruoc)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(current),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Cập nhật thất bại');

      setFeedback({
        type: data.emailResult?.sent ? 'success' : 'error',
        text: data.message,
      });
      await fetchReservations(statusFilter, keyword, { keepFeedback: true });
      if (showHistory) await fetchHistory(historyKeyword, historyMonth);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleDeleteRow = async (maDatTruoc) => {
    if (!window.confirm(`Xóa phiếu đặt trước ${maDatTruoc} và gửi email thông báo tới độc giả?`)) return;
    try {
      const res = await fetch(`${API_URL}/dat-truoc/${encodeURIComponent(maDatTruoc)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Xóa thất bại');

      setFeedback({
        type: data.emailResult?.sent ? 'success' : 'error',
        text: data.message,
      });
      await fetchReservations(statusFilter, keyword, { keepFeedback: true });
      if (showHistory) await fetchHistory(historyKeyword, historyMonth);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const getExportSuffix = () =>
    historyMonth && historyMonth !== 'all' ? `thang-${historyMonth}` : 'toan-bo';

  const buildHistoryRows = () =>
    historyList.map((h) => ({
      'Thời gian': formatDateTime(h.NgayThucHien),
      'Mã đặt trước': h.MaDatTruoc || '',
      'Mã sách': h.MaSach || '',
      'Tên sách': h.TenSach || '',
      'Mã độc giả': h.MaDocGia || '',
      'Họ tên': h.HoTen || '',
      'Email': h.Email || '',
      'Thao tác': h.ThaoTac || '',
      'Trạng thái': h.TrangThai || '',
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
    a.download = `lich-su-dat-truoc-${getExportSuffix()}.csv`;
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
    a.download = `lich-su-dat-truoc-${getExportSuffix()}.xls`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteHistoryItem = async (id) => {
    if (!window.confirm('Bạn có chắc muốn xóa bản ghi lịch sử này?')) return;
    try {
      const res = await fetch(`${API_URL}/dat-truoc/lich-su/${id}`, {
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
    const targetLabel = deleteAll ? 'TOÀN BỘ lịch sử đặt trước' : `lịch sử đặt trước tháng ${historyMonth}`;
    if (!deleteAll && (!historyMonth || historyMonth === 'all')) {
      setFeedback({ type: 'error', text: 'Hãy chọn một tháng cụ thể trước khi xóa theo tháng.' });
      return;
    }
    if (!window.confirm(`Bạn có chắc muốn xóa ${targetLabel}?`)) return;

    try {
      const query = deleteAll ? '?all=true' : `?month=${encodeURIComponent(historyMonth)}`;
      const res = await fetch(`${API_URL}/dat-truoc/lich-su${query}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Xóa lịch sử thất bại');

      const nextMonth = deleteAll ? 'all' : historyMonth;
      if (deleteAll) setHistoryMonth('all');
      await fetchHistory(historyKeyword, nextMonth);
      setFeedback({ type: 'success', text: data.message || `Đã xóa ${targetLabel}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="overdue-page">
      <div className="overdue-header">
        <h2 className="overdue-title">Quản lý Đặt trước sách</h2>
        <p className="overdue-subtitle">
          Tạo yêu cầu giữ sách cho độc giả, theo dõi số bản hiện có và cập nhật trạng thái xử lý đặt trước.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="overdue-filter-bar"
        style={{ flexDirection: 'column', alignItems: 'stretch' }}
      >
        <input
          type="text"
          value={maSach}
          onChange={(e) => setMaSach(e.target.value)}
          placeholder="Mã sách (VD: S0001)"
          className="overdue-input"
        />
        <input
          type="text"
          value={maDocGia}
          onChange={(e) => setMaDocGia(e.target.value)}
          placeholder="Mã độc giả (VD: DG0001)"
          className="overdue-input"
        />
        <input
          type="text"
          value={ghiChu}
          onChange={(e) => setGhiChu(e.target.value)}
          placeholder="Ghi chú đặt trước..."
          className="overdue-input"
        />
        <button type="submit" disabled={submitting} className="overdue-btn-save">
          {submitting ? 'Đang tạo & gửi mail...' : '+ Tạo đặt trước'}
        </button>
      </form>

      <div className="overdue-filter-bar">
        <select
          value={statusFilter}
          onChange={(e) => {
            const val = e.target.value;
            setStatusFilter(val);
            fetchReservations(val, keyword);
          }}
          className="overdue-select"
        >
          {FILTER_STATUSES.map((st) => (
            <option key={st} value={st}>
              Trạng thái: {st}
            </option>
          ))}
        </select>

        <select
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          className="overdue-select"
        >
          <option value="all">Tháng: Tất cả</option>
          {availableMonths.map((ym) => (
            <option key={ym} value={ym}>
              Tháng {ym}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="Tìm mã phiếu, mã sách, tên sách..."
          className="overdue-input"
        />

        <button
          type="button"
          onClick={() => fetchReservations(statusFilter, keyword)}
          className="overdue-btn-primary"
        >
          Tìm kiếm
        </button>

        <div className="overdue-filter-actions">
          <button
            type="button"
            onClick={() => {
              setShowHistory(true);
              fetchHistory(historyKeyword, historyMonth);
            }}
            className="overdue-btn-secondary"
          >
            Lịch sử
          </button>
        </div>
      </div>

      {feedback.text && (
        <div
          className={`overdue-alert ${
            feedback.type === 'error' ? 'overdue-alert--error' : 'overdue-alert--success'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <p>Đang tải danh sách đặt trước...</p>
      ) : (
        <div className="overdue-table-wrap">
          <table className="overdue-table">
            <thead>
              <tr>
                <th>MÃ ĐẶT TRƯỚC</th>
                <th>ĐẦU SÁCH</th>
                <th>BẢN HIỆN CÓ</th>
                <th>ĐỘC GIẢ</th>
                <th>NGÀY ĐẶT</th>
                <th>TRẠNG THÁI</th>
                <th>GHI CHÚ</th>
                <th>THAO TÁC</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan="8" className="overdue-empty">
                    Không có phiếu đặt trước nào phù hợp.
                  </td>
                </tr>
              ) : (
                filteredItems.map((row) => {
                  const isRowLocked = isLockedStatus(row.TrangThai);
                  const edit = edits[row.MaDatTruoc] || {
                    trangThai: row.TrangThai || 'Chờ xử lý',
                    ghiChu: row.GhiChu || '',
                  };
                  const isSaveDisabled =
                    isRowLocked || isLockedStatus(edit.trangThai);

                  return (
                    <tr key={row.MaDatTruoc}>
                      <td className="overdue-bold">{row.MaDatTruoc}</td>
                      <td>
                        <div className="overdue-bold">{row.TenSach}</div>
                        <div className="overdue-sub">{row.MaSach}</div>
                      </td>
                      <td>{row.SoBanHienCo ?? 0}</td>
                      <td>
                        <div className="overdue-bold">{row.HoTen || row.MaDocGia}</div>
                        <div className="overdue-sub">{row.MaDocGia}</div>
                      </td>
                      <td>{formatDate(row.NgayDat)}</td>
                      <td>
                        <select
                          value={edit.trangThai}
                          disabled={isRowLocked}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [row.MaDatTruoc]: { ...edit, trangThai: e.target.value },
                            }))
                          }
                          className="overdue-select"
                        >
                          {EDIT_STATUSES.map((st) => (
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
                          disabled={isRowLocked}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [row.MaDatTruoc]: { ...edit, ghiChu: e.target.value },
                            }))
                          }
                          className="overdue-input"
                        />
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            disabled={isSaveDisabled}
                            onClick={() => handleSaveRow(row)}
                            className="overdue-btn-save"
                            style={
                              isSaveDisabled
                                ? { opacity: 0.5, cursor: 'not-allowed' }
                                : undefined
                            }
                          >
                            Lưu
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.MaDatTruoc)}
                            className="overdue-btn-secondary"
                          >
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {showHistory && (
        <div
          className="overdue-modal-backdrop"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: '92px 20px 24px',
            overflowY: 'auto',
          }}
          onClick={() => setShowHistory(false)}
        >
          <div
            className="overdue-modal resv-history-modal"
            style={{
              position: 'relative',
              top: 0,
              left: 0,
              width: 'min(1220px, 95vw)',
              maxHeight: '80vh',
              margin: '0 auto',
              transform: 'none',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              background: '#ffffff',
              borderRadius: '14px',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.25)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="overdue-modal-header" style={{ flexShrink: 0 }}>
              <h3 className="overdue-modal-title">
                Lịch sử đặt trước &amp; gửi thông báo ({historyList.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="overdue-btn-secondary"
              >
                Đóng
              </button>
            </div>

            <div className="overdue-modal-toolbar" style={{ flexShrink: 0 }}>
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
                  placeholder="Tìm mã phiếu, sách, độc giả..."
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

            <div
              className="overdue-modal-body"
              style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}
            >
              {historyLoading ? (
                <p>Đang tải lịch sử...</p>
              ) : (
                <div className="overdue-table-wrap">
                  <table className="overdue-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Mã đặt trước</th>
                        <th>Đầu sách</th>
                        <th>Độc giả</th>
                        <th>Thao tác</th>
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
                            Chưa có bản ghi lịch sử đặt trước nào.
                          </td>
                        </tr>
                      ) : (
                        historyList.map((h) => (
                          <tr key={h.Id}>
                            <td>{formatDateTime(h.NgayThucHien)}</td>
                            <td className="overdue-bold">{h.MaDatTruoc}</td>
                            <td>
                              <div className="overdue-bold">{h.TenSach || '-'}</div>
                              <div className="overdue-sub">{h.MaSach || '-'}</div>
                            </td>
                            <td>
                              <div className="overdue-bold">{h.HoTen || h.MaDocGia || '-'}</div>
                              <div className="overdue-sub">{h.MaDocGia || '-'}</div>
                            </td>
                            <td>{h.ThaoTac || '-'}</td>
                            <td className="overdue-bold">{h.TrangThai}</td>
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