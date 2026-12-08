const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../config/db');

// GET /api/dot-nhap
router.get('/', async (req, res) => {
  try {
    const pool = await getPool();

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

    const detailsResult = await pool.request().query(`
      SELECT
        ct.Id,
        ct.DotNhapId,
        dn.MaDotNhap AS MaDot,
        ISNULL(dn.TenDot, dn.MaDotNhap) AS TenDot,
        ct.MaSach,
        ISNULL(s.TenSach, N'') AS TenSach,
        ISNULL(ct.SoLuongNhap, 1) AS SoLuongNhap,
        ISNULL(ct.GhiChu, N'') AS GhiChu,
        ISNULL(dn.TrangThai, N'Nháp') AS TrangThai,
        dn.NgayLap,
        dn.NgayHoanTat
      FROM dbo.ChiTietDotNhap ct
      INNER JOIN dbo.DotNhapBoSung dn ON ct.DotNhapId = dn.Id
      LEFT JOIN dbo.Sach s ON ct.MaSach = s.MaSach
      ORDER BY ct.Id DESC;
    `);

    res.json({
      suggestions: suggestionsResult.recordset,
      batches: detailsResult.recordset,
    });
  } catch (err) {
    console.error('GET /api/dot-nhap error:', err);
    res.status(500).json({ message: 'Lỗi tải dữ liệu đợt nhập bổ sung', error: err.message });
  }
});

// POST /api/dot-nhap/luu-ky — Lưu 1 lượt tất cả sách trong kỳ
router.post('/luu-ky', async (req, res) => {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);

  try {
    const { maDot, tenDot, trangThai = 'Nháp', items = [] } = req.body;
    const cleanMaDot = String(maDot || '').trim() || `DN${Date.now().toString().slice(-8)}`;
    const cleanTenDot = String(tenDot || 'Đợt nhập bổ sung').trim();
    const validStatus = trangThai === 'Đã chốt' ? 'Đã chốt' : 'Nháp';

    await tx.begin();

    const batchRes = await new sql.Request(tx)
      .input('maDotNhap', sql.VarChar(50), cleanMaDot)
      .query(`
        SELECT Id, TrangThai
        FROM dbo.DotNhapBoSung WITH (UPDLOCK, ROWLOCK)
        WHERE MaDotNhap = @maDotNhap;
      `);

    if (batchRes.recordset.length > 0 && batchRes.recordset[0].TrangThai === 'Đã chốt') {
      await tx.rollback();
      return res.status(409).json({ message: 'Kỳ nhập bổ sung này đã chốt, không thể cập nhật lại.' });
    }

    let dotNhapId;
    if (batchRes.recordset.length === 0) {
      const insertRes = await new sql.Request(tx)
        .input('maDotNhap', sql.VarChar(50), cleanMaDot)
        .input('tenDot', sql.NVarChar(200), cleanTenDot)
        .input('trangThai', sql.NVarChar(50), validStatus)
        .query(`
          INSERT INTO dbo.DotNhapBoSung (MaDotNhap, TenDot, NgayLap, TrangThai)
          OUTPUT INSERTED.Id
          VALUES (@maDotNhap, @tenDot, GETDATE(), @trangThai);
        `);
      dotNhapId = insertRes.recordset[0].Id;
    } else {
      dotNhapId = batchRes.recordset[0].Id;
      await new sql.Request(tx)
        .input('id', sql.Int, dotNhapId)
        .input('tenDot', sql.NVarChar(200), cleanTenDot)
        .query(`
          UPDATE dbo.DotNhapBoSung
          SET TenDot = @tenDot
          WHERE Id = @id;
        `);
    }

    await new sql.Request(tx)
      .input('dotNhapId', sql.Int, dotNhapId)
      .query(`DELETE FROM dbo.ChiTietDotNhap WHERE DotNhapId = @dotNhapId;`);

    for (const item of items) {
      const bookCode = String(item.maSach || '').trim();
      if (!bookCode) continue;
      const qty = Math.max(1, Math.floor(Number(item.soLuongNhap ?? 1)));

      await new sql.Request(tx)
        .input('dotNhapId', sql.Int, dotNhapId)
        .input('maSach', sql.VarChar(50), bookCode)
        .input('soLuongNhap', sql.Int, qty)
        .input('ghiChu', sql.NVarChar(500), String(item.ghiChu || '').trim())
        .query(`
          INSERT INTO dbo.ChiTietDotNhap (DotNhapId, MaSach, SoLuongNhap, GhiChu)
          VALUES (@dotNhapId, @maSach, @soLuongNhap, @ghiChu);
        `);
    }

    await tx.commit();
    res.status(200).json({ message: 'Đã lưu toàn bộ sách trong kỳ', maDot: cleanMaDot, dotNhapId });
  } catch (err) {
    try {
      await tx.rollback();
    } catch {}
    console.error('POST /api/dot-nhap/luu-ky error:', err);
    res.status(500).json({ message: 'Lỗi lưu kỳ nhập bổ sung', error: err.message });
  }
});

// PUT /api/dot-nhap/:maDot/chot — Chốt nguyên cả kỳ 1 lần duy nhất
router.put('/:maDot/chot', async (req, res) => {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);

  try {
    const cleanMaDot = String(req.params.maDot || '').trim();
    await tx.begin();

    const batchRes = await new sql.Request(tx)
      .input('maDotNhap', sql.VarChar(50), cleanMaDot)
      .query(`
        SELECT Id, TrangThai
        FROM dbo.DotNhapBoSung WITH (UPDLOCK, ROWLOCK)
        WHERE MaDotNhap = @maDotNhap;
      `);

    if (batchRes.recordset.length > 0 && batchRes.recordset[0].TrangThai === 'Đã chốt') {
      await tx.rollback();
      return res.status(409).json({ message: 'Kỳ này đã được chốt trước đó.' });
    }

    if (batchRes.recordset.length === 0) {
      await new sql.Request(tx)
        .input('maDotNhap', sql.VarChar(50), cleanMaDot)
        .input('tenDot', sql.NVarChar(200), String(req.body?.tenDot || cleanMaDot).trim())
        .query(`
          INSERT INTO dbo.DotNhapBoSung (MaDotNhap, TenDot, NgayLap, TrangThai, NgayHoanTat)
          VALUES (@maDotNhap, @tenDot, GETDATE(), N'Đã chốt', GETDATE());
        `);
    } else {
      await new sql.Request(tx)
        .input('id', sql.Int, batchRes.recordset[0].Id)
        .query(`
          UPDATE dbo.DotNhapBoSung
          SET TrangThai = N'Đã chốt', NgayHoanTat = GETDATE()
          WHERE Id = @id;
        `);
    }

    await tx.commit();
    res.json({ message: 'Đã chốt toàn bộ kỳ nhập bổ sung' });
  } catch (err) {
    try {
      await tx.rollback();
    } catch {}
    console.error('PUT /api/dot-nhap/:maDot/chot error:', err);
    res.status(500).json({ message: 'Lỗi chốt kỳ nhập', error: err.message });
  }
});

// DELETE /api/dot-nhap/:maDot
router.delete('/:maDot', async (req, res) => {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);

  try {
    const cleanMaDot = String(req.params.maDot || '').trim();
    await tx.begin();

    const batchRes = await new sql.Request(tx)
      .input('maDotNhap', sql.VarChar(50), cleanMaDot)
      .query(`SELECT Id FROM dbo.DotNhapBoSung WHERE MaDotNhap = @maDotNhap;`);

    for (const row of batchRes.recordset) {
      await new sql.Request(tx)
        .input('dotNhapId', sql.Int, row.Id)
        .query(`DELETE FROM dbo.ChiTietDotNhap WHERE DotNhapId = @dotNhapId;`);
    }

    await new sql.Request(tx)
      .input('maDotNhap', sql.VarChar(50), cleanMaDot)
      .query(`DELETE FROM dbo.DotNhapBoSung WHERE MaDotNhap = @maDotNhap;`);

    await tx.commit();
    res.json({ message: 'Đã xóa kỳ nhập bổ sung' });
  } catch (err) {
    try {
      await tx.rollback();
    } catch {}
    console.error('DELETE /api/dot-nhap/:maDot error:', err);
    res.status(500).json({ message: 'Lỗi xóa kỳ nhập', error: err.message });
  }
});

module.exports = router;