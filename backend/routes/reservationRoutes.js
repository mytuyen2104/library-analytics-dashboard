const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../config/db');
const { sendReservationNotificationEmail, isValidEmail } = require('../services/emailService');

const VALID_RESERVATION_STATUSES = ['Chờ xử lý', 'Sẵn sàng nhận', 'Đã hoàn tất', 'Đã hủy'];

async function ensureReservationTables(pool) {
  await pool.request().query(`
    IF OBJECT_ID('dbo.DatTruocSach', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.DatTruocSach (
        MaDatTruoc VARCHAR(50) NOT NULL PRIMARY KEY,
        MaSach VARCHAR(50) NOT NULL,
        MaDocGia VARCHAR(50) NOT NULL,
        NgayDat DATETIME NOT NULL DEFAULT GETDATE(),
        TrangThai NVARCHAR(100) NOT NULL DEFAULT N'Chờ xử lý',
        GhiChu NVARCHAR(500) NULL
      );
    END;

    IF OBJECT_ID('dbo.LichSuDatTruoc', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.LichSuDatTruoc (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        MaDatTruoc VARCHAR(50) NOT NULL,
        MaSach VARCHAR(50) NULL,
        TenSach NVARCHAR(300) NULL,
        MaDocGia VARCHAR(50) NULL,
        HoTen NVARCHAR(200) NULL,
        Email NVARCHAR(200) NULL,
        TrangThai NVARCHAR(100) NOT NULL,
        GhiChu NVARCHAR(500) NULL,
        ThaoTac NVARCHAR(200) NULL,
        TrangThaiGuiEmail NVARCHAR(300) NULL,
        NgayThucHien DATETIME NOT NULL DEFAULT GETDATE()
      );
    END;
  `);
}

async function generateNextReservationId(pool) {
  const res = await pool.request().query(`
    SELECT TOP 1 MaDatTruoc
    FROM dbo.DatTruocSach
    WHERE MaDatTruoc LIKE 'DT%'
    ORDER BY LEN(MaDatTruoc) DESC, MaDatTruoc DESC;
  `);
  const lastId = res.recordset[0]?.MaDatTruoc || 'DT0000';
  const numPart = parseInt(String(lastId).replace(/\D/g, ''), 10);
  const nextNum = Number.isNaN(numPart) ? 1 : numPart + 1;
  return `DT${String(nextNum).padStart(4, '0')}`;
}

async function notifyReaderSafe(payload) {
  const cleanMail = payload?.Email ? String(payload.Email).trim() : '';
  if (!isValidEmail(cleanMail)) {
    return { sent: false, reason: 'Độc giả chưa có email hợp lệ' };
  }
  try {
    await sendReservationNotificationEmail({ ...payload, Email: cleanMail });
    return { sent: true, to: cleanMail };
  } catch (err) {
    return { sent: false, reason: err.message || 'Lỗi gửi email' };
  }
}

async function writeReservationHistory(pool, entry) {
  await pool.request()
    .input('maDatTruoc', sql.VarChar(50), entry.MaDatTruoc || '')
    .input('maSach', sql.VarChar(50), entry.MaSach || '')
    .input('tenSach', sql.NVarChar(300), entry.TenSach || '')
    .input('maDocGia', sql.VarChar(50), entry.MaDocGia || '')
    .input('hoTen', sql.NVarChar(200), entry.HoTen || '')
    .input('email', sql.NVarChar(200), entry.Email || '')
    .input('trangThai', sql.NVarChar(100), entry.TrangThai || '')
    .input('ghiChu', sql.NVarChar(500), entry.GhiChu || '')
    .input('thaoTac', sql.NVarChar(200), entry.ThaoTac || '')
    .input('trangThaiGuiEmail', sql.NVarChar(300), entry.TrangThaiGuiEmail || 'Không gửi')
    .query(`
      INSERT INTO dbo.LichSuDatTruoc (
        MaDatTruoc, MaSach, TenSach, MaDocGia, HoTen, Email,
        TrangThai, GhiChu, ThaoTac, TrangThaiGuiEmail, NgayThucHien
      )
      VALUES (
        @maDatTruoc, @maSach, @tenSach, @maDocGia, @hoTen, @email,
        @trangThai, @ghiChu, @thaoTac, @trangThaiGuiEmail, GETDATE()
      );
    `);
}

router.get('/', async (req, res) => {
  try {
    const { trangThai = 'Tất cả', q = '' } = req.query;
    const pool = await getPool();
    await ensureReservationTables(pool);

    const request = pool.request();
    request.input('trangThai', sql.NVarChar(100), trangThai);
    request.input('keyword', sql.NVarChar(150), `%${String(q || '').trim()}%`);

    const result = await request.query(`
      SELECT
        dt.MaDatTruoc,
        dt.MaSach,
        ISNULL(s.TenSach, dt.MaSach) AS TenSach,
        ISNULL(s.SoBanHienCo, 0) AS SoBanHienCo,
        dt.MaDocGia,
        ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), dt.MaDocGia) AS HoTen,
        ISNULL(NULLIF(LTRIM(RTRIM(dg.Email)), ''), N'Chưa cập nhật') AS Email,
        dt.NgayDat,
        dt.TrangThai,
        ISNULL(dt.GhiChu, N'') AS GhiChu
      FROM dbo.DatTruocSach dt
      LEFT JOIN dbo.Sach s ON dt.MaSach = s.MaSach
      LEFT JOIN dbo.DocGia dg ON dt.MaDocGia = dg.MaDocGia
      WHERE (@trangThai = N'Tất cả' OR dt.TrangThai = @trangThai)
        AND (
          @keyword = N'%%'
          OR dt.MaDatTruoc LIKE @keyword
          OR dt.MaSach LIKE @keyword
          OR dt.MaDocGia LIKE @keyword
          OR ISNULL(s.TenSach, N'') LIKE @keyword
          OR ISNULL(dg.HoTen, N'') LIKE @keyword
          OR ISNULL(dt.GhiChu, N'') LIKE @keyword
        )
      ORDER BY dt.NgayDat DESC, dt.MaDatTruoc DESC;
    `);

    res.json({ items: result.recordset });
  } catch (err) {
    console.error('GET /api/dat-truoc error:', err);
    res.status(500).json({ message: `Lỗi tải danh sách đặt trước: ${err.message}` });
  }
});

router.get('/lich-su', async (req, res) => {
  try {
    const { q = '', month = 'all' } = req.query;
    const pool = await getPool();
    await ensureReservationTables(pool);

    const cleanMonth = String(month || 'all').trim();
    const request = pool.request();
    request.input('keyword', sql.NVarChar(150), `%${String(q || '').trim()}%`);
    request.input('monthStr', sql.VarChar(10), cleanMonth);

    const historyRes = await request.query(`
      SELECT TOP 1000
        Id,
        MaDatTruoc,
        ISNULL(MaSach, N'') AS MaSach,
        ISNULL(TenSach, N'') AS TenSach,
        ISNULL(MaDocGia, N'') AS MaDocGia,
        ISNULL(HoTen, N'') AS HoTen,
        ISNULL(Email, N'') AS Email,
        ISNULL(TrangThai, N'') AS TrangThai,
        ISNULL(GhiChu, N'') AS GhiChu,
        ISNULL(ThaoTac, N'') AS ThaoTac,
        ISNULL(TrangThaiGuiEmail, N'') AS TrangThaiGuiEmail,
        NgayThucHien
      FROM dbo.LichSuDatTruoc
      WHERE (
          @monthStr = 'all'
          OR @monthStr = ''
          OR CONVERT(VARCHAR(7), NgayThucHien, 120) = @monthStr
        )
        AND (
          @keyword = N'%%'
          OR MaDatTruoc LIKE @keyword
          OR ISNULL(MaSach, N'') LIKE @keyword
          OR ISNULL(TenSach, N'') LIKE @keyword
          OR ISNULL(MaDocGia, N'') LIKE @keyword
          OR ISNULL(HoTen, N'') LIKE @keyword
          OR ISNULL(TrangThai, N'') LIKE @keyword
          OR ISNULL(GhiChu, N'') LIKE @keyword
        )
      ORDER BY NgayThucHien DESC, Id DESC;
    `);

    const monthsRes = await pool.request().query(`
      SELECT DISTINCT CONVERT(VARCHAR(7), NgayThucHien, 120) AS MonthKey
      FROM dbo.LichSuDatTruoc
      WHERE NgayThucHien IS NOT NULL
      ORDER BY MonthKey DESC;
    `);

    res.json({
      history: historyRes.recordset,
      months: monthsRes.recordset.map((r) => r.MonthKey).filter(Boolean),
    });
  } catch (err) {
    console.error('GET /api/dat-truoc/lich-su error:', err);
    res.status(500).json({ message: `Lỗi tải lịch sử đặt trước: ${err.message}` });
  }
});

router.delete('/lich-su/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'ID lịch sử không hợp lệ' });
    }
    const pool = await getPool();
    await ensureReservationTables(pool);

    await pool.request()
      .input('id', sql.Int, id)
      .query(`DELETE FROM dbo.LichSuDatTruoc WHERE Id = @id;`);

    res.json({ message: 'Đã xóa bản ghi lịch sử đặt trước', id });
  } catch (err) {
    console.error('DELETE /api/dat-truoc/lich-su/:id error:', err);
    res.status(500).json({ message: `Lỗi xóa lịch sử đặt trước: ${err.message}` });
  }
});

router.delete('/lich-su', async (req, res) => {
  try {
    const { month = '', all = '' } = req.query;
    const pool = await getPool();
    await ensureReservationTables(pool);

    const cleanMonth = String(month || '').trim();
    const deleteAll = String(all || '').toLowerCase() === 'true';

    if (deleteAll) {
      const delRes = await pool.request().query(`DELETE FROM dbo.LichSuDatTruoc;`);
      return res.json({
        message: 'Đã xóa toàn bộ lịch sử đặt trước',
        deletedCount: delRes.rowsAffected?.[0] ?? 0,
      });
    }

    if (!/^\d{4}-\d{2}$/.test(cleanMonth)) {
      return res.status(400).json({ message: 'Tháng không hợp lệ (YYYY-MM)' });
    }

    const delRes = await pool.request()
      .input('monthStr', sql.VarChar(10), cleanMonth)
      .query(`
        DELETE FROM dbo.LichSuDatTruoc
        WHERE CONVERT(VARCHAR(7), NgayThucHien, 120) = @monthStr;
      `);

    res.json({
      message: `Đã xóa lịch sử đặt trước tháng ${cleanMonth}`,
      deletedCount: delRes.rowsAffected?.[0] ?? 0,
    });
  } catch (err) {
    console.error('DELETE /api/dat-truoc/lich-su error:', err);
    res.status(500).json({ message: `Lỗi xóa lịch sử đặt trước: ${err.message}` });
  }
});

router.post('/', async (req, res) => {
  try {
    const { maSach, maDocGia, ghiChu = '' } = req.body;
    const cleanBookId = String(maSach || '').trim().toUpperCase();
    const cleanReaderId = String(maDocGia || '').trim().toUpperCase();
    const cleanNote = String(ghiChu || '').trim();

    if (!cleanBookId || !cleanReaderId) {
      return res.status(400).json({ message: 'Vui lòng nhập đầy đủ Mã sách và Mã độc giả.' });
    }

    const pool = await getPool();
    await ensureReservationTables(pool);

    const bookRes = await pool.request()
      .input('maSach', sql.VarChar(50), cleanBookId)
      .query(`SELECT TOP 1 MaSach, TenSach, ISNULL(SoBanHienCo, 0) AS SoBanHienCo FROM dbo.Sach WHERE MaSach = @maSach;`);

    if (!bookRes.recordset.length) {
      return res.status(404).json({ message: `Không tìm thấy đầu sách ${cleanBookId}.` });
    }

    const readerRes = await pool.request()
      .input('maDocGia', sql.VarChar(50), cleanReaderId)
      .query(`
        SELECT TOP 1
          MaDocGia,
          ISNULL(NULLIF(LTRIM(RTRIM(HoTen)), ''), MaDocGia) AS HoTen,
          ISNULL(NULLIF(LTRIM(RTRIM(Email)), ''), N'Chưa cập nhật') AS Email
        FROM dbo.DocGia
        WHERE MaDocGia = @maDocGia;
      `);

    if (!readerRes.recordset.length) {
      return res.status(404).json({ message: `Không tìm thấy độc giả ${cleanReaderId}.` });
    }

    const maDatTruoc = await generateNextReservationId(pool);
    const book = bookRes.recordset[0];
    const reader = readerRes.recordset[0];

    await pool.request()
      .input('maDatTruoc', sql.VarChar(50), maDatTruoc)
      .input('maSach', sql.VarChar(50), book.MaSach)
      .input('maDocGia', sql.VarChar(50), reader.MaDocGia)
      .input('trangThai', sql.NVarChar(100), 'Chờ xử lý')
      .input('ghiChu', sql.NVarChar(500), cleanNote)
      .query(`
        INSERT INTO dbo.DatTruocSach (MaDatTruoc, MaSach, MaDocGia, NgayDat, TrangThai, GhiChu)
        VALUES (@maDatTruoc, @maSach, @maDocGia, GETDATE(), @trangThai, @ghiChu);
      `);

    const detailPayload = {
      MaDatTruoc: maDatTruoc,
      MaSach: book.MaSach,
      TenSach: book.TenSach,
      SoBanHienCo: book.SoBanHienCo,
      MaDocGia: reader.MaDocGia,
      HoTen: reader.HoTen,
      Email: reader.Email,
      NgayDat: new Date().toISOString().slice(0, 10),
      TrangThai: 'Chờ xử lý',
      GhiChu: cleanNote,
      HanhDong: 'CREATE',
    };

    const emailResult = await notifyReaderSafe(detailPayload);
    const mailStatusText = emailResult.sent
      ? `Đã gửi tới ${emailResult.to}`
      : `Không gửi: ${emailResult.reason}`;

    await writeReservationHistory(pool, {
      ...detailPayload,
      ThaoTac: 'Tạo đặt trước (Chờ xử lý)',
      TrangThaiGuiEmail: mailStatusText,
    });

    res.status(201).json({
      message: emailResult.sent
        ? `Đã tạo phiếu ${maDatTruoc} và gửi email thông báo tới ${emailResult.to}`
        : `Đã tạo phiếu ${maDatTruoc} (${mailStatusText})`,
      item: detailPayload,
      emailResult,
    });
  } catch (err) {
    console.error('POST /api/dat-truoc error:', err);
    res.status(500).json({ message: `Lỗi tạo phiếu đặt trước: ${err.message}` });
  }
});

router.put('/:maDatTruoc', async (req, res) => {
  try {
    const { maDatTruoc } = req.params;
    const { trangThai = 'Chờ xử lý', ghiChu = '' } = req.body;

    const cleanStatus = VALID_RESERVATION_STATUSES.includes(String(trangThai).trim())
      ? String(trangThai).trim()
      : 'Chờ xử lý';
    const cleanNote = String(ghiChu || '').trim();

    const pool = await getPool();
    await ensureReservationTables(pool);

    const existRes = await pool.request()
      .input('maDatTruoc', sql.VarChar(50), maDatTruoc)
      .query(`
        SELECT TOP 1
          dt.MaDatTruoc,
          dt.MaSach,
          ISNULL(s.TenSach, dt.MaSach) AS TenSach,
          ISNULL(s.SoBanHienCo, 0) AS SoBanHienCo,
          dt.MaDocGia,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), dt.MaDocGia) AS HoTen,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.Email)), ''), N'Chưa cập nhật') AS Email,
          dt.NgayDat
        FROM dbo.DatTruocSach dt
        LEFT JOIN dbo.Sach s ON dt.MaSach = s.MaSach
        LEFT JOIN dbo.DocGia dg ON dt.MaDocGia = dg.MaDocGia
        WHERE dt.MaDatTruoc = @maDatTruoc;
      `);

    if (!existRes.recordset.length) {
      return res.status(404).json({ message: `Không tìm thấy phiếu đặt trước ${maDatTruoc}.` });
    }

    await pool.request()
      .input('maDatTruoc', sql.VarChar(50), maDatTruoc)
      .input('trangThai', sql.NVarChar(100), cleanStatus)
      .input('ghiChu', sql.NVarChar(500), cleanNote)
      .query(`
        UPDATE dbo.DatTruocSach
        SET TrangThai = @trangThai, GhiChu = @ghiChu
        WHERE MaDatTruoc = @maDatTruoc;
      `);

    const row = existRes.recordset[0];
    const detailPayload = {
      ...row,
      TrangThai: cleanStatus,
      GhiChu: cleanNote,
      HanhDong: cleanStatus === 'Đã hủy' ? 'CANCEL' : 'UPDATE',
    };

    const emailResult = await notifyReaderSafe(detailPayload);
    const mailStatusText = emailResult.sent
      ? `Đã gửi tới ${emailResult.to}`
      : `Không gửi: ${emailResult.reason}`;

    await writeReservationHistory(pool, {
      ...detailPayload,
      ThaoTac: `Cập nhật trạng thái: ${cleanStatus}`,
      TrangThaiGuiEmail: mailStatusText,
    });

    res.json({
      message: emailResult.sent
        ? `Đã cập nhật ${maDatTruoc} (${cleanStatus}) và gửi email tới ${emailResult.to}`
        : `Đã cập nhật ${maDatTruoc} (${cleanStatus}) — ${mailStatusText}`,
      item: detailPayload,
      emailResult,
    });
  } catch (err) {
    console.error('PUT /api/dat-truoc/:maDatTruoc error:', err);
    res.status(500).json({ message: `Lỗi cập nhật phiếu đặt trước: ${err.message}` });
  }
});

router.delete('/:maDatTruoc', async (req, res) => {
  try {
    const { maDatTruoc } = req.params;
    const pool = await getPool();
    await ensureReservationTables(pool);

    const existRes = await pool.request()
      .input('maDatTruoc', sql.VarChar(50), maDatTruoc)
      .query(`
        SELECT TOP 1
          dt.MaDatTruoc,
          dt.MaSach,
          ISNULL(s.TenSach, dt.MaSach) AS TenSach,
          ISNULL(s.SoBanHienCo, 0) AS SoBanHienCo,
          dt.MaDocGia,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), dt.MaDocGia) AS HoTen,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.Email)), ''), N'Chưa cập nhật') AS Email,
          dt.NgayDat,
          dt.TrangThai,
          ISNULL(dt.GhiChu, N'') AS GhiChu
        FROM dbo.DatTruocSach dt
        LEFT JOIN dbo.Sach s ON dt.MaSach = s.MaSach
        LEFT JOIN dbo.DocGia dg ON dt.MaDocGia = dg.MaDocGia
        WHERE dt.MaDatTruoc = @maDatTruoc;
      `);

    if (!existRes.recordset.length) {
      return res.status(404).json({ message: `Không tìm thấy phiếu đặt trước ${maDatTruoc}.` });
    }

    const row = existRes.recordset[0];
    await pool.request()
      .input('maDatTruoc', sql.VarChar(50), maDatTruoc)
      .query(`DELETE FROM dbo.DatTruocSach WHERE MaDatTruoc = @maDatTruoc;`);

    const detailPayload = {
      ...row,
      TrangThai: 'Đã hủy',
      HanhDong: 'CANCEL',
    };

    const emailResult = await notifyReaderSafe(detailPayload);
    const mailStatusText = emailResult.sent
      ? `Đã gửi tới ${emailResult.to}`
      : `Không gửi: ${emailResult.reason}`;

    await writeReservationHistory(pool, {
      ...detailPayload,
      ThaoTac: 'Xóa / Hủy phiếu đặt trước',
      TrangThaiGuiEmail: mailStatusText,
    });

    res.json({
      message: emailResult.sent
        ? `Đã xóa phiếu ${maDatTruoc} và gửi email thông báo tới ${emailResult.to}`
        : `Đã xóa phiếu ${maDatTruoc} (${mailStatusText})`,
      emailResult,
    });
  } catch (err) {
    console.error('DELETE /api/dat-truoc/:maDatTruoc error:', err);
    res.status(500).json({ message: `Lỗi xóa phiếu đặt trước: ${err.message}` });
  }
});

module.exports = router;