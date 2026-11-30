const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../config/db');
const { generateNextId, syncOverdueLoans } = require('../utils/helpers');
const {
  isValidEmail,
  sendReaderWelcomeEmail,
  sendDueReminderEmail,
} = require('../services/emailService');

// Lấy danh sách độc giả kèm thống kê số lượt mượn, số sách quá hạn & tìm kiếm
router.get('/', async (req, res) => {
  try {
    const { search = '', loai = '' } = req.query;
    const pool = await getPool();
    await syncOverdueLoans(pool);

    const result = await pool.request()
      .input('search', sql.NVarChar, `%${search}%`)
      .input('loai', sql.NVarChar, loai)
      .query(`
        SELECT 
          d.MaDocGia, 
          d.HoTen,
          d.MaSV_NV,
          d.Email,
          d.SoDienThoai,
          d.LoaiDocGia, 
          CONVERT(varchar(10), d.NgayDangKy, 23) AS NgayDangKy,
          COUNT(m.MaMuon) AS TongLuotMuon,
          SUM(CASE WHEN m.TrangThai IN (N'Đang mượn', N'Chưa trả', N'Quá hạn') THEN 1 ELSE 0 END) AS DangMuon,
          SUM(CASE WHEN m.TrangThai = N'Quá hạn' THEN 1 ELSE 0 END) AS QuaHan
        FROM dbo.DocGia d
        LEFT JOIN dbo.MuonTra m ON d.MaDocGia = m.MaDocGia
        WHERE (
            d.MaDocGia LIKE @search 
            OR d.LoaiDocGia LIKE @search
            OR ISNULL(d.HoTen, N'') LIKE @search
            OR ISNULL(d.MaSV_NV, '') LIKE @search
            OR ISNULL(d.Email, '') LIKE @search
            OR ISNULL(d.SoDienThoai, '') LIKE @search
          )
          AND (@loai = '' OR d.LoaiDocGia = @loai)
        GROUP BY d.MaDocGia, d.HoTen, d.MaSV_NV, d.Email, d.SoDienThoai, d.LoaiDocGia, d.NgayDangKy
        ORDER BY d.NgayDangKy DESC, CASE WHEN d.HoTen IS NOT NULL THEN 0 ELSE 1 END, d.MaDocGia DESC
      `);
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Thêm độc giả mới
router.post('/', async (req, res) => {
  try {
    const {
      MaDocGia,
      HoTen,
      MaSV_NV,
      Email,
      SoDienThoai,
      LoaiDocGia = 'Sinh viên',
      NgayDangKy,
    } = req.body;
    const pool = await getPool();
    const finalMaDocGia =
      MaDocGia?.trim().toUpperCase() || (await generateNextId(pool, 'DocGia', 'MaDocGia', 'DG'));
    const finalNgayDangKy = NgayDangKy || new Date().toISOString().split('T')[0];

    const checkExist = await pool.request()
      .input('MaDocGia', sql.VarChar(10), finalMaDocGia)
      .query(`SELECT MaDocGia FROM dbo.DocGia WHERE MaDocGia = @MaDocGia`);

    if (checkExist.recordset.length > 0) {
      return res.status(400).json({ error: `Mã độc giả ${finalMaDocGia} đã tồn tại!` });
    }

    const duplicateCheck = await pool.request()
      .input('MaSV_NV', sql.VarChar(20), MaSV_NV?.trim() || null)
      .input('SoDienThoai', sql.VarChar(15), SoDienThoai?.trim() || null)
      .query(`
        SELECT TOP 1 MaDocGia, MaSV_NV, SoDienThoai
        FROM dbo.DocGia
        WHERE (@MaSV_NV IS NOT NULL AND MaSV_NV = @MaSV_NV)
           OR (@SoDienThoai IS NOT NULL AND SoDienThoai = @SoDienThoai)
      `);

    if (duplicateCheck.recordset.length > 0) {
      const dup = duplicateCheck.recordset[0];
      if (MaSV_NV?.trim() && dup.MaSV_NV === MaSV_NV.trim()) {
        return res.status(400).json({
          error: `Mã SV/NV "${MaSV_NV.trim()}" đã được đăng ký cho thẻ độc giả ${dup.MaDocGia}!`,
        });
      }
      if (SoDienThoai?.trim() && dup.SoDienThoai === SoDienThoai.trim()) {
        return res.status(400).json({
          error: `Số điện thoại "${SoDienThoai.trim()}" đã thuộc về thẻ độc giả ${dup.MaDocGia}!`,
        });
      }
    }

    await pool.request()
      .input('MaDocGia', sql.VarChar(10), finalMaDocGia)
      .input('HoTen', sql.NVarChar(100), HoTen?.trim() || null)
      .input('MaSV_NV', sql.VarChar(20), MaSV_NV?.trim() || null)
      .input('Email', sql.VarChar(100), Email?.trim() || null)
      .input('SoDienThoai', sql.VarChar(15), SoDienThoai?.trim() || null)
      .input('LoaiDocGia', sql.NVarChar(80), LoaiDocGia)
      .input('NgayDangKy', sql.Date, finalNgayDangKy)
      .query(`
        INSERT INTO dbo.DocGia (MaDocGia, HoTen, MaSV_NV, Email, SoDienThoai, LoaiDocGia, NgayDangKy)
        VALUES (@MaDocGia, @HoTen, @MaSV_NV, @Email, @SoDienThoai, @LoaiDocGia, @NgayDangKy)
      `);

    if (Email?.trim()) {
      sendReaderWelcomeEmail({
        Email: Email.trim(),
        MaDocGia: finalMaDocGia,
        HoTen: HoTen?.trim() || null,
        MaSV_NV: MaSV_NV?.trim() || null,
        LoaiDocGia,
        NgayDangKy: finalNgayDangKy,
      });
    }

    res.json({
      message: Email?.trim()
        ? `Thêm độc giả ${finalMaDocGia} thành công! (Đã gửi thông tin thẻ tới ${Email.trim()})`
        : 'Thêm độc giả mới thành công!',
      MaDocGia: finalMaDocGia,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Cập nhật thông tin độc giả
router.put('/:maDocGia', async (req, res) => {
  try {
    const { maDocGia } = req.params;
    const { HoTen, MaSV_NV, Email, SoDienThoai, LoaiDocGia, NgayDangKy } = req.body;
    const pool = await getPool();

    const duplicateCheck = await pool.request()
      .input('MaDocGia', sql.VarChar(10), maDocGia)
      .input('MaSV_NV', sql.VarChar(20), MaSV_NV?.trim() || null)
      .input('SoDienThoai', sql.VarChar(15), SoDienThoai?.trim() || null)
      .query(`
        SELECT TOP 1 MaDocGia, MaSV_NV, SoDienThoai
        FROM dbo.DocGia
        WHERE MaDocGia <> @MaDocGia
          AND (
            (@MaSV_NV IS NOT NULL AND MaSV_NV = @MaSV_NV)
            OR (@SoDienThoai IS NOT NULL AND SoDienThoai = @SoDienThoai)
          )
      `);

    if (duplicateCheck.recordset.length > 0) {
      const dup = duplicateCheck.recordset[0];
      if (MaSV_NV?.trim() && dup.MaSV_NV === MaSV_NV.trim()) {
        return res.status(400).json({
          error: `Mã SV/NV "${MaSV_NV.trim()}" đã thuộc về độc giả ${dup.MaDocGia}!`,
        });
      }
      if (SoDienThoai?.trim() && dup.SoDienThoai === SoDienThoai.trim()) {
        return res.status(400).json({
          error: `Số điện thoại "${SoDienThoai.trim()}" đã thuộc về độc giả ${dup.MaDocGia}!`,
        });
      }
    }

    await pool.request()
      .input('MaDocGia', sql.VarChar(10), maDocGia)
      .input('HoTen', sql.NVarChar(100), HoTen?.trim() || null)
      .input('MaSV_NV', sql.VarChar(20), MaSV_NV?.trim() || null)
      .input('Email', sql.VarChar(100), Email?.trim() || null)
      .input('SoDienThoai', sql.VarChar(15), SoDienThoai?.trim() || null)
      .input('LoaiDocGia', sql.NVarChar(80), LoaiDocGia)
      .input('NgayDangKy', sql.Date, NgayDangKy)
      .query(`
        UPDATE dbo.DocGia
        SET HoTen = @HoTen,
            MaSV_NV = @MaSV_NV,
            Email = @Email,
            SoDienThoai = @SoDienThoai,
            LoaiDocGia = @LoaiDocGia,
            NgayDangKy = @NgayDangKy
        WHERE MaDocGia = @MaDocGia
      `);

    res.json({ message: 'Cập nhật thông tin độc giả thành công!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Lấy lịch sử mượn trả chi tiết của 1 độc giả
router.get('/:maDocGia/lich-su', async (req, res) => {
  try {
    const { maDocGia } = req.params;
    const pool = await getPool();
    await syncOverdueLoans(pool);

    const result = await pool.request()
      .input('MaDocGia', sql.VarChar(10), maDocGia)
      .query(`
        SELECT 
          m.MaMuon, m.MaSach, s.TenSach, s.TheLoai,
          CONVERT(varchar(10), m.NgayMuon, 23) AS NgayMuon,
          CONVERT(varchar(10), ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)), 23) AS NgayTra,
          CASE 
            WHEN m.TrangThai = N'Đã trả' THEN N'Đã trả'
            WHEN ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)) < CAST(GETDATE() AS DATE) THEN N'Quá hạn'
            ELSE m.TrangThai
          END AS TrangThai
        FROM dbo.MuonTra m
        JOIN dbo.Sach s ON m.MaSach = s.MaSach
        WHERE m.MaDocGia = @MaDocGia
        ORDER BY m.NgayMuon DESC
      `);
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Xóa độc giả (cho phép xóa nếu độc giả không còn giữ sách chưa trả)
router.delete('/:maDocGia', async (req, res) => {
  const { maDocGia } = req.params;
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const checkLoans = await new sql.Request(transaction)
      .input('MaDocGia', sql.VarChar(10), maDocGia)
      .query(`
        SELECT 
          COUNT(*) AS TongGiaoDich,
          SUM(CASE WHEN TrangThai <> N'Đã trả' THEN 1 ELSE 0 END) AS DangGiu
        FROM dbo.MuonTra
        WHERE MaDocGia = @MaDocGia
      `);

    const { TongGiaoDich, DangGiu } = checkLoans.recordset[0];

    if (Number(DangGiu) > 0) {
      await transaction.rollback();
      return res.status(400).json({
        error: `Không thể xóa độc giả ${maDocGia} vì đang giữ ${DangGiu} cuốn sách chưa trả!`,
      });
    }

    if (Number(TongGiaoDich) > 0) {
      await new sql.Request(transaction)
        .input('MaDocGia', sql.VarChar(10), maDocGia)
        .query(`DELETE FROM dbo.MuonTra WHERE MaDocGia = @MaDocGia`);
    }

    await new sql.Request(transaction)
      .input('MaDocGia', sql.VarChar(10), maDocGia)
      .query(`DELETE FROM dbo.DocGia WHERE MaDocGia = @MaDocGia`);

    await transaction.commit();

    res.json({
      message:
        Number(TongGiaoDich) > 0
          ? `Đã xóa thẻ độc giả ${maDocGia} cùng ${TongGiaoDich} lịch sử phiếu đã trả thành công!`
          : `Đã xóa thẻ độc giả ${maDocGia} thành công!`,
    });
  } catch (err) {
    await transaction.rollback();
    res.status(500).json({ error: err.message });
  }
});

// Gửi email nhắc hạn trả sách / cảnh báo quá hạn cho độc giả
router.post('/:maDocGia/nhac-han', async (req, res) => {
  try {
    const { maDocGia } = req.params;
    const pool = await getPool();
    await syncOverdueLoans(pool);

    const dgRes = await pool.request()
      .input('MaDocGia', sql.VarChar(10), maDocGia)
      .query(`
        SELECT MaDocGia, HoTen, MaSV_NV, Email, LoaiDocGia
        FROM dbo.DocGia
        WHERE MaDocGia = @MaDocGia
      `);

    if (dgRes.recordset.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy độc giả!' });
    }

    const reader = dgRes.recordset[0];
    if (!reader.Email || !reader.Email.trim()) {
      return res.status(400).json({
        error: `Độc giả ${maDocGia} chưa cập nhật địa chỉ Email nên không thể gửi thông báo!`,
      });
    }

    if (!isValidEmail(reader.Email)) {
      return res.status(400).json({
        error: `Địa chỉ email "${reader.Email}" không đúng định dạng hợp lệ!`,
      });
    }

    const loansRes = await pool.request()
      .input('MaDocGia', sql.VarChar(10), maDocGia)
      .query(`
        SELECT 
          m.MaMuon,
          m.MaSach,
          s.TenSach,
          CONVERT(varchar(10), m.NgayMuon, 23) AS NgayMuon,
          CONVERT(varchar(10), ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)), 23) AS HanTra,
          CASE 
            WHEN ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)) < CAST(GETDATE() AS DATE) THEN N'Quá hạn'
            ELSE N'Còn hạn'
          END AS TinhTrang
        FROM dbo.MuonTra m
        JOIN dbo.Sach s ON m.MaSach = s.MaSach
        WHERE m.MaDocGia = @MaDocGia
          AND m.TrangThai <> N'Đã trả'
        ORDER BY m.NgayMuon ASC
      `);

    const activeLoans = loansRes.recordset;
    if (activeLoans.length === 0) {
      return res.status(400).json({
        error: `Độc giả ${maDocGia} hiện không giữ cuốn sách nào cần nhắc hạn!`,
      });
    }

    const hasOverdue = await sendDueReminderEmail({ reader, activeLoans });

    res.json({
      message: `Đã gửi email ${hasOverdue ? 'cảnh báo quá hạn' : 'nhắc hạn trả sách'} tới ${reader.Email.trim()} (${maDocGia})!`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;