import React, { useState, useEffect } from 'react';
import '../styles/LoanManagement.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const RETURNED_OVERDUE_STORAGE_KEY = 'lib_returned_overdue_loans_v1';
const LOAN_PERIOD_DAYS = 60;

function markLoanAsReturnedForOverdue(maMuon) {
  const code = String(maMuon || '').trim();
  if (!code) return;
  try {
    const raw = localStorage.getItem(RETURNED_OVERDUE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const nextMap = parsed && typeof parsed === 'object' ? parsed : {};
    nextMap[code] = {
      returnedAt: new Date().toISOString().slice(0, 10),
    };
    localStorage.setItem(RETURNED_OVERDUE_STORAGE_KEY, JSON.stringify(nextMap));
  } catch {}
}

function parseLocalDate(dateStr) {
  if (!dateStr) return null;
  const str = String(dateStr).trim();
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
}

function addDaysToDateStr(dateStr, daysToAdd) {
  const base = parseLocalDate(dateStr) || new Date();
  const next = new Date(base);
  next.setDate(next.getDate() + Number(daysToAdd || 0));
  return next.toISOString().split('T')[0];
}

function getLoanStateInfo(loan, now = new Date()) {
  const isReturned = String(loan?.TrangThai || '').trim() === 'Đã trả';
  const extendCount = Number(loan?.SoLanGiaHan || 0);
  const hasExtended = extendCount >= 1;

  const todayMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const msPerDay = 1000 * 60 * 60 * 24;

  // Mốc hạn trả: ưu tiên trường hạn trả nếu có, ngược lại mặc định 60 ngày kể từ NgayMuon
  const explicitDueStr =
    loan?.HanTraSauGiaHan ||
    loan?.NgayHanTraMoi ||
    loan?.HanTraMoi ||
    loan?.HanTra ||
    '';

  const borrowDate = parseLocalDate(loan?.NgayMuon);
  const dueDate =
    parseLocalDate(explicitDueStr) ||
    (borrowDate
      ? new Date(
          borrowDate.getFullYear(),
          borrowDate.getMonth(),
          borrowDate.getDate() + LOAN_PERIOD_DAYS
        )
      : null);

  const daysSinceBorrow = borrowDate
    ? Math.floor((todayMidnight.getTime() - borrowDate.getTime()) / msPerDay)
    : 0;

  const isPastDueDate = Boolean(dueDate && todayMidnight > dueDate);
  const isPast60DaysWithoutExtend = !hasExtended && daysSinceBorrow > LOAN_PERIOD_DAYS;
  const isOverdue = !isReturned && (isPastDueDate || isPast60DaysWithoutExtend);

  let displayStatus = loan?.TrangThai || 'Chưa trả';
  if (!isReturned && isOverdue) {
    displayStatus = 'Quá hạn';
  }

  const canExtend = !isReturned && !hasExtended && !isOverdue;

  return {
    isReturned,
    hasExtended,
    isOverdue,
    canExtend,
    displayStatus,
    dueDateStr:
      explicitDueStr ||
      (dueDate ? dueDate.toISOString().split('T')[0] : ''),
  };
}

export default function LoanManagement() {
  const [books, setBooks] = useState([]);
  const [readers, setReaders] = useState([]);
  const [loans, setLoans] = useState([]);
  const [searchReturn, setSearchReturn] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'UNRETURNED' | 'RETURNED'
  const [createdReceipt, setCreatedReceipt] = useState(null);
  const [extensionNotice, setExtensionNotice] = useState(null);
  const [message, setMessage] = useState('');

  // Modal gia hạn
  const [extendingLoan, setExtendingLoan] = useState(null);
  const [extensionDays, setExtensionDays] = useState(15);
  const [submittingExtend, setSubmittingExtend] = useState(false);

  const [form, setForm] = useState({
    MaDocGia: '',
    LoaiDocGia: 'Sinh viên',
    TenSachInput: '',
    MaSach: '',
    NgayMuon: new Date().toISOString().split('T')[0],
  });

  const fetchData = async (keyword = '') => {
    try {
      const [resBooks, resReaders, resLoans] = await Promise.all([
        fetch(`${API_URL}/sach`),
        fetch(`${API_URL}/doc-gia`),
        fetch(`${API_URL}/muon-tra?search=${encodeURIComponent(keyword)}`),
      ]);

      const dataBooks = await resBooks.json();
      const dataReaders = await resReaders.json();
      const dataLoans = await resLoans.json();

      setBooks(Array.isArray(dataBooks) ? dataBooks : []);
      setReaders(Array.isArray(dataReaders) ? dataReaders : []);
      setLoans(Array.isArray(dataLoans) ? dataLoans : []);
    } catch (err) {
      console.error('Lỗi kết nối API:', err);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleReaderChange = (maDG) => {
    const matched = readers.find(
      (r) => r.MaDocGia.toLowerCase() === maDG.trim().toLowerCase()
    );
    setForm({
      ...form,
      MaDocGia: maDG,
      LoaiDocGia: matched ? matched.LoaiDocGia : form.LoaiDocGia,
    });
  };

  const handleSelectBookByName = (tenSach) => {
    const matched = books.find(
      (b) => b.TenSach.toLowerCase() === tenSach.trim().toLowerCase()
    );
    setForm({
      ...form,
      TenSachInput: tenSach,
      MaSach: matched ? matched.MaSach : '',
    });
  };

  const handleBorrowSubmit = async (e) => {
    e.preventDefault();
    setMessage('');

    if (!form.MaSach) {
      setMessage('Vui lòng chọn đúng tên sách có trong danh sách gợi ý!');
      return;
    }

    const res = await fetch(`${API_URL}/muon-tra`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        MaDocGia: form.MaDocGia,
        LoaiDocGia: form.LoaiDocGia,
        MaSach: form.MaSach,
        NgayMuon: form.NgayMuon,
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      setMessage(`Lỗi: ${data.error}`);
      return;
    }

    setCreatedReceipt(data.phieuMuon);
    setMessage('Tạo phiếu mượn thành công và đã trừ 1 quyển trong kho!');
    setForm({ ...form, MaDocGia: '', TenSachInput: '', MaSach: '' });
    fetchData(searchReturn);
  };

  const handleReturnBook = async (maMuon) => {
    const res = await fetch(`${API_URL}/muon-tra/${maMuon}/tra-sach`, {
      method: 'PUT',
    });
    const data = await res.json();

    if (!res.ok) {
      alert(data.error);
      return;
    }

    markLoanAsReturnedForOverdue(maMuon);
    setMessage(data.message);
    fetchData(searchReturn);
  };

  const handleOpenExtendModal = (loan) => {
    const info = getLoanStateInfo(loan);
    if (info.hasExtended) {
      alert(
        `Phiếu mượn ${loan.MaMuon} đã được gia hạn 1 lần. Mỗi lượt mượn chỉ được gia hạn tối đa 1 lần!`
      );
      return;
    }
    if (info.isOverdue) {
      alert(
        `Phiếu mượn ${loan.MaMuon} đã quá thời gian trả nên không thể gia hạn!`
      );
      return;
    }

    const matchedReader = readers.find(
      (r) => r.MaDocGia?.toLowerCase() === loan.MaDocGia?.toLowerCase()
    );
    const matchedBook = books.find(
      (b) => b.MaSach?.toLowerCase() === loan.MaSach?.toLowerCase()
    );

    setExtendingLoan({
      ...loan,
      HoTen: loan.HoTen || matchedReader?.HoTen || 'Chưa cập nhật',
      Email: loan.Email || matchedReader?.Email || 'Chưa có email',
      TacGia: loan.TacGia || matchedBook?.TacGia || 'Chưa cập nhật',
      TheLoai: loan.TheLoai || matchedBook?.TheLoai || 'Chưa cập nhật',
    });
    setExtensionDays(15);
  };

  const handleConfirmExtend = async (e) => {
    e.preventDefault();
    if (!extendingLoan) return;

    const days = Number(extensionDays);
    if (!Number.isInteger(days) || days < 1 || days > 30) {
      alert('Số ngày gia hạn chỉ được phép từ 1 đến tối đa 30 ngày!');
      return;
    }

    setSubmittingExtend(true);
    try {
      const res = await fetch(
        `${API_URL}/muon-tra/${extendingLoan.MaMuon}/gia-han`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ soNgayGiaHan: days }),
        }
      );
      const data = await res.json();

      if (!res.ok) {
        alert(data.error || 'Không thể gia hạn phiếu mượn này!');
        return;
      }

      setExtensionNotice(data.extensionSummary);
      setMessage(data.message);
      setExtendingLoan(null);
      await fetchData(searchReturn);
    } catch (err) {
      alert('Lỗi kết nối máy chủ khi gia hạn phiếu mượn!');
    } finally {
      setSubmittingExtend(false);
    }
  };

  const filteredLoans = loans.filter((item) => {
    if (statusFilter === 'RETURNED') return item.TrangThai === 'Đã trả';
    if (statusFilter === 'UNRETURNED') return item.TrangThai !== 'Đã trả';
    return true;
  });

  const countReturned = loans.filter((item) => item.TrangThai === 'Đã trả').length;
  const countUnreturned = loans.filter((item) => item.TrangThai !== 'Đã trả').length;

  const previewStartDate = extendingLoan?.NgayTra || '';
  const previewEndDate = extendingLoan
    ? addDaysToDateStr(
        previewStartDate,
        Math.min(Math.max(Number(extensionDays) || 0, 0), 30)
      )
    : '';

  return (
    <div className="loan-management">
      {message && <div className="loan-message">{message}</div>}

      {extensionNotice && (
        <div
          style={{
            background: '#ecfdf5',
            border: '1px solid #6ee7b7',
            borderRadius: '10px',
            padding: '14px 18px',
            marginBottom: '16px',
            color: '#065f46',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '6px',
            }}
          >
            <strong>
              Thông Báo Gia Hạn Phiếu Mượn ({extensionNotice.MaMuon}) —{' '}
              {extensionNotice.SoLanGiaHan || 1}/1 lần
            </strong>
            <button
              type="button"
              onClick={() => setExtensionNotice(null)}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#065f46',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Đóng ✕
            </button>
          </div>
          <div style={{ fontSize: '13.5px', lineHeight: 1.6 }}>
            <div>
              <strong>Sách:</strong> {extensionNotice.MaSach} -{' '}
              {extensionNotice.TenSach}
            </div>
            <div>
              <strong>Người mượn:</strong> {extensionNotice.MaDocGia}
              {extensionNotice.HoTen && extensionNotice.HoTen !== 'Chưa cập nhật'
                ? ` (${extensionNotice.HoTen})`
                : ''}{' '}
              • {extensionNotice.LoaiDocGia}
            </div>
            <div>
              <strong>Số ngày gia hạn:</strong> {extensionNotice.soNgayGiaHan}{' '}
              ngày • <strong>Ngày bắt đầu:</strong> {extensionNotice.ngayBatDau} •{' '}
              <strong>Ngày kết thúc:</strong> {extensionNotice.ngayKetThuc}
            </div>
            <div style={{ marginTop: '4px', color: '#047857' }}>
              <strong>Email:</strong> {extensionNotice.emailStatusText}
            </div>
          </div>
        </div>
      )}

      <div className="loan-layout">
        {/* CỘT TRÁI: TẠO PHIẾU MƯỢN */}
        <div className="loan-card loan-create-card">
          <h3 className="loan-section-title">1. Tạo Phiếu Mượn Mới</h3>

          <form onSubmit={handleBorrowSubmit} className="loan-form">
            <div className="loan-form-group">
              <label className="loan-label">Mã độc giả (Người mượn):</label>
              <input
                required
                list="reader-suggestions"
                maxLength={10}
                placeholder="VD: DG001 (hoặc nhập mã mới DG081)..."
                value={form.MaDocGia}
                onChange={(e) => handleReaderChange(e.target.value)}
                className="loan-input"
              />
              <datalist id="reader-suggestions">
                {readers.map((r) => (
                  <option key={r.MaDocGia} value={r.MaDocGia}>
                    {`${r.MaDocGia} - ${r.LoaiDocGia}`}
                  </option>
                ))}
              </datalist>
            </div>

            <div className="loan-form-group">
              <label className="loan-label">Loại độc giả:</label>
              <select
                value={form.LoaiDocGia}
                onChange={(e) =>
                  setForm({ ...form, LoaiDocGia: e.target.value })
                }
                className="loan-input"
              >
                <option value="Sinh viên">Sinh viên</option>
                <option value="Giảng viên">Giảng viên</option>
              </select>
            </div>

            <div className="loan-form-group">
              <label className="loan-label">Nhập / Chọn tên sách:</label>
              <input
                required
                list="book-suggestions"
                placeholder="Gõ tên sách để tìm..."
                value={form.TenSachInput}
                onChange={(e) => handleSelectBookByName(e.target.value)}
                className="loan-input"
              />
              <datalist id="book-suggestions">
                {books.map((b) => (
                  <option key={b.MaSach} value={b.TenSach}>
                    {`${b.MaSach} - Còn lại: ${b.SoBanHienCo} quyển`}
                  </option>
                ))}
              </datalist>
            </div>

            <div className="loan-form-row">
              <div className="loan-form-group">
                <label className="loan-label">Mã sách:</label>
                <input
                  readOnly
                  value={form.MaSach}
                  placeholder="Tự động điền"
                  className="loan-input loan-readonly"
                />
              </div>

              <div className="loan-form-group">
                <label className="loan-label">Ngày mượn:</label>
                <input
                  type="date"
                  value={form.NgayMuon}
                  onChange={(e) =>
                    setForm({ ...form, NgayMuon: e.target.value })
                  }
                  className="loan-input"
                />
              </div>
            </div>

            <button type="submit" className="loan-submit-btn">
              Tạo Phiếu Mượn
            </button>
          </form>

          {createdReceipt && (
            <div className="loan-receipt">
              <h4>Thông tin Phiếu Mượn Vừa Tạo</h4>
              <p>
                <strong>Mã phiếu:</strong> {createdReceipt.MaMuon}
              </p>
              <p>
                <strong>Mã độc giả:</strong> {createdReceipt.MaDocGia} (
                {createdReceipt.LoaiDocGia})
              </p>
              <p>
                <strong>Mã sách:</strong> {createdReceipt.MaSach}
              </p>
              <p>
                <strong>Tên sách:</strong> {createdReceipt.TenSach}
              </p>
              <p>
                <strong>Ngày mượn:</strong> {createdReceipt.NgayMuon}
              </p>
            </div>
          )}
        </div>

        {/* CỘT PHẢI: TRA CỨU & TRẢ SÁCH */}
        <div className="loan-card loan-return-card">
          <h3 className="loan-section-title loan-return-title">
            2. Trả Sách (Nhập Mã độc giả / Mã phiếu / Tên sách)
          </h3>

          <div className="loan-toolbar">
            <input
              type="text"
              placeholder="Nhập mã độc giả (VD: DG001) hoặc tên sách để tìm phiếu..."
              value={searchReturn}
              onChange={(e) => {
                setSearchReturn(e.target.value);
                fetchData(e.target.value);
              }}
              className="loan-input loan-search-input"
            />

            <div className="loan-filter-group">
              <button
                type="button"
                onClick={() => setStatusFilter('ALL')}
                className={`loan-filter-btn loan-filter-all ${
                  statusFilter === 'ALL' ? 'active' : ''
                }`}
              >
                Tất cả ({loans.length})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('UNRETURNED')}
                className={`loan-filter-btn loan-filter-unreturned ${
                  statusFilter === 'UNRETURNED' ? 'active' : ''
                }`}
              >
                Chưa trả ({countUnreturned})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('RETURNED')}
                className={`loan-filter-btn loan-filter-returned ${
                  statusFilter === 'RETURNED' ? 'active' : ''
                }`}
              >
                Đã trả ({countReturned})
              </button>
            </div>
          </div>

          <div className="loan-table-wrapper">
            <table className="loan-table">
              <thead>
                <tr>
                  <th>Mã phiếu</th>
                  <th>Độc giả</th>
                  <th>Mã &amp; Tên sách</th>
                  <th>Ngày mượn</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>

              <tbody>
                {filteredLoans.map((item) => {
                  const info = getLoanStateInfo(item);
                  return (
                    <tr key={item.MaMuon}>
                      <td className="loan-id-cell">{item.MaMuon}</td>
                      <td>
                        <strong>{item.MaDocGia}</strong>
                        <div className="loan-subtext">{item.LoaiDocGia}</div>
                      </td>
                      <td>
                        <strong>{item.MaSach}</strong> - {item.TenSach}
                      </td>
                      <td>{item.NgayMuon}</td>
                      <td>
                        <span
                          className={`loan-status ${
                            info.isReturned
                              ? 'returned'
                              : info.isOverdue
                              ? 'overdue'
                              : 'unreturned'
                          }`}
                        >
                          {info.displayStatus}
                        </span>
                      </td>
                      <td>
                        {!info.isReturned ? (
                          <div className="loan-action-group">
                            <button
                              type="button"
                              onClick={() => handleReturnBook(item.MaMuon)}
                              className="loan-return-btn"
                            >
                              Trả sách
                            </button>
                            {info.canExtend ? (
                              <button
                                type="button"
                                onClick={() => handleOpenExtendModal(item)}
                                className="loan-extend-btn"
                              >
                                Gia hạn
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled
                                title={
                                  info.hasExtended
                                    ? 'Phiếu đã gia hạn'
                                    : 'Phiếu đã quá thời gian trả nên không thể gia hạn'
                                }
                                className="loan-extend-btn"
                                style={{
                                  opacity: 0.5,
                                  cursor: 'not-allowed',
                                }}
                              >
                                {info.hasExtended ? 'Đã gia hạn' : 'Gia hạn'}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="loan-returned-date">
                            Đã trả ({item.NgayTra})
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal Gia Hạn Phiếu Mượn (1 lần / lượt mượn, tối đa 30 ngày) */}
      {extendingLoan && (
        <div
          onClick={() => !submittingExtend && setExtendingLoan(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              width: '100%',
              maxWidth: '520px',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid #e2e8f0',
                paddingBottom: '12px',
                marginBottom: '14px',
              }}
            >
              <h3 style={{ margin: 0, color: '#085750', fontSize: '18px' }}>
                Gia Hạn Phiếu Mượn ({extendingLoan.MaMuon})
              </h3>
              <button
                type="button"
                disabled={submittingExtend}
                onClick={() => setExtendingLoan(null)}
                style={{
                  border: 'none',
                  background: '#f1f5f9',
                  color: '#334155',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                ✕
              </button>
            </div>

            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                padding: '12px 14px',
                marginBottom: '14px',
                fontSize: '13.5px',
                lineHeight: 1.6,
              }}
            >
              <div>
                <strong>Tên sách:</strong> {extendingLoan.TenSach} (
                {extendingLoan.MaSach})
              </div>
              <div>
                <strong>Tác giả / Thể loại:</strong> {extendingLoan.TacGia} •{' '}
                {extendingLoan.TheLoai}
              </div>
              <div>
                <strong>Người mượn:</strong> {extendingLoan.MaDocGia}
                {extendingLoan.HoTen && extendingLoan.HoTen !== 'Chưa cập nhật'
                  ? ` - ${extendingLoan.HoTen}`
                  : ''}{' '}
                ({extendingLoan.LoaiDocGia})
              </div>
              <div>
                <strong>Email thông báo:</strong> {extendingLoan.Email}
              </div>
              <div>
                <strong>Ngày mượn:</strong> {extendingLoan.NgayMuon} •{' '}
                <strong>Hạn hiện tại:</strong> {extendingLoan.NgayTra} •{' '}
                <strong>Quyền gia hạn:</strong> 0/1 lần
              </div>
            </div>

            <form
              onSubmit={handleConfirmExtend}
              style={{ display: 'grid', gap: '12px' }}
            >
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '6px',
                    color: '#1e293b',
                  }}
                >
                  Số ngày gia hạn thêm (Tối đa 30 ngày, chỉ áp dụng 1 lần) *
                </label>
                <div
                  style={{
                    display: 'flex',
                    gap: '8px',
                    alignItems: 'center',
                    marginBottom: '8px',
                    flexWrap: 'wrap',
                  }}
                >
                  {[7, 15, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setExtensionDays(preset)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '6px',
                        border:
                          Number(extensionDays) === preset
                            ? '1px solid #085750'
                            : '1px solid #cbd5e1',
                        background:
                          Number(extensionDays) === preset ? '#EAF7F6' : '#ffffff',
                        color:
                          Number(extensionDays) === preset ? '#085750' : '#334155',
                        fontWeight: 600,
                        fontSize: '12.5px',
                        cursor: 'pointer',
                      }}
                    >
                      +{preset} ngày
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min="1"
                  max="30"
                  required
                  className="loan-input"
                  style={{ width: '100%' }}
                  value={extensionDays}
                  onChange={(e) => setExtensionDays(e.target.value)}
                />
              </div>

              <div
                style={{
                  background: '#EAF7F6',
                  border: '1px solid #bce3df',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  fontSize: '13px',
                  color: '#085750',
                }}
              >
                <div>
                  <strong>Số ngày gia hạn:</strong> {Number(extensionDays) || 0}{' '}
                  ngày
                </div>
                <div>
                  <strong>Ngày bắt đầu:</strong> {previewStartDate}
                </div>
                <div>
                  <strong>Ngày kết thúc:</strong> {previewEndDate}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '10px',
                  marginTop: '6px',
                }}
              >
                <button
                  type="button"
                  disabled={submittingExtend}
                  onClick={() => setExtendingLoan(null)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#334155',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submittingExtend}
                  className="loan-submit-btn"
                  style={{ width: 'auto', padding: '8px 18px', margin: 0 }}
                >
                  {submittingExtend ? 'Đang gia hạn...' : 'Xác nhận gia hạn'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}