const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../config/db');
const {
  readInventoryHistory,
  appendInventoryHistory,
  writeInventoryHistory,
} = require('../utils/helpers');

// Tìm mã số nhỏ nhất chưa sử dụng theo tiền tố (ví dụ S0001..S0005, xóa S0003 -> trả về S0003)
async function getNextAvailableBookCode(executor, prefix = 'S', padLength = 4) {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escapedPrefix}(\\d+)$`, 'i');

  const res = await executor
    .request()
    .input('prefixLike', sql.VarChar(20), `${prefix}%`)
    .query(`
      SELECT MaSach
      FROM dbo.Sach
      WHERE MaSach LIKE @prefixLike
    `);

  const usedNumbers = new Set(
    res.recordset
      .map((row) => String(row.MaSach || '').trim())
      .map((code) => {
        const match = pattern.exec(code);
        return match ? parseInt(match[1], 10) : null;
      })
      .filter((num) => num !== null && num > 0)
  );

  let nextNumber = 1;
  while (usedNumbers.has(nextNumber)) {
    nextNumber += 1;
  }

  return `${prefix}${String(nextNumber).padStart(padLength, '0')}`;
}

// Lấy lịch sử thêm / nhập kho sách
router.get('/lich-su', (req, res) => {
  res.json(readInventoryHistory());
});

// Lấy danh sách sách trong kho
router.get('/', async (req, res) => {
  try {
    const { search = '' } = req.query;
    const pool = await getPool();
    const result = await pool
      .request()
      .input('search', sql.NVarChar, `%${search}%`)
      .query(`
        SELECT MaSach, TenSach, TacGia, TheLoai, SoBanHienCo, NamXuatBan
        FROM dbo.Sach
        WHERE TenSach LIKE @search OR MaSach LIKE @search OR TacGia LIKE @search
        ORDER BY MaSach DESC
      `);
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Lấy chi tiết phân bổ kho & danh sách phiếu đang mượn của 1 đầu sách
router.get('/:maSach/chi-tiet-kho', async (req, res) => {
  try {
    const { maSach } = req.params;
    const pool = await getPool();

    // 1. Lấy thông tin đầu sách hiện tại
    const bookRes = await pool
      .request()
      .input('MaSach', sql.VarChar(10), maSach)
      .query(`
        SELECT MaSach, TenSach, TacGia, TheLoai, SoBanHienCo, NamXuatBan
        FROM dbo.Sach
        WHERE MaSach = @MaSach
      `);

    if (bookRes.recordset.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy đầu sách!' });
    }

    // 2. Lấy danh sách các cuốn sách này đang được mượn (chưa trả / quá hạn)
    const loansRes = await pool
      .request()
      .input('MaSach', sql.VarChar(10), maSach)
      .query(`
        SELECT 
          m.MaMuon,
          m.MaDocGia,
          d.HoTen,
          d.MaSV_NV,
          d.LoaiDocGia,
          s.TenSach,
          CONVERT(varchar(10), m.NgayMuon, 23) AS NgayMuon,
          CONVERT(varchar(10), ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)), 23) AS HanTra,
          CASE 
            WHEN ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)) < CAST(GETDATE() AS DATE) THEN N'Quá hạn'
            ELSE m.TrangThai
          END AS TrangThai
        FROM dbo.MuonTra m
        JOIN dbo.Sach s ON m.MaSach = s.MaSach
        JOIN dbo.DocGia d ON m.MaDocGia = d.MaDocGia
        WHERE m.MaSach = @MaSach
          AND m.TrangThai <> N'Đã trả'
        ORDER BY m.NgayMuon DESC
      `);

    const book = bookRes.recordset[0];
    const activeLoans = loansRes.recordset;
    const soBanTrongKho = Number(book.SoBanHienCo || 0);
    const soBanDangMuon = activeLoans.length;

    res.json({
      book,
      soBanTrongKho,
      soBanDangMuon,
      tongSoBan: soBanTrongKho + soBanDangMuon,
      activeLoans,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Thêm đầu sách mới vào kho (chặn trùng Tên sách + Tác giả + Năm XB, ưu tiên lấp mã Sxxxx trống)
router.post('/', async (req, res) => {
  let transaction;
  try {
    const { MaSach, TenSach, TacGia, TheLoai, SoBanHienCo, NamXuatBan } = req.body;
    const pool = await getPool();

    const cleanTenSach = (TenSach || '').trim();
    const cleanTacGia = (TacGia || '').trim();
    const cleanNamXB = NamXuatBan ? Number(NamXuatBan) : null;
    const cleanSoBan = Number(SoBanHienCo ?? 0);

    if (!cleanTenSach) {
      return res.status(400).json({ error: 'Vui lòng nhập tên sách!' });
    }
    if (Number.isNaN(cleanSoBan) || cleanSoBan < 0) {
      return res.status(400).json({ error: 'Số lượng sách không hợp lệ!' });
    }

    const existingBooks = await pool
      .request()
      .input('TenSach', sql.NVarChar(255), cleanTenSach)
      .query(`
        SELECT MaSach, TenSach, TacGia, NamXuatBan, SoBanHienCo
        FROM dbo.Sach
        WHERE LTRIM(RTRIM(TenSach)) = @TenSach
      `);

    const normalize = (str) => (str || '').trim().toLowerCase().replace(/\s+/g, ' ');

    const duplicateBook = existingBooks.recordset.find((b) => {
      const sameTitle = normalize(b.TenSach) === normalize(cleanTenSach);
      const sameAuthor = normalize(b.TacGia) === normalize(cleanTacGia);
      const sameYear = (b.NamXuatBan || null) === cleanNamXB;
      return sameTitle && sameAuthor && sameYear;
    });

    if (duplicateBook) {
      return res.status(400).json({
        error: `Sách "${duplicateBook.TenSach}" (Tác giả: ${duplicateBook.TacGia || 'Chưa cập nhật'}, Năm XB: ${duplicateBook.NamXuatBan || 'N/A'}) đã tồn tại với mã ${duplicateBook.MaSach} (tồn kho: ${duplicateBook.SoBanHienCo} cuốn). Vui lòng kiểm tra lại và bấm nút "+ Nhập thêm" ở bảng bên dưới!`,
      });
    }

    transaction = new sql.Transaction(pool);
    await transaction.begin();

    const requestedCode = MaSach?.trim();
    if (requestedCode) {
      const existedCode = await new sql.Request(transaction)
        .input('MaSach', sql.VarChar(10), requestedCode)
        .query(`SELECT MaSach FROM dbo.Sach WHERE MaSach = @MaSach`);
      if (existedCode.recordset.length > 0) {
        await transaction.rollback();
        return res.status(400).json({ error: `Mã sách ${requestedCode} đã tồn tại!` });
      }
    }

    const finalMaSach = requestedCode || (await getNextAvailableBookCode(transaction, 'S', 4));

    await new sql.Request(transaction)
      .input('MaSach', sql.VarChar(10), finalMaSach)
      .input('TenSach', sql.NVarChar(255), cleanTenSach)
      .input('TacGia', sql.NVarChar(150), cleanTacGia || null)
      .input('TheLoai', sql.NVarChar(100), TheLoai)
      .input('SoBanHienCo', sql.Int, cleanSoBan)
      .input('NamXuatBan', sql.Int, cleanNamXB)
      .query(`
        INSERT INTO dbo.Sach (MaSach, TenSach, TacGia, TheLoai, SoBanHienCo, NamXuatBan)
        VALUES (@MaSach, @TenSach, @TacGia, @TheLoai, @SoBanHienCo, @NamXuatBan)
      `);

    await transaction.commit();

    appendInventoryHistory({
      id: Date.now(),
      thoiGian: new Date().toLocaleString('vi-VN'),
      loaiHanhDong: 'Thêm đầu sách mới',
      maSach: finalMaSach,
      tenSach: cleanTenSach,
      soLuongThem: cleanSoBan,
      tonSauNhap: cleanSoBan,
    });

    res.json({ message: 'Thêm sách mới vào kho thành công!', MaSach: finalMaSach });
  } catch (err) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (_) {}
    }
    res.status(500).json({ error: err.message });
  }
});

// Nhập bổ sung số lượng cho sách có sẵn
router.put('/:maSach/nhap-kho', async (req, res) => {
  try {
    const { maSach } = req.params;
    const { soLuongThem } = req.body;
    const pool = await getPool();

    await pool
      .request()
      .input('MaSach', sql.VarChar(10), maSach)
      .input('SoLuongThem', sql.Int, Number(soLuongThem))
      .query(`
        UPDATE dbo.Sach
        SET SoBanHienCo = SoBanHienCo + @SoLuongThem
        WHERE MaSach = @MaSach
      `);

    const infoRes = await pool
      .request()
      .input('MaSach', sql.VarChar(10), maSach)
      .query(`SELECT TenSach, SoBanHienCo FROM dbo.Sach WHERE MaSach = @MaSach`);

    if (infoRes.recordset.length > 0) {
      appendInventoryHistory({
        id: Date.now(),
        thoiGian: new Date().toLocaleString('vi-VN'),
        loaiHanhDong: 'Nhập bổ sung kho',
        maSach,
        tenSach: infoRes.recordset[0].TenSach,
        soLuongThem: Number(soLuongThem),
        tonSauNhap: infoRes.recordset[0].SoBanHienCo,
      });
    }

    res.json({ message: 'Cập nhật số lượng kho thành công!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Cập nhật thông tin metadata đầu sách (không ghi đè trực tiếp SoBanHienCo)
router.put('/:maSach', async (req, res) => {
  try {
    const { maSach } = req.params;
    const { TenSach, TacGia, TheLoai, NamXuatBan } = req.body;
    const pool = await getPool();

    const cleanTenSach = (TenSach || '').trim();
    const cleanTacGia = (TacGia || '').trim();
    const cleanTheLoai = (TheLoai || '').trim();
    const cleanNamXB =
      NamXuatBan === '' || NamXuatBan === null || NamXuatBan === undefined
        ? null
        : Number(NamXuatBan);

    if (!cleanTenSach) {
      return res.status(400).json({ error: 'Vui lòng nhập tên sách!' });
    }
    if (!cleanTheLoai) {
      return res.status(400).json({ error: 'Vui lòng chọn hoặc nhập thể loại!' });
    }
    if (cleanNamXB !== null && (Number.isNaN(cleanNamXB) || cleanNamXB < 1000 || cleanNamXB > 2100)) {
      return res.status(400).json({ error: 'Năm xuất bản không hợp lệ!' });
    }

    const checkBook = await pool
      .request()
      .input('MaSach', sql.VarChar(10), maSach)
      .query(`SELECT MaSach FROM dbo.Sach WHERE MaSach = @MaSach`);

    if (checkBook.recordset.length === 0) {
      return res.status(404).json({ error: `Không tìm thấy đầu sách có mã ${maSach}!` });
    }

    await pool
      .request()
      .input('MaSach', sql.VarChar(10), maSach)
      .input('TenSach', sql.NVarChar(255), cleanTenSach)
      .input('TacGia', sql.NVarChar(150), cleanTacGia || null)
      .input('TheLoai', sql.NVarChar(100), cleanTheLoai)
      .input('NamXuatBan', sql.Int, cleanNamXB)
      .query(`
        UPDATE dbo.Sach
        SET TenSach = @TenSach,
            TacGia = @TacGia,
            TheLoai = @TheLoai,
            NamXuatBan = @NamXuatBan
        WHERE MaSach = @MaSach
      `);

    res.json({ message: `Đã cập nhật thông tin đầu sách ${maSach} thành công!` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Xóa toàn bộ lịch sử nhập kho (đặt trước route /:maSach để không bị bắt nhầm)
router.delete('/lich-su', (req, res) => {
  try {
    writeInventoryHistory([]);
    res.json({ message: 'Đã xóa toàn bộ lịch sử nhập kho!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Xóa 1 dòng lịch sử theo id
router.delete('/lich-su/:id', (req, res) => {
  try {
    const targetId = Number(req.params.id);
    const history = readInventoryHistory().filter((item) => item.id !== targetId);
    writeInventoryHistory(history);
    res.json({ message: 'Đã xóa mục lịch sử!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Xóa đầu sách (chỉ cho phép xóa nếu đầu sách chưa từng phát sinh giao dịch mượn trả)
router.delete('/:maSach', async (req, res) => {
  try {
    const { maSach } = req.params;
    const pool = await getPool();

    const checkLoans = await pool
      .request()
      .input('MaSach', sql.VarChar(10), maSach)
      .query(`SELECT COUNT(*) AS TongMuon FROM dbo.MuonTra WHERE MaSach = @MaSach`);

    const tongMuon = Number(checkLoans.recordset[0]?.TongMuon || 0);
    if (tongMuon > 0) {
      return res.status(400).json({
        error: `Không thể xóa đầu sách ${maSach} vì đã có ${tongMuon} lượt mượn trong lịch sử lưu trữ!`,
      });
    }

    await pool
      .request()
      .input('MaSach', sql.VarChar(10), maSach)
      .query(`DELETE FROM dbo.Sach WHERE MaSach = @MaSach`);

    res.json({ message: `Đã xóa đầu sách ${maSach} khỏi kho thành công!` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;