import React, { useEffect, useState } from 'react';
import '../styles/ProcurementBatchesPage.css';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TRIMMED_API_URL = String(RAW_API_URL).trim().replace(/\/+$/, '');
const API_URL = TRIMMED_API_URL.endsWith('/api')
  ? TRIMMED_API_URL
  : `${TRIMMED_API_URL}/api`;

const STORAGE_KEY = 'lib_procurement_fallback_v1';

const getDefaultBatchName = () => `Đợt nhập bổ sung ${new Date().toISOString().slice(0, 7)}`;

const readLocal = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { suggestions: [], batches: [] };
  } catch {
    return { suggestions: [], batches: [] };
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

const getBatchGroupKey = (b) =>
  String(b.TenDot || b.MaDot || getDefaultBatchName()).trim();

export default function ProcurementBatchesPage() {
  const [suggestions, setSuggestions] = useState([]);
  const [batches, setBatches] = useState([]);
  const [itemEdits, setItemEdits] = useState({});
  const [expandedBatches, setExpandedBatches] = useState({});
  const [statusFilter, setStatusFilter] = useState('all');
  const [tenDot, setTenDot] = useState(getDefaultBatchName());
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const getItemKey = (b, idx = 0) => b.Id ?? `${b.MaDot || 'DOT'}-${b.MaSach || 'ITEM'}-${idx}`;

  const initItemEdits = (list) => {
    const next = {};
    list.forEach((b, idx) => {
      const key = getItemKey(b, idx);
      next[key] = {
        maSach: b.MaSach || '',
        tenSach: b.TenSach || '',
        soLuongNhap: Number(b.SoLuongNhap ?? 1),
        trangThai: b.TrangThai || 'Nháp',
      };
    });
    setItemEdits(next);
  };

  const findBookTitle = (maSach, fallbackTitle = '') => {
    if (fallbackTitle) return fallbackTitle;
    const found = suggestions.find((s) => s.MaSach === maSach);
    return found?.TenSach || '';
  };

  const loadData = async ({ keepFeedback = false, preserveLocalBatches = false } = {}) => {
    setLoading(true);
    if (!keepFeedback) setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${API_URL}/dot-nhap`);
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('API chưa kết nối — đang dùng dữ liệu cục bộ');
      }
      if (!res.ok) throw new Error(data.message || 'Lỗi tải dữ liệu đợt nhập');

      const sug = Array.isArray(data.suggestions) ? data.suggestions : [];
      const local = readLocal();
      const apiBat = (Array.isArray(data.batches) ? data.batches : []).filter(
        (b) => String(b.MaSach || '').trim() !== ''
      );

      let bat = apiBat;
      if (preserveLocalBatches && (local.batches || []).length > 0) {
        const mergedMap = new Map();
        apiBat.forEach((item) => {
          mergedMap.set(`${getBatchGroupKey(item)}::${item.MaSach}`, item);
        });
        (local.batches || []).forEach((item) => {
          const k = `${getBatchGroupKey(item)}::${item.MaSach}`;
          if (!mergedMap.has(k)) {
            mergedMap.set(k, item);
          }
        });
        bat = Array.from(mergedMap.values());
      } else if (bat.length === 0 && (local.batches || []).length > 0) {
        bat = local.batches;
      }

      writeLocal({ suggestions: sug, batches: bat });
      setSuggestions(sug);
      setBatches(bat);
      initItemEdits(bat);
    } catch (err) {
      const local = readLocal();
      const sug = local.suggestions || [];
      const bat = (local.batches || []).filter((b) => String(b.MaSach || '').trim() !== '');
      setSuggestions(sug);
      setBatches(bat);
      initItemEdits(bat);
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const groupedBatches = React.useMemo(() => {
    const map = new Map();
    batches.forEach((b, idx) => {
      const cleanCode = String(b.MaSach || '').trim();
      if (!cleanCode) return;
      const batchName = getBatchGroupKey(b);
      if (!map.has(batchName)) {
        map.set(batchName, {
          batchName,
          maDot: b.MaDot || batchName,
          items: [],
          totalQty: 0,
          status: 'Đã chốt',
        });
      }
      const grp = map.get(batchName);
      const itemKey = getItemKey(b, idx);
      const qty = Math.max(1, Number(b.SoLuongNhap ?? 1));
      const st = b.TrangThai || 'Nháp';
      grp.items.push({
        ...b,
        MaSach: cleanCode,
        TenSach: findBookTitle(cleanCode, b.TenSach),
        SoLuongNhap: qty,
        _itemKey: itemKey,
      });
      grp.totalQty += qty;
      if (st !== 'Đã chốt') {
        grp.status = 'Nháp';
      }
    });
    return Array.from(map.values());
  }, [batches, suggestions]);

  const visibleGroups =
    statusFilter === 'all'
      ? groupedBatches
      : groupedBatches.filter((g) => g.status === statusFilter);

  const toggleExpand = (batchName) => {
    setExpandedBatches((prev) => ({ ...prev, [batchName]: !prev[batchName] }));
  };

  const upsertBatchItem = async ({
    batchName,
    maDot,
    maSach,
    tenSach = '',
    soLuongNhap,
    trangThai = 'Nháp',
    existingId = null,
    mergeIfSameBook = false,
  }) => {
    const cleanBatchName = String(batchName || '').trim() || getDefaultBatchName();
    const cleanBookCode = String(maSach || '').trim();
    const qty = Math.max(1, Math.floor(Number(soLuongNhap ?? 1)));

    if (!cleanBookCode) {
      setFeedback({ type: 'error', text: 'Mã sách không được để trống.' });
      return;
    }

    const existingGroup = groupedBatches.find((g) => g.batchName === cleanBatchName);
    const targetMaDot =
      maDot ||
      existingGroup?.maDot ||
      `DN${new Date().toISOString().slice(0, 7).replace('-', '')}`;
    const resolvedTitle = findBookTitle(cleanBookCode, tenSach);

    const buildNextList = (sourceList) => {
      const currentList = (Array.isArray(sourceList) ? sourceList : []).filter(
        (item) => String(item.MaSach || '').trim() !== ''
      );
      const sameIdx = currentList.findIndex(
        (item) =>
          getBatchGroupKey(item) === cleanBatchName &&
          String(item.MaSach || '').trim() === cleanBookCode
      );

      if (sameIdx >= 0) {
        const prevQty = Number(currentList[sameIdx].SoLuongNhap ?? 1);
        return currentList.map((item, i) =>
          i === sameIdx
            ? {
                ...item,
                MaDot: targetMaDot,
                TenDot: cleanBatchName,
                MaSach: cleanBookCode,
                TenSach: resolvedTitle || item.TenSach || '',
                SoLuongNhap: mergeIfSameBook ? prevQty + qty : qty,
                TrangThai: trangThai,
                NgayCapNhat: new Date().toISOString(),
              }
            : item
        );
      }

      return [
        {
          Id: existingId || Date.now() + Math.floor(Math.random() * 1000),
          MaDot: targetMaDot,
          TenDot: cleanBatchName,
          MaSach: cleanBookCode,
          TenSach: resolvedTitle,
          SoLuongNhap: qty,
          TrangThai: trangThai,
          NgayCapNhat: new Date().toISOString(),
        },
        ...currentList,
      ];
    };

    setFeedback({ type: '', text: '' });
    setStatusFilter('all');
    setExpandedBatches((prev) => ({ ...prev, [cleanBatchName]: true }));

    const local = readLocal();
    const optimisticList = buildNextList(batches.length ? batches : local.batches);
    writeLocal({ suggestions: local.suggestions || suggestions, batches: optimisticList });
    setBatches(optimisticList);
    initItemEdits(optimisticList);

    try {
      const res = await fetch(`${API_URL}/dot-nhap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: existingId,
          maDot: targetMaDot,
          tenDot: cleanBatchName,
          maSach: cleanBookCode,
          tenSach: resolvedTitle,
          soLuongNhap: qty,
          trangThai,
        }),
      });
      const text = await res.text();
      const data = JSON.parse(text);
      if (!res.ok) throw new Error(data.message || 'Lưu kỳ đề xuất thất bại');

      setFeedback({
        type: 'success',
        text: `Đã đưa ${cleanBookCode}${resolvedTitle ? ` (${resolvedTitle})` : ''} — SL: ${qty} vào "${cleanBatchName}" (${trangThai}).`,
      });
      await loadData({ keepFeedback: true, preserveLocalBatches: true });
    } catch {
      setFeedback({
        type: 'success',
        text: `Đã đưa ${cleanBookCode}${resolvedTitle ? ` (${resolvedTitle})` : ''} — SL: ${qty} vào "${cleanBatchName}".`,
      });
    }
  };

  const handleUseSuggestion = async (s) => {
    const activeBatchName = tenDot.trim() || getDefaultBatchName();
    await upsertBatchItem({
      batchName: activeBatchName,
      maSach: s.MaSach,
      tenSach: s.TenSach || '',
      soLuongNhap: Number(s.SoLuongGoiY || 5),
      trangThai: 'Nháp',
      mergeIfSameBook: true,
    });
  };

  const handleSaveDetailItem = async (grp, item) => {
    const edit = itemEdits[item._itemKey] || {
      maSach: item.MaSach,
      tenSach: item.TenSach,
      soLuongNhap: item.SoLuongNhap,
      trangThai: item.TrangThai || 'Nháp',
    };
    await upsertBatchItem({
      batchName: grp.batchName,
      maDot: grp.maDot,
      maSach: edit.maSach,
      tenSach: edit.tenSach,
      soLuongNhap: edit.soLuongNhap,
      trangThai: edit.trangThai,
      existingId: item.Id,
      mergeIfSameBook: false,
    });
  };

  const handleFinalizeBatchGroup = async (grp) => {
    if (!window.confirm(`Chốt toàn bộ ${grp.items.length} đầu sách trong "${grp.batchName}"?`)) return;
    for (const item of grp.items) {
      const edit = itemEdits[item._itemKey] || {};
      await upsertBatchItem({
        batchName: grp.batchName,
        maDot: grp.maDot,
        maSach: edit.maSach || item.MaSach,
        tenSach: edit.tenSach || item.TenSach,
        soLuongNhap: edit.soLuongNhap ?? item.SoLuongNhap,
        trangThai: 'Đã chốt',
        existingId: item.Id,
        mergeIfSameBook: false,
      });
    }
  };

  const handleDeleteBatchGroup = async (grp) => {
    if (!window.confirm(`Xóa kỳ đề xuất "${grp.batchName}" và toàn bộ sách bên trong?`)) return;
    try {
      await fetch(`${API_URL}/dot-nhap/${encodeURIComponent(grp.maDot)}`, {
        method: 'DELETE',
      });
    } catch {}
    const nextBatches = batches.filter((b) => getBatchGroupKey(b) !== grp.batchName);
    const local = readLocal();
    writeLocal({ ...local, batches: nextBatches });
    setBatches(nextBatches);
    initItemEdits(nextBatches);
  };

  const handleDeleteSingleItem = async (grp, item) => {
    if (!window.confirm(`Xóa sách ${item.MaSach} khỏi "${grp.batchName}"?`)) return;
    const nextBatches = batches.filter((b, i) => getItemKey(b, i) !== item._itemKey);
    const local = readLocal();
    writeLocal({ ...local, batches: nextBatches });
    setBatches(nextBatches);
    initItemEdits(nextBatches);
  };

  const buildExportData = (targetBatchName = null) => {
    const sourceGroups = targetBatchName
      ? groupedBatches.filter((g) => g.batchName === targetBatchName)
      : visibleGroups;

    const headers = ['Tên kỳ đề xuất', 'Mã kỳ', 'Mã sách', 'Tên sách', 'Số lượng', 'Trạng thái'];
    const bodyRows = [];
    sourceGroups.forEach((grp) => {
      grp.items.forEach((item) => {
        bodyRows.push([
          grp.batchName,
          grp.maDot,
          item.MaSach || '',
          item.TenSach || '',
          Number(item.SoLuongNhap || 0),
          item.TrangThai || 'Nháp',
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
    downloadCsv(`de-xuat-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`, [
      headers,
      ...bodyRows,
    ]);
  };

  const handleDownloadExcel = (targetBatchName = null) => {
    const { headers, bodyRows } = buildExportData(targetBatchName);
    const suffix = targetBatchName
      ? targetBatchName.replace(/[^a-zA-Z0-9-_]+/g, '-')
      : 'tat-ca-ky';
    downloadExcel(
      `de-xuat-${suffix}-${new Date().toISOString().slice(0, 10)}.xls`,
      headers,
      bodyRows
    );
  };

  return (
    <div className="proc-page">
      <div className="proc-header">
        <div>
          <h2 className="proc-title">Đề xuất bổ sung &amp; Gợi ý sách hot</h2>
          <p className="proc-subtitle">
            Gom nhiều đầu sách vào chung 1 kỳ đề xuất, mở kỳ để xem chi tiết từng sách, chốt kỳ hoặc xuất file (nhập kho thực tế làm tại tab Kho sách).
          </p>
        </div>
      </div>

      <div className="proc-card" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="proc-bold">Kỳ đề xuất đang chọn:</span>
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
        <div className={`proc-alert ${feedback.type === 'error' ? 'proc-alert--error' : 'proc-alert--success'}`}>
          {feedback.text}
        </div>
      )}

      {loading ? (
        <p>Đang tải gợi ý và danh sách kỳ đề xuất...</p>
      ) : (
        <>
          <h3 className="proc-section-title">Gợi ý sách hot nên bổ sung</h3>
          <div className="proc-table-wrap">
            <table className="proc-table">
              <thead>
                <tr>
                  <th>Mã sách</th>
                  <th>Tên sách</th>
                  <th>Thể loại</th>
                  <th>Lượt mượn</th>
                  <th>Bản hiện có</th>
                  <th>Gợi ý nhập</th>
                  <th>Đề xuất</th>
                </tr>
              </thead>
              <tbody>
                {suggestions.length === 0 ? (
                  <tr>
                    <td colSpan="7">Chưa có dữ liệu gợi ý sách hot.</td>
                  </tr>
                ) : (
                  suggestions.map((s) => (
                    <tr key={s.MaSach}>
                      <td className="proc-bold">{s.MaSach}</td>
                      <td>{s.TenSach}</td>
                      <td>{s.TheLoai}</td>
                      <td>{s.LuotMuon}</td>
                      <td>{s.SoBanHienCo}</td>
                      <td className="proc-bold">{s.SoLuongGoiY}</td>
                      <td>
                        <button
                          type="button"
                          onClick={() => handleUseSuggestion(s)}
                          className="proc-btn-mini"
                        >
                          + Đưa vào kỳ
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              marginTop: 24,
              marginBottom: 12,
            }}
          >
            <h3 className="proc-section-title" style={{ margin: 0 }}>
              Danh sách các kỳ đề xuất bổ sung
            </h3>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="proc-input"
                style={{ width: 'auto', minWidth: 180 }}
              >
                <option value="all">Tất cả trạng thái ({groupedBatches.length} kỳ)</option>
                <option value="Nháp">Nháp</option>
                <option value="Đã chốt">Đã chốt</option>
              </select>
              <button
                type="button"
                onClick={() => handleDownloadCsv()}
                disabled={!visibleGroups.length}
                className="proc-btn-download"
              >
                ↓ Tải tất cả kỳ (.CSV)
              </button>
              <button
                type="button"
                onClick={() => handleDownloadExcel()}
                disabled={!visibleGroups.length}
                className="proc-btn-download"
              >
                ↓ Tải tất cả kỳ (.XLS)
              </button>
            </div>
          </div>

          <div className="proc-table-wrap">
            <table className="proc-table">
              <thead>
                <tr>
                  <th>Kỳ đề xuất / Mã sách</th>
                  <th>Tên sách / Số đầu sách</th>
                  <th>Số lượng</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {visibleGroups.length === 0 ? (
                  <tr>
                    <td colSpan="5">Chưa có kỳ đề xuất nào.</td>
                  </tr>
                ) : (
                  visibleGroups.map((grp) => {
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
                          <td className="proc-bold">{grp.totalQty}</td>
                          <td className="proc-bold">{grp.status}</td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <div className="proc-actions-cell">
                              <button
                                type="button"
                                onClick={() => toggleExpand(grp.batchName)}
                                className="proc-btn-mini"
                              >
                                {isOpen ? 'Thu gọn' : 'Mở kỳ'}
                              </button>
                              {grp.status !== 'Đã chốt' && (
                                <button
                                  type="button"
                                  onClick={() => handleFinalizeBatchGroup(grp)}
                                  className="proc-btn-draft"
                                >
                                  Chốt kỳ
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownloadExcel(grp.batchName)}
                                className="proc-btn-mini"
                              >
                                Tải kỳ
                              </button>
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
                          grp.items.map((item) => {
                            const edit = itemEdits[item._itemKey] || {
                              maSach: item.MaSach || '',
                              tenSach: item.TenSach || '',
                              soLuongNhap: Number(item.SoLuongNhap ?? 1),
                              trangThai: item.TrangThai || 'Nháp',
                            };
                            return (
                              <tr key={item._itemKey}>
                                <td style={{ paddingLeft: 28 }}>
                                  <input
                                    type="text"
                                    value={edit.maSach}
                                    onChange={(e) =>
                                      setItemEdits((prev) => ({
                                        ...prev,
                                        [item._itemKey]: { ...edit, maSach: e.target.value },
                                      }))
                                    }
                                    className="proc-input proc-input--sm"
                                  />
                                </td>
                                <td>{edit.tenSach || item.TenSach || 'Sách bổ sung'}</td>
                                <td>
                                  <input
                                    type="number"
                                    min="1"
                                    value={edit.soLuongNhap}
                                    onChange={(e) =>
                                      setItemEdits((prev) => ({
                                        ...prev,
                                        [item._itemKey]: {
                                          ...edit,
                                          soLuongNhap: e.target.value,
                                        },
                                      }))
                                    }
                                    className="proc-input proc-input--sm"
                                  />
                                </td>
                                <td>{edit.trangThai}</td>
                                <td>
                                  <div className="proc-actions-cell">
                                    <button
                                      type="button"
                                      onClick={() => handleSaveDetailItem(grp, item)}
                                      className="proc-btn-mini"
                                    >
                                      Lưu
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSingleItem(grp, item)}
                                      className="proc-btn-mini"
                                    >
                                      Xóa
                                    </button>
                                  </div>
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