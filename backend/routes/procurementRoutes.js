const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../config/db');

async function ensureProcurementTable(pool) {
  await pool.request().query(`
    IF OBJECT_ID('dbo.DotNhapBoSung', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.DotNhapBoSung (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        MaDotNhap VARCHAR(50) NOT NULL,
        TenDot NVARCHAR(200) NOT NULL,
        NgayLap DATETIME NOT NULL DEFAULT GETDATE(),
        GhiChu NVARCHAR(500) NULL,
        TrangThai NVARCHAR(50) NOT NULL DEFAULT N'Nháp',
        NgayHoanTat DATETIME NULL
      );
    END;
  `);
}

// GET /api/dot-nhap
router.get('/', async (req, res) => {
  try {
    const pool = await getPool();
    await ensureProcurementTable(pool);

    const suggestionsResult = await pool.request().query(`
      SELECT TOP 10
        s.MaSach,
        s.TenSach,
        s.TheLoai,
        ISNULL(s.SoBanHienCo, 0) AS SoBanHienCo,
        COUNT(mt.MaMuon) AS LuotMuon,
        CASE
          WHEN (COUNT(mt.MaMuon) - ISNULL(s.SoBanHienCo, 0) * 2) > 2
            THEN (COUNT(mt.MaMuon) - ISNULL(s.SoBanHienCo, 0) * 2)
          ELSE 5
        END AS SoLuongGoiY
      FROM dbo.Sach s
      LEFT JOIN dbo.MuonTra mt ON s.MaSach = mt.MaSach
      GROUP BY s.MaSach, s.TenSach, s.TheLoai, s.SoBanHienCo
      ORDER BY COUNT(mt.MaMuon) DESC, ISNULL(s.SoBanHienCo, 0) ASC;
    `);

    const batchesResult = await pool.request().query(`
      SELECT
        Id,
        MaDotNhap AS MaDot,
        TenDot,
        NgayLap,
        ISNULL(GhiChu, N'') AS GhiChu,
        TrangThai,
        NgayHoanTat
      FROM dbo.DotNhapBoSung
      ORDER BY Id DESC;
    `);

    res.json({
      suggestions: suggestionsResult.recordset,
      batches: batchesResult.recordset,
    });
  } catch (err) {
    console.error('GET /api/dot-nhap error:', err);
    res.status(500).json({ message: 'Lỗi tải dữ liệu đợt nhập bổ sung', error: err.message });
  }
});

// POST /api/dot-nhap
router.post('/', async (req, res) => {
  try {
    const { maDot, tenDot, maSach = '', soLuongNhap = 1, ghiChu = '', trangThai = 'Nháp' } = req.body;
    const validStatus = trangThai === 'Đã chốt' ? 'Đã chốt' : 'Nháp';
    const pool = await getPool();
    await ensureProcurementTable(pool);

    const maDotNhap = maDot && String(maDot).trim()
      ? String(maDot).trim()
      : `DN${Date.now().toString().slice(-8)}`;
    const ghiChuText = String(
      ghiChu || (maSach ? `Sách ${maSach} - SL: ${soLuongNhap}` : '')
    ).trim();

    const exists = await pool.request()
      .input('checkMa', sql.VarChar(50), maDotNhap)
      .query(`SELECT COUNT(*) AS cnt FROM dbo.DotNhapBoSung WHERE MaDotNhap = @checkMa;`);

    const request = pool.request();
    request.input('maDotNhap', sql.VarChar(50), maDotNhap);
    request.input('tenDot', sql.NVarChar(200), String(tenDot || 'Đợt nhập bổ sung').trim());
    request.input('ghiChu', sql.NVarChar(500), ghiChuText);
    request.input('trangThai', sql.NVarChar(50), validStatus);

    if (exists.recordset[0].cnt > 0) {
      await request.query(`
        UPDATE dbo.DotNhapBoSung
        SET
          TenDot = @tenDot,
          GhiChu = @ghiChu,
          TrangThai = @trangThai,
          NgayHoanTat = CASE WHEN @trangThai = N'Đã chốt' THEN GETDATE() ELSE NgayHoanTat END
        WHERE MaDotNhap = @maDotNhap;
      `);
    } else {
      await request.query(`
        INSERT INTO dbo.DotNhapBoSung (MaDotNhap, TenDot, NgayLap, GhiChu, TrangThai, NgayHoanTat)
        VALUES (@maDotNhap, @tenDot, GETDATE(), @ghiChu, @trangThai, CASE WHEN @trangThai = N'Đã chốt' THEN GETDATE() ELSE NULL END);
      `);
    }

    res.status(201).json({ message: `Đã lưu đợt nhập (${validStatus})`, maDot: maDotNhap });
  } catch (err) {
    console.error('POST /api/dot-nhap error:', err);
    res.status(500).json({ message: 'Lỗi lưu đợt nhập bổ sung', error: err.message });
  }
});

// PUT /api/dot-nhap/:maDot/chot
router.put('/:maDot/chot', async (req, res) => {
  try {
    const { maDot } = req.params;
    const pool = await getPool();
    await ensureProcurementTable(pool);

    const request = pool.request();
    request.input('maDot', sql.VarChar(50), maDot);

    await request.query(`
      UPDATE dbo.DotNhapBoSung
      SET TrangThai = N'Đã chốt', NgayHoanTat = GETDATE()
      WHERE MaDotNhap = @maDot;
    `);

    res.json({ message: 'Đã chốt đợt nhập bổ sung' });
  } catch (err) {
    console.error('PUT /api/dot-nhap/:maDot/chot error:', err);
    res.status(500).json({ message: 'Lỗi chốt đợt nhập', error: err.message });
  }
});

module.exports = router;