import React, { useState, useEffect, useMemo } from 'react';
import '../styles/InventoryManagement.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const LOCAL_HISTORY_KEY = 'library_inventory_history_backup';
const IMPORT_PERIODS_KEY = 'lib_import_periods_v1';
const ACTIVE_PERIOD_META_KEY = 'lib_active_import_period_meta_v1';
const PERIODS_UPDATED_EVENT = 'lib-import-periods-updated';

const STANDARD_CATEGORIES = [
  'Công nghệ (Khoa học ứng dụng)',
  'Địa lý và lịch sử',
  'Khoa học tự nhiên và toán học',
  'Khoa học xã hội',
  'Nghệ thuật, mỹ thuật và trang trí',
  'Ngôn ngữ',
  'Triết học và tâm lý học',
  'Văn học và tu từ văn học',
];

const getCurrentMonthKey = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
};

const getDefaultPeriodName = (monthKey = getCurrentMonthKey()) =>
  `Kỳ nhập sách ${monthKey}`;

const getActivePeriodInfo = () => {
  const currentMonth = getCurrentMonthKey();
  const defaultName = getDefaultPeriodName(currentMonth);
  try {
    const raw = localStorage.getItem(ACTIVE_PERIOD_META_KEY);
    if (!raw) return { monthKey: currentMonth, name: defaultName };
    const parsed = JSON.parse(raw);
    if (parsed && parsed.monthKey === currentMonth && String(parsed.name || '').trim()) {
      return { monthKey: currentMonth, name: String(parsed.name).trim() };
    }
    return { monthKey: currentMonth, name: defaultName };
  } catch {
    return { monthKey: currentMonth, name: defaultName };
  }
};

const appendToCurrentImportPeriod = ({ maSach, tenSach, soLuongNhap, loaiHanhDong }) => {
  const qty = Math.max(1, Math.floor(Number(soLuongNhap || 0)));
  if (!qty) return;

  const { monthKey, name: periodName } = getActivePeriodInfo();
  const periodCode = `KS${monthKey.replace('-', '')}`;

  let list = [];
  try {
    const raw = localStorage.getItem(IMPORT_PERIODS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) list = parsed;
  } catch {
    list = [];
  }

  const cleanCode = String(maSach || '').trim();
  const sameIdx = list.findIndex(
    (item) =>
      String(item.TenDot || item.MaDot || '').trim() === periodName &&
      String(item.MaSach || '').trim() === cleanCode &&
      (item.TrangThai || 'Nháp') !== 'Đã chốt'
  );

  const nowIso = new Date().toISOString();
  if (sameIdx >= 0) {
    const prevQty = Number(list[sameIdx].SoLuongNhap || 0);
    list = list.map((item, idx) =>
      idx === sameIdx
        ? {
            ...item,
            SoLuongNhap: prevQty + qty,
            LoaiHanhDong: loaiHanhDong || item.LoaiHanhDong,
            NgayCapNhat: nowIso,
          }
        : item
    );
  } else {
    list = [
      {
        Id: Date.now() + Math.floor(Math.random() * 1000),
        MaDot: periodCode,
        TenDot: periodName,
        MaSach: cleanCode,
        TenSach: tenSach || '',
        SoLuongNhap: qty,
        LoaiHanhDong: loaiHanhDong || 'Nhập bổ sung kho',
        TrangThai: 'Nháp',
        NgayCapNhat: nowIso,
      },
      ...list,
    ];
  }

  try {
    localStorage.setItem(IMPORT_PERIODS_KEY, JSON.stringify(list));
    window.dispatchEvent(new Event(PERIODS_UPDATED_EVENT));
  } catch {}
};

export default function InventoryManagement() {
  const [books, setBooks] = useState([]);
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState('ALL'); // 'ALL' | 'OUT' | 'UNDER_10'
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [newBook, setNewBook] = useState({
    TenSach: '',
    TacGia: '',
    TheLoai: STANDARD_CATEGORIES[0],
    SoBanHienCo: 10,
    NamXuatBan: 2025,
  });

  // State cho modal Sửa thông tin đầu sách
  const [editingBook, setEditingBook] = useState(null);
  const [editForm, setEditForm] = useState({
    TenSach: '',
    TacGia: '',
    TheLoai: STANDARD_CATEGORIES[0],
    NamXuatBan: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // State cho khung chi tiết tồn kho & sách đang cho mượn
  const [selectedStockDetail, setSelectedStockDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const fetchBooks = async (keyword = '') => {
    try {
      const res = await fetch(`${API_URL}/sach?search=${encodeURIComponent(keyword)}`);
      const data = await res.json();
      setBooks(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Lỗi tải danh sách kho:', err);
      setBooks([]);
    }
  };

  const fetchHistory = async () => {
    try {
      const res = await fetch(`${API_URL}/sach/lich-su`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setHistory(data);
          localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(data));
          return;
        }
      }
    } catch (err) {
      console.warn('Đang dùng bộ nhớ đệm lịch sử cục bộ:', err);
    }
    const cached = JSON.parse(localStorage.getItem(LOCAL_HISTORY_KEY) || '[]');
    setHistory(cached);
  };

  useEffect(() => {
    fetchBooks();
    fetchHistory();
  }, []);

  const handleOpenEditModal = (book) => {
    setEditingBook(book);
    setEditForm({
      TenSach: book.TenSach || '',
      TacGia: book.TacGia || '',
      TheLoai: STANDARD_CATEGORIES.includes(book.TheLoai)
        ? book.TheLoai
        : book.TheLoai || STANDARD_CATEGORIES[0],
      NamXuatBan: book.NamXuatBan ?? '',
    });
  };

  const handleSaveEditBook = async (e) => {
    e.preventDefault();
    if (!editingBook) return;

    setSavingEdit(true);
    try {
      const res = await fetch(`${API_URL}/sach/${editingBook.MaSach}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      const data = await res.json();

      if (res.ok) {
        alert(data.message || `Đã cập nhật đầu sách ${editingBook.MaSach} thành công!`);
        setEditingBook(null);
        await fetchBooks(search);
      } else {
        alert(data.error || 'Không thể cập nhật đầu sách này!');
      }
    } catch (err) {
      alert('Lỗi kết nối máy chủ khi cập nhật thông tin sách!');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleOpenStockDetail = async (book) => {
    setLoadingDetail(true);
    setSelectedStockDetail({
      book,
      soBanTrongKho: Number(book.SoBanHienCo || 0),
      soBanDangMuon: 0,
      tongSoBan: Number(book.SoBanHienCo || 0),
      activeLoans: [],
    });

    try {
      const res = await fetch(`${API_URL}/sach/${book.MaSach}/chi-tiet-kho`);
      const data = await res.json();
      if (res.ok) {
        setSelectedStockDetail(data);
      } else {
        alert(data.error || 'Không thể tải chi tiết tồn kho!');
      }
    } catch (err) {
      alert('Lỗi kết nối máy chủ khi tải chi tiết kho!');
    } finally {
      setLoadingDetail(false);
    }
  };

  const recordLocalBackup = (entry) => {
    const current = JSON.parse(localStorage.getItem(LOCAL_HISTORY_KEY) || '[]');
    const updated = [entry, ...current];
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated));
    setHistory(updated);
  };

  const handleDeleteHistoryItem = async (id) => {
    try {
      await fetch(`${API_URL}/sach/lich-su/${id}`, { method: 'DELETE' });
    } catch (err) {
      console.warn('Lỗi xóa trên server:', err);
    }
    const updated = history.filter((item) => item.id !== id);
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated));
    setHistory(updated);
  };

  const handleClearAllHistory = async () => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa toàn bộ lịch sử nhập kho không?')) return;
    try {
      await fetch(`${API_URL}/sach/lich-su`, { method: 'DELETE' });
    } catch (err) {
      console.warn('Lỗi xóa toàn bộ trên server:', err);
    }
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify([]));
    setHistory([]);
  };

  const handleExportHistoryCSV = () => {
    if (!history || history.length === 0) {
      alert('Chưa có dữ liệu lịch sử để tải về!');
      return;
    }

    const headers = [
      'Thời gian',
      'Thao tác',
      'Mã sách',
      'Tên sách',
      'Số lượng thêm',
      'Tồn sau nhập',
    ];

    const rows = history.map((item) => [
      `"${item.thoiGian || ''}"`,
      `"${item.loaiHanhDong || ''}"`,
      `"${item.maSach || ''}"`,
      `"${(item.tenSach || '').replace(/"/g, '""')}"`,
      `"${item.soLuongThem ?? 0}"`,
      `"${item.tonSauNhap ?? 0}"`,
    ]);

    const csvContent =
      '\uFEFF' +
      [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const today = new Date().toISOString().slice(0, 10);

    link.href = url;
    link.setAttribute('download', `Nhat_Ky_Nhap_Kho_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleAddNewBook = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_URL}/sach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newBook),
      });
      const data = await res.json();

      if (res.ok) {
        const addedQty = Number(newBook.SoBanHienCo);
        const createdCode = data.MaSach || 'Mới';
        recordLocalBackup({
          id: Date.now(),
          thoiGian: new Date().toLocaleString('vi-VN'),
          loaiHanhDong: 'Thêm đầu sách mới',
          maSach: createdCode,
          tenSach: newBook.TenSach,
          soLuongThem: addedQty,
          tonSauNhap: addedQty,
        });
        if (addedQty > 0) {
          appendToCurrentImportPeriod({
            maSach: createdCode,
            tenSach: newBook.TenSach,
            soLuongNhap: addedQty,
            loaiHanhDong: 'Thêm đầu sách mới',
          });
        }
        alert(data.message || 'Đã thêm đầu sách mới vào kho!');
        setNewBook({
          TenSach: '',
          TacGia: '',
          TheLoai: STANDARD_CATEGORIES[0],
          SoBanHienCo: 10,
          NamXuatBan: 2025,
        });
        fetchBooks(search);
        fetchHistory();
      } else {
        alert(data.error || 'Không thể thêm đầu sách này!');
      }
    } catch (err) {
      alert('Lỗi kết nối máy chủ khi thêm sách!');
    }
  };

  const handleRestock = async (book) => {
    const qty = prompt(`Nhập số lượng sách muốn bổ sung thêm cho "${book.TenSach}":`, '5');
    if (!qty || isNaN(qty) || Number(qty) <= 0) return;

    const added = Number(qty);
    const res = await fetch(`${API_URL}/sach/${book.MaSach}/nhap-kho`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ soLuongThem: added }),
    });
    if (res.ok) {
      recordLocalBackup({
        id: Date.now(),
        thoiGian: new Date().toLocaleString('vi-VN'),
        loaiHanhDong: 'Nhập bổ sung kho',
        maSach: book.MaSach,
        tenSach: book.TenSach,
        soLuongThem: added,
        tonSauNhap: Number(book.SoBanHienCo) + added,
      });
      appendToCurrentImportPeriod({
        maSach: book.MaSach,
        tenSach: book.TenSach,
        soLuongNhap: added,
        loaiHanhDong: 'Nhập bổ sung kho',
      });
      fetchBooks(search);
      fetchHistory();
    }
  };

  const handleDeleteBook = async (book) => {
    if (
      !window.confirm(
        `Bạn có chắc chắn muốn xóa đầu sách "${book.TenSach}" (${book.MaSach}) khỏi kho không?`
      )
    ) {
      return;
    }

    try {
      const res = await fetch(`${API_URL}/sach/${book.MaSach}`, {
        method: 'DELETE',
      });
      const data = await res.json();

      if (res.ok) {
        alert(data.message || `Đã xóa đầu sách ${book.MaSach} thành công!`);
        fetchBooks(search);
      } else {
        alert(data.error || 'Không thể xóa đầu sách này!');
      }
    } catch (err) {
      alert('Lỗi kết nối máy chủ khi xóa sách!');
    }
  };

  const availableCategories = useMemo(() => {
    const extra = books
      .map((b) => String(b.TheLoai || '').trim())
      .filter((cat) => cat && !STANDARD_CATEGORIES.includes(cat));
    return [...STANDARD_CATEGORIES, ...Array.from(new Set(extra))];
  }, [books]);

  const categoryScopedBooks = useMemo(() => {
    if (categoryFilter === 'ALL') return books;
    return books.filter((b) => String(b.TheLoai || '').trim() === categoryFilter);
  }, [books, categoryFilter]);

  const countOut = categoryScopedBooks.filter((b) => Number(b.SoBanHienCo) === 0).length;
  const countUnder10 = categoryScopedBooks.filter((b) => Number(b.SoBanHienCo) < 10).length;

  const displayedBooks = categoryScopedBooks
    .filter((b) => {
      const qty = Number(b.SoBanHienCo);
      if (stockFilter === 'OUT') return qty === 0;
      if (stockFilter === 'UNDER_10') return qty < 10;
      return true;
    })
    .sort((a, b) => {
      if (stockFilter === 'ALL') return 0;
      return Number(a.SoBanHienCo) - Number(b.SoBanHienCo);
    });

  const getStockBadgeClass = (qty) => {
    const num = Number(qty);
    if (num === 0) return 'inv-stock-badge inv-stock-badge--out';
    if (num < 10) return 'inv-stock-badge inv-stock-badge--low';
    return 'inv-stock-badge inv-stock-badge--ok';
  };

  return (
    <div className="inv-container">
      {/* 1. Form thêm đầu sách mới */}
      <div className="inv-card inv-card--spaced">
        <h3 className="inv-card-title inv-card-title--form">Thêm Đầu Sách Mới Vào Kho</h3>
        <form className="inv-add-form" onSubmit={handleAddNewBook}>
          <input
            required
            className="inv-input"
            placeholder="Tên sách mới..."
            value={newBook.TenSach}
            onChange={(e) => setNewBook({ ...newBook, TenSach: e.target.value })}
          />
          <input
            className="inv-input"
            placeholder="Tác giả..."
            value={newBook.TacGia}
            onChange={(e) => setNewBook({ ...newBook, TacGia: e.target.value })}
          />
          <select
            required
            className="inv-input"
            value={newBook.TheLoai}
            onChange={(e) => setNewBook({ ...newBook, TheLoai: e.target.value })}
          >
            {STANDARD_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <input
            required
            type="number"
            min="0"
            className="inv-input"
            placeholder="Số lượng"
            value={newBook.SoBanHienCo}
            onChange={(e) => setNewBook({ ...newBook, SoBanHienCo: e.target.value })}
          />
          <input
            type="number"
            className="inv-input"
            placeholder="Năm XB"
            value={newBook.NamXuatBan}
            onChange={(e) => setNewBook({ ...newBook, NamXuatBan: e.target.value })}
          />
          <button type="submit" className="inv-btn-add">
            + Thêm Sách
          </button>
        </form>
      </div>

      {/* 2. Danh sách tồn kho + Bộ lọc cảnh báo thiếu + Nút Lịch sử */}
      <div className="inv-card">
        <div className="inv-list-header">
          <h3 className="inv-card-title">Danh Sách Tồn Kho Hiện Tại</h3>
          <button
            type="button"
            onClick={() => {
              if (!showHistory) fetchHistory();
              setShowHistory(!showHistory);
            }}
            className={`inv-history-toggle ${showHistory ? 'inv-history-toggle--active' : ''}`}
          >
            <span>{showHistory ? 'Đóng lịch sử' : ` Lịch sử nhập kho (${history.length})`}</span>
          </button>
        </div>

        {/* Khung lịch sử chỉ hiện khi bấm nút */}
        {showHistory && (
          <div className="inv-history-panel">
            <div className="inv-history-toolbar">
              <strong className="inv-history-heading">Nhật ký Thêm / Nhập Bổ Sung Kho Sách</strong>
              {history.length > 0 && (
                <div className="inv-history-actions">
                  <button
                    type="button"
                    onClick={handleExportHistoryCSV}
                    className="inv-history-export-btn"
                  >
                    Tải lịch sử (.CSV)
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAllHistory}
                    className="inv-history-clear-btn"
                  >
                    Xóa tất cả lịch sử
                  </button>
                </div>
              )}
            </div>

            {history.length === 0 ? (
              <p className="inv-history-empty">
                Chưa có giao dịch thêm hoặc nhập kho nào được ghi nhận.
              </p>
            ) : (
              <div className="inv-history-scroll">
                <table className="inv-history-table">
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Thao tác</th>
                      <th>Mã sách</th>
                      <th>Tên sách</th>
                      <th>Số lượng thêm</th>
                      <th>Tồn sau nhập</th>
                      <th className="inv-text-right">Xóa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr key={item.id}>
                        <td className="inv-history-time">{item.thoiGian}</td>
                        <td>
                          <span
                            className={`inv-action-badge ${
                              item.loaiHanhDong === 'Thêm đầu sách mới'
                                ? 'inv-action-badge--new'
                                : 'inv-action-badge--restock'
                            }`}
                          >
                            {item.loaiHanhDong}
                          </span>
                        </td>
                        <td className="inv-code-cell">{item.maSach}</td>
                        <td>
                          <strong>{item.tenSach}</strong>
                        </td>
                        <td className="inv-added-qty">+{item.soLuongThem} quyển</td>
                        <td className="inv-after-qty">{item.tonSauNhap} quyển</td>
                        <td className="inv-text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteHistoryItem(item.id)}
                            className="inv-history-delete-btn"
                          >
                            Xóa
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Thanh tìm kiếm + Lọc thể loại + Bộ lọc sách thiếu / dưới 10 cuốn */}
        <div className="inv-toolbar">
          <input
            type="text"
            placeholder="Tìm kiếm theo tên sách, mã sách hoặc tác giả..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              fetchBooks(e.target.value);
            }}
            className="inv-input inv-search-input"
          />

          <select
            aria-label="Lọc theo thể loại"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="inv-input"
            style={{ minWidth: '220px' }}
          >
            <option value="ALL">Tất cả thể loại</option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="inv-filter-group">
            <button
              type="button"
              onClick={() => setStockFilter('ALL')}
              className={`inv-filter-btn inv-filter-btn--all ${
                stockFilter === 'ALL' ? 'is-active' : ''
              }`}
            >
              Tất cả ({categoryScopedBooks.length})
            </button>

            <button
              type="button"
              onClick={() => setStockFilter('OUT')}
              className={`inv-filter-btn inv-filter-btn--out ${
                stockFilter === 'OUT' ? 'is-active' : ''
              }`}
            >
              Hết hàng ({countOut})
            </button>

            <button
              type="button"
              onClick={() => setStockFilter('UNDER_10')}
              className={`inv-filter-btn inv-filter-btn--under10 ${
                stockFilter === 'UNDER_10' ? 'is-active' : ''
              }`}
            >
              Dưới 10 cuốn ({countUnder10})
            </button>
          </div>
        </div>

        <div className="inv-table-scroll">
          <table className="inv-table">
            <thead>
              <tr>
                <th>Mã sách</th>
                <th>Tên sách</th>
                <th>Tác giả</th>
                <th>Thể loại</th>
                <th>Năm XB</th>
                <th>Tồn kho hiện có</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {displayedBooks.length === 0 ? (
                <tr>
                  <td colSpan="7" className="inv-table-empty">
                    Không có đầu sách nào khớp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                displayedBooks.map((b) => (
                  <tr key={b.MaSach}>
                    <td className="inv-code-cell">{b.MaSach}</td>
                    <td>
                      <strong>{b.TenSach}</strong>
                    </td>
                    <td className="inv-author-cell">{b.TacGia || '—'}</td>
                    <td>{b.TheLoai}</td>
                    <td>{b.NamXuatBan || '—'}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => handleOpenStockDetail(b)}
                        title="Bấm để xem chi tiết số sách trong kho và đang cho mượn"
                        className={getStockBadgeClass(b.SoBanHienCo)}
                        style={{
                          border: 'none',
                          cursor: 'pointer',
                          textDecoration: 'underline',
                          textUnderlineOffset: '2px',
                        }}
                      >
                        {Number(b.SoBanHienCo) === 0 ? '0 quyển (Hết)' : `${b.SoBanHienCo} quyển`}
                      </button>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => handleRestock(b)}
                          className="inv-btn-restock"
                        >
                          + Nhập thêm
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(b)}
                          style={{
                            padding: '6px 10px',
                            borderRadius: '6px',
                            border: '1px solid #0f766e',
                            background: '#f0fdfa',
                            color: '#0f766e',
                            fontWeight: 600,
                            fontSize: '12.5px',
                            cursor: 'pointer',
                          }}
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBook(b)}
                          className="inv-history-delete-btn"
                        >
                          Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Sửa thông tin đầu sách */}
      {editingBook && (
        <div
          onClick={() => !savingEdit && setEditingBook(null)}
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
              maxWidth: '540px',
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
                marginBottom: '16px',
              }}
            >
              <div>
                <h3 style={{ margin: 0, color: '#085750', fontSize: '18px' }}>
                  Sửa Thông Tin Đầu Sách ({editingBook.MaSach})
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: '#64748b' }}>
                  Tồn kho hiện tại ({editingBook.SoBanHienCo} quyển) được giữ nguyên để đảm bảo khớp lịch sử nhập & mượn trả.
                </p>
              </div>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditingBook(null)}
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

            <form onSubmit={handleSaveEditBook} style={{ display: 'grid', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#1e293b' }}>
                  Tên sách *
                </label>
                <input
                  required
                  className="inv-input"
                  style={{ width: '100%' }}
                  value={editForm.TenSach}
                  onChange={(e) => setEditForm({ ...editForm, TenSach: e.target.value })}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#1e293b' }}>
                  Tác giả
                </label>
                <input
                  className="inv-input"
                  style={{ width: '100%' }}
                  value={editForm.TacGia}
                  onChange={(e) => setEditForm({ ...editForm, TacGia: e.target.value })}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#1e293b' }}>
                  Thể loại *
                </label>
                <select
                  required
                  className="inv-input"
                  style={{ width: '100%' }}
                  value={editForm.TheLoai}
                  onChange={(e) => setEditForm({ ...editForm, TheLoai: e.target.value })}
                >
                  {!STANDARD_CATEGORIES.includes(editForm.TheLoai) && editForm.TheLoai && (
                    <option value={editForm.TheLoai}>{editForm.TheLoai}</option>
                  )}
                  {STANDARD_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#1e293b' }}>
                  Năm xuất bản
                </label>
                <input
                  type="number"
                  min="1000"
                  max="2100"
                  className="inv-input"
                  style={{ width: '100%' }}
                  value={editForm.NamXuatBan}
                  onChange={(e) => setEditForm({ ...editForm, NamXuatBan: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditingBook(null)}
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
                  disabled={savingEdit}
                  className="inv-btn-add"
                >
                  {savingEdit ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal chi tiết tồn kho & danh sách phiếu đang cho mượn */}
      {selectedStockDetail && (
        <div
          onClick={() => setSelectedStockDetail(null)}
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
              maxWidth: '820px',
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            }}
          >
            {/* Header Modal */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                borderBottom: '1px solid #e2e8f0',
                paddingBottom: '14px',
                marginBottom: '18px',
              }}
            >
              <div>
                <h3 style={{ margin: 0, color: '#085750', fontSize: '18px' }}>
                  Chi Tiết Tình Trạng Sách: {selectedStockDetail.book.TenSach}
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                  Mã sách: <strong>{selectedStockDetail.book.MaSach}</strong> • Tác giả:{' '}
                  <strong>{selectedStockDetail.book.TacGia || 'Chưa cập nhật'}</strong> • Năm XB:{' '}
                  <strong>{selectedStockDetail.book.NamXuatBan || '—'}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStockDetail(null)}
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
                Đóng ✕
              </button>
            </div>

            {/* 3 Thẻ tóm tắt số lượng */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '12px',
                marginBottom: '20px',
              }}
            >
              <div
                style={{
                  background: '#EAF7F6',
                  border: '1px solid #bce3df',
                  borderRadius: '10px',
                  padding: '14px 16px',
                }}
              >
                <div style={{ fontSize: '12px', color: '#085750', fontWeight: 600 }}>
                  SỐ SÁCH TRONG KHO
                </div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#085750', marginTop: '4px' }}>
                  {selectedStockDetail.soBanTrongKho} quyển
                </div>
              </div>

              <div
                style={{
                  background: '#fef3c7',
                  border: '1px solid #fde68a',
                  borderRadius: '10px',
                  padding: '14px 16px',
                }}
              >
                <div style={{ fontSize: '12px', color: '#92400e', fontWeight: 600 }}>
                  ĐANG CHO MƯỢN
                </div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#b45309', marginTop: '4px' }}>
                  {selectedStockDetail.soBanDangMuon} quyển
                </div>
              </div>

              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '14px 16px',
                }}
              >
                <div style={{ fontSize: '12px', color: '#475569', fontWeight: 600 }}>
                  TỔNG SỐ BẢN SỞ HỮU
                </div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
                  {selectedStockDetail.tongSoBan} quyển
                </div>
              </div>
            </div>

            {/* Bảng chi tiết các phiếu đang mượn */}
            <h4 style={{ margin: '0 0 10px', fontSize: '15px', color: '#1e293b' }}>
              Danh sách các bản đang được mượn ({selectedStockDetail.activeLoans.length})
            </h4>

            {loadingDetail ? (
              <p style={{ color: '#64748b', fontSize: '14px' }}>Đang tải dữ liệu mượn trả...</p>
            ) : selectedStockDetail.activeLoans.length === 0 ? (
              <div
                style={{
                  background: '#f8fafc',
                  borderRadius: '8px',
                  padding: '16px',
                  textAlign: 'center',
                  color: '#64748b',
                  fontSize: '14px',
                }}
              >
                Hiện không có bản nào của đầu sách này đang được cho mượn (100% nằm trong kho).
              </div>
            ) : (
              <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9', color: '#334155', textAlign: 'left' }}>
                      <th style={{ padding: '10px 12px' }}>Mã Phiếu</th>
                      <th style={{ padding: '10px 12px' }}>Tên Sách</th>
                      <th style={{ padding: '10px 12px' }}>Độc Giả Mượn</th>
                      <th style={{ padding: '10px 12px' }}>Ngày Mượn</th>
                      <th style={{ padding: '10px 12px' }}>Hạn Trả</th>
                      <th style={{ padding: '10px 12px' }}>Trạng Thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedStockDetail.activeLoans.map((loan) => (
                      <tr key={loan.MaMuon} style={{ borderTop: '1px solid #e2e8f0' }}>
                        <td style={{ padding: '10px 12px', fontWeight: 600 }}>{loan.MaMuon}</td>
                        <td style={{ padding: '10px 12px', fontWeight: 600 }}>{loan.TenSach}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <strong>{loan.MaDocGia}</strong>
                          {loan.HoTen ? ` - ${loan.HoTen}` : ''}
                        </td>
                        <td style={{ padding: '10px 12px' }}>{loan.NgayMuon}</td>
                        <td style={{ padding: '10px 12px' }}>{loan.HanTra}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <span
                            style={{
                              padding: '3px 10px',
                              borderRadius: '999px',
                              fontSize: '12px',
                              fontWeight: 600,
                              backgroundColor:
                                loan.TrangThai === 'Quá hạn' ? '#fee2e2' : '#fef3c7',
                              color: loan.TrangThai === 'Quá hạn' ? '#dc2626' : '#b45309',
                            }}
                          >
                            {loan.TrangThai}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}