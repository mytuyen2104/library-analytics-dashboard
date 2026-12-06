const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../config/db');
const { sendOverdueReminderEmail, isValidEmail } = require('../services/emailService');

const VALID_STATUSES = ['Chưa liên hệ', 'Đã nhắc nhở', 'Đã xử lý'];

async function ensureOverdueTable(pool) {
  await pool.request().query(`
    IF OBJECT_ID('dbo.XuLyQuaHan', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.XuLyQuaHan (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        MaMuon VARCHAR(50) NOT NULL,
        MaDocGia VARCHAR(50) NULL,
        TrangThaiXuLy NVARCHAR(100) NOT NULL DEFAULT N'Chưa liên hệ',
        GhiChu NVARCHAR(500) NULL,
        NgayCapNhat DATETIME NOT NULL DEFAULT GETDATE()
      );
    END;

    IF OBJECT_ID('dbo.LichSuXuLyQuaHan', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.LichSuXuLyQuaHan (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        MaMuon VARCHAR(50) NOT NULL,
        MaDocGia VARCHAR(50) NULL,
        HoTen NVARCHAR(200) NULL,
        Email NVARCHAR(200) NULL,
        MaSach VARCHAR(50) NULL,
        TenSach NVARCHAR(300) NULL,
        SoNgayTreHan INT NOT NULL DEFAULT 0,
        TrangThaiXuLy NVARCHAR(100) NOT NULL,
        GhiChu NVARCHAR(500) NULL,
        DaGuiEmail BIT NOT NULL DEFAULT 0,
        EmailTo NVARCHAR(200) NULL,
        TrangThaiGuiEmail NVARCHAR(300) NULL,
        NgayThucHien DATETIME NOT NULL DEFAULT GETDATE()
      );
    END;
  `);
}

const OVERDUE_CONDITION = `
  (
    mt.TrangThai LIKE N'%Quá hạn%'
    OR (
      ISNULL(mt.TrangThai, N'') <> N'Đã trả'
      AND mt.NgayTra IS NOT NULL
      AND mt.NgayTra < GETDATE()
    )
  )
  AND (mt.MaDocGia IS NULL OR LTRIM(RTRIM(mt.MaDocGia)) = '' OR mt.MaDocGia NOT LIKE 'S[0-9]%')
`;

const OVERDUE_DAYS_EXPR = `
  CASE
    WHEN mt.NgayTra IS NOT NULL AND DATEDIFF(DAY, mt.NgayTra, GETDATE()) > 0
      THEN DATEDIFF(DAY, mt.NgayTra, GETDATE())
    ELSE 0
  END
`;

router.get('/', async (req, res) => {
  try {
    const { trangThai = 'Tất cả', q = '' } = req.query;
    const pool = await getPool();
    await ensureOverdueTable(pool);

    const request = pool.request();
    request.input('trangThai', sql.NVarChar(100), trangThai);
    request.input('keyword', sql.NVarChar(150), `%${String(q || '').trim()}%`);

    const itemsResult = await request.query(`
      SELECT
        mt.MaMuon,
        mt.MaSach,
        ISNULL(s.TenSach, mt.MaSach) AS TenSach,
        mt.MaDocGia,
        ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), mt.MaDocGia) AS HoTen,
        ISNULL(NULLIF(LTRIM(RTRIM(dg.Email)), ''), N'Chưa cập nhật') AS Email,
        ISNULL(NULLIF(LTRIM(RTRIM(dg.SoDienThoai)), ''), N'Chưa cập nhật') AS SoDienThoai,
        mt.NgayMuon,
        mt.NgayTra,
        mt.TrangThai AS TrangThaiMuon,
        ${OVERDUE_DAYS_EXPR} AS SoNgayTreHan,
        CASE
          WHEN ISNULL(xl.TrangThaiXuLy, N'Chưa liên hệ') = N'Đã xử lý' THEN N'Đã xử lý'
          WHEN ISNULL(xl.TrangThaiXuLy, N'Chưa liên hệ') = N'Đã nhắc nhở' THEN N'Đã nhắc nhở'
          ELSE N'Chưa liên hệ'
        END AS TrangThaiXuLy,
        ISNULL(xl.GhiChu, N'') AS GhiChu,
        xl.NgayCapNhat
      FROM dbo.MuonTra mt
      LEFT JOIN dbo.Sach s ON mt.MaSach = s.MaSach
      LEFT JOIN dbo.DocGia dg ON mt.MaDocGia = dg.MaDocGia
      LEFT JOIN dbo.XuLyQuaHan xl ON mt.MaMuon = xl.MaMuon
      WHERE ${OVERDUE_CONDITION}
        AND (
          @trangThai = N'Tất cả'
          OR (
            CASE
              WHEN ISNULL(xl.TrangThaiXuLy, N'Chưa liên hệ') = N'Đã xử lý' THEN N'Đã xử lý'
              WHEN ISNULL(xl.TrangThaiXuLy, N'Chưa liên hệ') = N'Đã nhắc nhở' THEN N'Đã nhắc nhở'
              ELSE N'Chưa liên hệ'
            END
          ) = @trangThai
        )
        AND (
          @keyword = N'%%'
          OR mt.MaMuon LIKE @keyword
          OR mt.MaSach LIKE @keyword
          OR mt.MaDocGia LIKE @keyword
          OR ISNULL(s.TenSach, N'') LIKE @keyword
          OR ISNULL(dg.HoTen, N'') LIKE @keyword
          OR ISNULL(xl.GhiChu, N'') LIKE @keyword
        )
      ORDER BY SoNgayTreHan DESC, mt.NgayMuon DESC;
    `);

    const blockedResult = await pool.request().query(`
      WITH OverdueList AS (
        SELECT
          mt.MaMuon,
          mt.MaDocGia,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), mt.MaDocGia) AS HoTen,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.Email)), ''), N'Chưa cập nhật') AS Email,
          ${OVERDUE_DAYS_EXPR} AS SoNgayTreHan,
          ISNULL(xl.TrangThaiXuLy, N'Chưa liên hệ') AS TrangThaiXuLy
        FROM dbo.MuonTra mt
        LEFT JOIN dbo.DocGia dg ON mt.MaDocGia = dg.MaDocGia
        LEFT JOIN dbo.XuLyQuaHan xl ON mt.MaMuon = xl.MaMuon
        WHERE ${OVERDUE_CONDITION}
      )
      SELECT
        MaDocGia,
        MAX(HoTen) AS HoTen,
        MAX(Email) AS Email,
        COUNT(*) AS SoPhieuQuaHan,
        MAX(SoNgayTreHan) AS TreCaoNhat
      FROM OverdueList
      WHERE TrangThaiXuLy <> N'Đã xử lý'
        AND MaDocGia IS NOT NULL
        AND LTRIM(RTRIM(MaDocGia)) <> ''
      GROUP BY MaDocGia
      HAVING COUNT(*) > 0
      ORDER BY TreCaoNhat DESC, SoPhieuQuaHan DESC;
    `);

    res.json({
      items: itemsResult.recordset,
      blockedReaders: blockedResult.recordset,
    });
  } catch (err) {
    console.error('GET /api/qua-han error:', err);
    res.status(500).json({ message: `Lỗi tải danh sách quá hạn: ${err.message}`, error: err.message });
  }
});

// Lấy lịch sử xử lý và gửi nhắc nhở quá hạn (hỗ trợ lọc theo tháng YYYY-MM và từ khóa q)
router.get('/lich-su', async (req, res) => {
  try {
    const { q = '', month = 'all' } = req.query;
    const pool = await getPool();
    await ensureOverdueTable(pool);

    const cleanMonth = String(month || 'all').trim();
    const request = pool.request();
    request.input('keyword', sql.NVarChar(150), `%${String(q || '').trim()}%`);
    request.input('monthStr', sql.VarChar(10), cleanMonth);

    const historyRes = await request.query(`
      SELECT TOP 1000
        Id,
        MaMuon,
        ISNULL(MaDocGia, N'') AS MaDocGia,
        ISNULL(HoTen, N'') AS HoTen,
        ISNULL(Email, N'') AS Email,
        ISNULL(MaSach, N'') AS MaSach,
        ISNULL(TenSach, N'') AS TenSach,
        ISNULL(SoNgayTreHan, 0) AS SoNgayTreHan,
        ISNULL(TrangThaiXuLy, N'Chưa liên hệ') AS TrangThaiXuLy,
        ISNULL(GhiChu, N'') AS GhiChu,
        ISNULL(DaGuiEmail, 0) AS DaGuiEmail,
        ISNULL(EmailTo, N'') AS EmailTo,
        ISNULL(TrangThaiGuiEmail, N'') AS TrangThaiGuiEmail,
        NgayThucHien
      FROM dbo.LichSuXuLyQuaHan
      WHERE (
          @monthStr = 'all'
          OR @monthStr = ''
          OR CONVERT(VARCHAR(7), NgayThucHien, 120) = @monthStr
        )
        AND (
          @keyword = N'%%'
          OR MaMuon LIKE @keyword
          OR ISNULL(MaDocGia, N'') LIKE @keyword
          OR ISNULL(HoTen, N'') LIKE @keyword
          OR ISNULL(TenSach, N'') LIKE @keyword
          OR ISNULL(TrangThaiXuLy, N'') LIKE @keyword
          OR ISNULL(GhiChu, N'') LIKE @keyword
        )
      ORDER BY NgayThucHien DESC, Id DESC;
    `);

    const monthsRes = await pool.request().query(`
      SELECT DISTINCT CONVERT(VARCHAR(7), NgayThucHien, 120) AS MonthKey
      FROM dbo.LichSuXuLyQuaHan
      WHERE NgayThucHien IS NOT NULL
      ORDER BY MonthKey DESC;
    `);

    res.json({
      history: historyRes.recordset,
      months: monthsRes.recordset.map((r) => r.MonthKey).filter(Boolean),
    });
  } catch (err) {
    console.error('GET /api/qua-han/lich-su error:', err);
    res.status(500).json({ message: `Lỗi tải lịch sử xử lý quá hạn: ${err.message}`, error: err.message });
  }
});

// Xóa 1 dòng lịch sử theo Id
router.delete('/lich-su/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'ID lịch sử không hợp lệ' });
    }
    const pool = await getPool();
    await ensureOverdueTable(pool);

    await pool.request()
      .input('id', sql.Int, id)
      .query(`DELETE FROM dbo.LichSuXuLyQuaHan WHERE Id = @id;`);

    res.json({ message: 'Đã xóa bản ghi lịch sử', id });
  } catch (err) {
    console.error('DELETE /api/qua-han/lich-su/:id error:', err);
    res.status(500).json({ message: `Lỗi xóa bản ghi lịch sử: ${err.message}`, error: err.message });
  }
});

// Xóa lịch sử theo tháng (?month=YYYY-MM) hoặc toàn bộ (?all=true)
router.delete('/lich-su', async (req, res) => {
  try {
    const { month = '', all = '' } = req.query;
    const pool = await getPool();
    await ensureOverdueTable(pool);

    const cleanMonth = String(month || '').trim();
    const deleteAll = String(all || '').toLowerCase() === 'true';

    if (deleteAll) {
      const delRes = await pool.request().query(`DELETE FROM dbo.LichSuXuLyQuaHan;`);
      return res.json({
        message: 'Đã xóa toàn bộ lịch sử xử lý quá hạn',
        deletedCount: delRes.rowsAffected?.[0] ?? 0,
      });
    }

    if (!/^\d{4}-\d{2}$/.test(cleanMonth)) {
      return res.status(400).json({ message: 'Vui lòng chọn tháng hợp lệ (YYYY-MM) hoặc chọn xóa toàn bộ' });
    }

    const delRes = await pool.request()
      .input('monthStr', sql.VarChar(10), cleanMonth)
      .query(`
        DELETE FROM dbo.LichSuXuLyQuaHan
        WHERE CONVERT(VARCHAR(7), NgayThucHien, 120) = @monthStr;
      `);

    res.json({
      message: `Đã xóa lịch sử tháng ${cleanMonth}`,
      deletedCount: delRes.rowsAffected?.[0] ?? 0,
    });
  } catch (err) {
    console.error('DELETE /api/qua-han/lich-su error:', err);
    res.status(500).json({ message: `Lỗi xóa lịch sử: ${err.message}`, error: err.message });
  }
});

router.put('/:maMuon', async (req, res) => {
  try {
    const { maMuon } = req.params;
    const { trangThaiXuLy = 'Chưa liên hệ', ghiChu = '' } = req.body;
    const pool = await getPool();
    await ensureOverdueTable(pool);

    const statusTrimmed = VALID_STATUSES.includes(String(trangThaiXuLy).trim())
      ? String(trangThaiXuLy).trim()
      : 'Chưa liên hệ';
    const noteTrimmed = String(ghiChu).trim();

    const loanLookup = await pool.request()
      .input('maMuon', sql.VarChar(50), maMuon)
      .query(`SELECT TOP 1 MaDocGia FROM dbo.MuonTra WHERE MaMuon = @maMuon;`);

    const maDocGia = loanLookup.recordset[0]?.MaDocGia || '';

    const prevRes = await pool.request()
      .input('maMuon', sql.VarChar(50), maMuon)
      .query(`SELECT TOP 1 TrangThaiXuLy, MaDocGia FROM dbo.XuLyQuaHan WHERE MaMuon = @maMuon;`);

    const prevRow = prevRes.recordset[0] || null;
    const effectiveReaderId = maDocGia || prevRow?.MaDocGia || '';

    const reqWrite = pool.request();
    reqWrite.input('maMuon', sql.VarChar(50), maMuon);
    reqWrite.input('maDocGia', sql.VarChar(50), effectiveReaderId);
    reqWrite.input('trangThaiXuLy', sql.NVarChar(100), statusTrimmed);
    reqWrite.input('ghiChu', sql.NVarChar(500), noteTrimmed);

    if (prevRow) {
      await reqWrite.query(`
        UPDATE dbo.XuLyQuaHan
        SET
          MaDocGia = CASE WHEN LTRIM(RTRIM(@maDocGia)) <> '' THEN @maDocGia ELSE MaDocGia END,
          TrangThaiXuLy = @trangThaiXuLy,
          GhiChu = @ghiChu,
          NgayCapNhat = GETDATE()
        WHERE MaMuon = @maMuon;
      `);
    } else {
      await reqWrite.query(`
        INSERT INTO dbo.XuLyQuaHan (MaMuon, MaDocGia, TrangThaiXuLy, GhiChu, NgayCapNhat)
        VALUES (@maMuon, @maDocGia, @trangThaiXuLy, @ghiChu, GETDATE());
      `);
    }

    const detailRes = await pool.request()
      .input('maMuon', sql.VarChar(50), maMuon)
      .query(`
        SELECT TOP 1
          mt.MaMuon,
          mt.MaSach,
          ISNULL(s.TenSach, mt.MaSach) AS TenSach,
          mt.MaDocGia,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), mt.MaDocGia) AS HoTen,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.Email)), ''), N'Chưa cập nhật') AS Email,
          mt.NgayMuon,
          mt.NgayTra,
          ${OVERDUE_DAYS_EXPR} AS SoNgayTreHan,
          ISNULL(xl.TrangThaiXuLy, N'Chưa liên hệ') AS TrangThaiXuLy,
          ISNULL(xl.GhiChu, N'') AS GhiChu
        FROM dbo.MuonTra mt
        LEFT JOIN dbo.Sach s ON mt.MaSach = s.MaSach
        LEFT JOIN dbo.DocGia dg ON mt.MaDocGia = dg.MaDocGia
        LEFT JOIN dbo.XuLyQuaHan xl ON mt.MaMuon = xl.MaMuon
        WHERE mt.MaMuon = @maMuon;
      `);

    const loanInfo = detailRes.recordset[0] || {
      MaMuon: maMuon,
      MaDocGia: effectiveReaderId,
      TrangThaiXuLy: statusTrimmed,
      GhiChu: noteTrimmed,
    };

    let emailResult = null;
    const isFirstReminder = statusTrimmed === 'Đã nhắc nhở' && prevRow?.TrangThaiXuLy !== 'Đã nhắc nhở';

    if (isFirstReminder) {
      const cleanMail = loanInfo.Email ? String(loanInfo.Email).trim() : '';
      if (!isValidEmail(cleanMail)) {
        emailResult = { sent: false, reason: 'Độc giả chưa có email hợp lệ' };
      } else {
        try {
          await sendOverdueReminderEmail(loanInfo);
          emailResult = { sent: true, to: cleanMail };
        } catch (mailErr) {
          emailResult = { sent: false, reason: mailErr.message || 'Lỗi gửi email qua emailService' };
        }
      }
    } else if (statusTrimmed === 'Đã nhắc nhở') {
      emailResult = { sent: false, reason: 'Phiếu đã ở trạng thái Đã nhắc nhở trước đó' };
    }

    const mailStatusText = emailResult
      ? emailResult.sent
        ? `Đã gửi tới ${emailResult.to}`
        : `Không gửi: ${emailResult.reason}`
      : 'Không gửi';

    await pool.request()
      .input('maMuon', sql.VarChar(50), maMuon)
      .input('maDocGia', sql.VarChar(50), loanInfo.MaDocGia || effectiveReaderId || '')
      .input('hoTen', sql.NVarChar(200), loanInfo.HoTen || '')
      .input('email', sql.NVarChar(200), loanInfo.Email || '')
      .input('maSach', sql.VarChar(50), loanInfo.MaSach || '')
      .input('tenSach', sql.NVarChar(300), loanInfo.TenSach || '')
      .input('soNgayTreHan', sql.Int, Number(loanInfo.SoNgayTreHan ?? 0))
      .input('trangThaiXuLy', sql.NVarChar(100), statusTrimmed)
      .input('ghiChu', sql.NVarChar(500), noteTrimmed)
      .input('daGuiEmail', sql.Bit, emailResult?.sent ? 1 : 0)
      .input('emailTo', sql.NVarChar(200), emailResult?.sent ? emailResult.to : '')
      .input('trangThaiGuiEmail', sql.NVarChar(300), mailStatusText)
      .query(`
        INSERT INTO dbo.LichSuXuLyQuaHan (
          MaMuon, MaDocGia, HoTen, Email, MaSach, TenSach,
          SoNgayTreHan, TrangThaiXuLy, GhiChu, DaGuiEmail, EmailTo, TrangThaiGuiEmail, NgayThucHien
        )
        VALUES (
          @maMuon, @maDocGia, @hoTen, @email, @maSach, @tenSach,
          @soNgayTreHan, @trangThaiXuLy, @ghiChu, @daGuiEmail, @emailTo, @trangThaiGuiEmail, GETDATE()
        );
      `);

    res.json({
      message: emailResult?.sent
        ? `Đã gửi nhắc nhở quá hạn tới email ${emailResult.to}`
        : `Đã cập nhật phiếu ${maMuon} (${statusTrimmed})`,
      maMuon,
      item: loanInfo,
      emailResult,
    });
  } catch (err) {
    console.error('PUT /api/qua-han/:maMuon error:', err);
    res.status(500).json({ message: `Lỗi cập nhật phiếu quá hạn: ${err.message}`, error: err.message });
  }
});

module.exports = router;