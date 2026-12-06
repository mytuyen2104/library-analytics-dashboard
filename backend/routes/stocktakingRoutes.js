const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../config/db');

async function ensureDisposalTable(pool) {
  await pool.request().query(`
    IF OBJECT_ID('dbo.ThanhLyTaiLieu', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.ThanhLyTaiLieu (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        MaKy NVARCHAR(200) NULL,
        TheLoai NVARCHAR(150) NOT NULL,
        SoHeThong INT NOT NULL DEFAULT 0,
        SoThucTe INT NOT NULL DEFAULT 0,
        ChenhLech INT NOT NULL DEFAULT 0,
        SoLuongThanhLy INT NOT NULL DEFAULT 0,
        LyDo NVARCHAR(500) NULL,
        NgayTao DATETIME NOT NULL DEFAULT GETDATE()
      );
    END;

    IF COL_LENGTH('dbo.ThanhLyTaiLieu', 'MaKy') IS NULL
      ALTER TABLE dbo.ThanhLyTaiLieu ADD MaKy NVARCHAR(200) NULL;
    IF COL_LENGTH('dbo.ThanhLyTaiLieu', 'SoHeThong') IS NULL
      ALTER TABLE dbo.ThanhLyTaiLieu ADD SoHeThong INT NOT NULL DEFAULT 0;
    IF COL_LENGTH('dbo.ThanhLyTaiLieu', 'SoThucTe') IS NULL
      ALTER TABLE dbo.ThanhLyTaiLieu ADD SoThucTe INT NOT NULL DEFAULT 0;
    IF COL_LENGTH('dbo.ThanhLyTaiLieu', 'ChenhLech') IS NULL
      ALTER TABLE dbo.ThanhLyTaiLieu ADD ChenhLech INT NOT NULL DEFAULT 0;
  `);
}

// GET /api/kiem-ke
router.get('/', async (req, res) => {
  try {
    const pool = await getPool();
    await ensureDisposalTable(pool);

    const summaryResult = await pool.request().query(`
      SELECT
        ISNULL(NULLIF(LTRIM(RTRIM(s.TheLoai)), ''), N'Chưa phân loại') AS TheLoai,
        COUNT(*) AS SoDauSach,
        SUM(ISNULL(s.SoBanHienCo, 0)) AS TongBanHienCo,
        ISNULL(tl.DaThanhLy, 0) AS DaThanhLy
      FROM dbo.Sach s
      LEFT JOIN (
        SELECT TheLoai, SUM(SoLuongThanhLy) AS DaThanhLy
        FROM dbo.ThanhLyTaiLieu
        GROUP BY TheLoai
      ) tl ON ISNULL(NULLIF(LTRIM(RTRIM(s.TheLoai)), ''), N'Chưa phân loại') = tl.TheLoai
      GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(s.TheLoai)), ''), N'Chưa phân loại'), tl.DaThanhLy
      ORDER BY TongBanHienCo DESC, TheLoai ASC;
    `);

    const logsResult = await pool.request().query(`
      SELECT TOP 100
        Id,
        ISNULL(MaKy, N'') AS MaKy,
        TheLoai,
        ISNULL(SoHeThong, 0) AS SoHeThong,
        ISNULL(SoThucTe, SoLuongThanhLy) AS SoThucTe,
        ISNULL(ChenhLech, 0) AS ChenhLech,
        SoLuongThanhLy,
        LyDo,
        NgayTao
      FROM dbo.ThanhLyTaiLieu
      ORDER BY NgayTao DESC, Id DESC;
    `);

    res.json({
      categories: summaryResult.recordset,
      disposalLogs: logsResult.recordset,
    });
  } catch (err) {
    console.error('GET /api/kiem-ke error:', err);
    res.status(500).json({ message: 'Lỗi tải dữ liệu kiểm kê & thanh lý', error: err.message });
  }
});

// POST /api/kiem-ke/thanh-ly
router.post('/thanh-ly', async (req, res) => {
  try {
    const {
      theLoai,
      soLuongThanhLy,
      soThucTe,
      soHeThong,
      chenhLech,
      maKy = '',
      lyDo = '',
    } = req.body;

    const cleanCat = String(theLoai || '').trim();
    if (!cleanCat) {
      return res.status(400).json({ message: 'Thể loại không được để trống' });
    }

    const rawActual = soThucTe !== undefined && soThucTe !== '' ? Number(soThucTe) : Number(soLuongThanhLy);
    if (Number.isNaN(rawActual) || rawActual < 0) {
      return res.status(400).json({ message: 'Số lượng phải là số nguyên không âm' });
    }
    const cleanActual = Math.floor(rawActual);

    const pool = await getPool();
    await ensureDisposalTable(pool);

    const catStat = await pool.request()
      .input('theLoai', sql.NVarChar(150), cleanCat)
      .query(`
        SELECT ISNULL(SUM(ISNULL(SoBanHienCo, 0)), 0) AS TongBanHienCo
        FROM dbo.Sach
        WHERE ISNULL(NULLIF(LTRIM(RTRIM(TheLoai)), ''), N'Chưa phân loại') = @theLoai;
      `);

    const dbSystemCount = Number(catStat.recordset[0]?.TongBanHienCo ?? soHeThong ?? 0);
    const finalDiff =
      chenhLech !== undefined && chenhLech !== null
        ? Number(chenhLech)
        : cleanActual - dbSystemCount;
    const cleanReason = String(lyDo || '').trim();
    const cleanCycle = String(maKy || '').trim() || cleanReason || `Kiểm kê kỳ ${new Date().toISOString().slice(0, 7)}`;

    const request = pool.request();
    request.input('maKy', sql.NVarChar(200), cleanCycle);
    request.input('theLoai', sql.NVarChar(150), cleanCat);
    request.input('soHeThong', sql.Int, dbSystemCount);
    request.input('soThucTe', sql.Int, cleanActual);
    request.input('chenhLech', sql.Int, finalDiff);
    request.input('soLuongThanhLy', sql.Int, cleanActual);
    request.input('lyDo', sql.NVarChar(500), cleanReason);

    await request.query(`
      INSERT INTO dbo.ThanhLyTaiLieu (
        MaKy, TheLoai, SoHeThong, SoThucTe, ChenhLech, SoLuongThanhLy, LyDo, NgayTao
      )
      VALUES (
        @maKy, @theLoai, @soHeThong, @soThucTe, @chenhLech, @soLuongThanhLy, @lyDo, GETDATE()
      );
    `);

    res.status(201).json({
      message: 'Đã lưu kỳ kiểm kê & thanh lý theo thể loại',
      soHeThong: dbSystemCount,
      soThucTe: cleanActual,
      chenhLech: finalDiff,
    });
  } catch (err) {
    console.error('POST /api/kiem-ke/thanh-ly error:', err);
    res.status(500).json({ message: 'Lỗi ghi nhận thanh lý', error: err.message });
  }
});

// DELETE /api/kiem-ke/lich-su/:id
router.delete('/lich-su/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'ID không hợp lệ' });
    }
    const pool = await getPool();
    await ensureDisposalTable(pool);

    await pool.request()
      .input('id', sql.Int, id)
      .query(`DELETE FROM dbo.ThanhLyTaiLieu WHERE Id = @id;`);

    res.json({ message: 'Đã xóa bản ghi lịch sử kiểm kê', id });
  } catch (err) {
    console.error('DELETE /api/kiem-ke/lich-su/:id error:', err);
    res.status(500).json({ message: 'Lỗi xóa bản ghi lịch sử', error: err.message });
  }
});

// DELETE /api/kiem-ke/lich-su?ky=... hoặc ?all=true
router.delete('/lich-su', async (req, res) => {
  try {
    const { ky = '', all = '' } = req.query;
    const pool = await getPool();
    await ensureDisposalTable(pool);

    const deleteAll = String(all || '').toLowerCase() === 'true';
    const cleanKy = String(ky || '').trim();

    if (deleteAll) {
      await pool.request().query(`DELETE FROM dbo.ThanhLyTaiLieu;`);
      return res.json({ message: 'Đã xóa toàn bộ lịch sử kiểm kê & thanh lý' });
    }

    if (!cleanKy || cleanKy === 'all') {
      return res.status(400).json({ message: 'Vui lòng chọn kỳ cụ thể để xóa' });
    }

    await pool.request()
      .input('maKy', sql.NVarChar(200), cleanKy)
      .query(`
        DELETE FROM dbo.ThanhLyTaiLieu
        WHERE ISNULL(NULLIF(LTRIM(RTRIM(MaKy)), ''), ISNULL(LyDo, N'')) = @maKy;
      `);

    res.json({ message: `Đã xóa lịch sử kỳ "${cleanKy}"` });
  } catch (err) {
    console.error('DELETE /api/kiem-ke/lich-su error:', err);
    res.status(500).json({ message: 'Lỗi xóa lịch sử theo kỳ', error: err.message });
  }
});

module.exports = router;