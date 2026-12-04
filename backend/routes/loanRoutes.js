const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../config/db');
const { generateNextId, syncOverdueLoans } = require('../utils/helpers');
const {
  sendBorrowReceiptEmail,
  sendReturnReceiptEmail,
  sendExtensionReceiptEmail,
} = require('../services/emailService');

// Lấy danh sách phiếu mượn trả
router.get('/', async (req, res) => {
  try {
    const { search = '' } = req.query;
    const pool = await getPool();
    await syncOverdueLoans(pool);

    const result = await pool.request()
      .input('search', sql.NVarChar, `%${search}%`)
      .query(`
        SELECT 
          m.MaMuon, m.MaSach, s.TenSach, s.TacGia, s.TheLoai,
          m.MaDocGia, d.HoTen, d.Email, d.LoaiDocGia,
          ISNULL(m.SoLanGiaHan, 0) AS SoLanGiaHan,
          CONVERT(varchar(10), m.NgayMuon, 23) AS NgayMuon,
          CONVERT(varchar(10), ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)), 23) AS NgayTra,
          CASE 
            WHEN m.TrangThai = N'Đã trả' THEN N'Đã trả'
            WHEN ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)) < CAST(GETDATE() AS DATE) THEN N'Quá hạn'
            ELSE m.TrangThai
          END AS TrangThai
        FROM dbo.MuonTra m
        JOIN dbo.Sach s ON m.MaSach = s.MaSach
        JOIN dbo.DocGia d ON m.MaDocGia = d.MaDocGia
        WHERE m.MaDocGia LIKE @search 
           OR m.MaMuon LIKE @search 
           OR s.TenSach LIKE @search
           OR ISNULL(d.HoTen, N'') LIKE @search
        ORDER BY m.NgayMuon DESC, m.MaMuon DESC
      `);
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Tạo phiếu mượn mới (Khóa mượn nếu có sách quá hạn 60 ngày chưa trả, tự gán hạn trả = NgayMuon + 60 ngày)
router.post('/', async (req, res) => {
  const { MaDocGia, LoaiDocGia = 'Sinh viên', MaSach, NgayMuon } = req.body;
  const pool = await getPool();
  await syncOverdueLoans(pool);

  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const finalMaDocGia = MaDocGia.trim().toUpperCase();

    const overdueRes = await new sql.Request(transaction)
      .input('MaDocGia', sql.VarChar(10), finalMaDocGia)
      .query(`
        SELECT TOP 1 
          m.MaMuon, 
          s.TenSach, 
          CONVERT(varchar(10), ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)), 23) AS HanTra
        FROM dbo.MuonTra m
        JOIN dbo.Sach s ON m.MaSach = s.MaSach
        WHERE m.MaDocGia = @MaDocGia
          AND m.TrangThai <> N'Đã trả'
          AND ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)) < CAST(GETDATE() AS DATE)
        ORDER BY m.NgayMuon ASC
      `);

    if (overdueRes.recordset.length > 0) {
      const ov = overdueRes.recordset[0];
      throw new Error(
        `Độc giả ${finalMaDocGia} đã bị KHÓA quyền mượn do có sách quá hạn chưa trả (Phiếu ${ov.MaMuon} - "${ov.TenSach}", hạn trả: ${ov.HanTra}). Vui lòng trả sách quá hạn trước!`
      );
    }

    const sachRes = await new sql.Request(transaction)
      .input('MaSach', sql.VarChar(10), MaSach)
      .query(`SELECT SoBanHienCo, TenSach, TacGia, TheLoai FROM dbo.Sach WHERE MaSach = @MaSach`);

    if (sachRes.recordset.length === 0) throw new Error('Không tìm thấy mã sách!');
    if (sachRes.recordset[0].SoBanHienCo <= 0) throw new Error('Sách này đã hết trong kho!');

    const bookInfo = sachRes.recordset[0];

    const dgRes = await new sql.Request(transaction)
      .input('MaDocGia', sql.VarChar(10), finalMaDocGia)
      .query(`SELECT MaDocGia, HoTen, MaSV_NV, Email, LoaiDocGia FROM dbo.DocGia WHERE MaDocGia = @MaDocGia`);

    let readerInfo = dgRes.recordset[0] || null;

    if (!readerInfo) {
      await new sql.Request(transaction)
        .input('MaDocGia', sql.VarChar(10), finalMaDocGia)
        .input('LoaiDocGia', sql.NVarChar(80), LoaiDocGia)
        .query(`
          INSERT INTO dbo.DocGia (MaDocGia, LoaiDocGia, NgayDangKy)
          VALUES (@MaDocGia, @LoaiDocGia, CAST(GETDATE() AS DATE))
        `);
      readerInfo = {
        MaDocGia: finalMaDocGia,
        HoTen: null,
        MaSV_NV: null,
        Email: null,
        LoaiDocGia,
      };
    }

    const maMuon = await generateNextId(pool, 'MuonTra', 'MaMuon', 'M');
    const finalNgayMuon = NgayMuon || new Date().toISOString().split('T')[0];

    const insertRes = await new sql.Request(transaction)
      .input('MaMuon', sql.VarChar(10), maMuon)
      .input('MaSach', sql.VarChar(10), MaSach)
      .input('MaDocGia', sql.VarChar(10), finalMaDocGia)
      .input('NgayMuon', sql.Date, finalNgayMuon)
      .query(`
        INSERT INTO dbo.MuonTra (MaMuon, MaSach, MaDocGia, NgayMuon, NgayTra, TrangThai, SoLanGiaHan)
        OUTPUT CONVERT(varchar(10), inserted.NgayTra, 23) AS HanTraStr
        VALUES (@MaMuon, @MaSach, @MaDocGia, @NgayMuon, DATEADD(DAY, 60, @NgayMuon), N'Chưa trả', 0)
      `);

    const finalHanTra = insertRes.recordset[0]?.HanTraStr || finalNgayMuon;

    await new sql.Request(transaction)
      .input('MaSach', sql.VarChar(10), MaSach)
      .query(`UPDATE dbo.Sach SET SoBanHienCo = SoBanHienCo - 1 WHERE MaSach = @MaSach`);

    await transaction.commit();

    if (readerInfo.Email?.trim() && typeof sendBorrowReceiptEmail === 'function') {
      await sendBorrowReceiptEmail({
        Email: readerInfo.Email.trim(),
        MaMuon: maMuon,
        MaDocGia: finalMaDocGia,
        HoTen: readerInfo.HoTen,
        MaSV_NV: readerInfo.MaSV_NV,
        LoaiDocGia: readerInfo.LoaiDocGia || LoaiDocGia,
        MaSach,
        TenSach: bookInfo.TenSach,
        TacGia: bookInfo.TacGia,
        TheLoai: bookInfo.TheLoai,
        NgayMuon: finalNgayMuon,
        HanTra: finalHanTra,
      });
    }

    res.json({
      message: readerInfo.Email?.trim()
        ? `Tạo phiếu mượn ${maMuon} thành công! Hạn trả: ${finalHanTra} (Đã gửi biên nhận tới ${readerInfo.Email.trim()})`
        : `Tạo phiếu mượn ${maMuon} thành công! Hạn trả dự kiến (60 ngày): ${finalHanTra}`,
      phieuMuon: {
        MaMuon: maMuon,
        MaSach,
        TenSach: bookInfo.TenSach,
        MaDocGia: finalMaDocGia,
        LoaiDocGia: readerInfo.LoaiDocGia || LoaiDocGia,
        NgayMuon: finalNgayMuon,
        NgayTra: finalHanTra,
        TrangThai: 'Chưa trả',
        SoLanGiaHan: 0,
      },
    });
  } catch (err) {
    await transaction.rollback();
    res.status(400).json({ error: err.message });
  }
});

// Xác nhận trả sách
router.put('/:maMuon/tra-sach', async (req, res) => {
  const { maMuon } = req.params;
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const phieuRes = await new sql.Request(transaction)
      .input('MaMuon', sql.VarChar(10), maMuon)
      .query(`
        SELECT 
          m.MaMuon, m.MaSach, m.MaDocGia, m.TrangThai,
          CONVERT(varchar(10), m.NgayMuon, 23) AS NgayMuonStr,
          m.NgayMuon,
          s.TenSach, s.TacGia, s.TheLoai,
          d.HoTen, d.MaSV_NV, d.Email, d.LoaiDocGia
        FROM dbo.MuonTra m
        JOIN dbo.Sach s ON m.MaSach = s.MaSach
        JOIN dbo.DocGia d ON m.MaDocGia = d.MaDocGia
        WHERE m.MaMuon = @MaMuon
      `);

    if (phieuRes.recordset.length === 0) throw new Error('Không tìm thấy phiếu mượn!');
    const phieu = phieuRes.recordset[0];
    if (phieu.TrangThai === 'Đã trả') throw new Error('Phiếu này đã được trả trước đó!');

    const updateRes = await new sql.Request(transaction)
      .input('MaMuon', sql.VarChar(10), maMuon)
      .query(`
        UPDATE dbo.MuonTra
        SET TrangThai = N'Đã trả',
            NgayTra = CASE WHEN CAST(GETDATE() AS DATE) < NgayMuon THEN NgayMuon ELSE CAST(GETDATE() AS DATE) END
        OUTPUT CONVERT(varchar(10), inserted.NgayTra, 23) AS NgayTraStr
        WHERE MaMuon = @MaMuon
      `);

    const finalNgayTra = updateRes.recordset[0]?.NgayTraStr || new Date().toISOString().split('T')[0];

    await new sql.Request(transaction)
      .input('MaSach', sql.VarChar(10), phieu.MaSach)
      .query(`UPDATE dbo.Sach SET SoBanHienCo = SoBanHienCo + 1 WHERE MaSach = @MaSach`);

    await transaction.commit();

    if (phieu.Email?.trim() && typeof sendReturnReceiptEmail === 'function') {
      await sendReturnReceiptEmail({
        Email: phieu.Email.trim(),
        MaMuon: phieu.MaMuon,
        MaDocGia: phieu.MaDocGia,
        HoTen: phieu.HoTen,
        MaSV_NV: phieu.MaSV_NV,
        LoaiDocGia: phieu.LoaiDocGia,
        MaSach: phieu.MaSach,
        TenSach: phieu.TenSach,
        TacGia: phieu.TacGia,
        TheLoai: phieu.TheLoai,
        NgayMuon: phieu.NgayMuonStr,
        NgayTra: finalNgayTra,
      });
    }

    res.json({
      message: phieu.Email?.trim()
        ? `Đã trả sách phiếu ${maMuon} thành công! (Đã gửi biên nhận trả sách tới ${phieu.Email.trim()})`
        : 'Đã trả sách và cập nhật lại số lượng trong kho!',
    });
  } catch (err) {
    await transaction.rollback();
    res.status(400).json({ error: err.message });
  }
});

// Gia hạn phiếu mượn: CHỈ CHO PHÉP 1 LẦN / 1 LƯỢT MƯỢN (tối đa 30 ngày, gửi email qua sendExtensionReceiptEmail)
router.put('/:maMuon/gia-han', async (req, res) => {
  const { maMuon } = req.params;
  const soNgayGiaHan = Number(req.body?.soNgayGiaHan);

  if (!Number.isInteger(soNgayGiaHan) || soNgayGiaHan < 1 || soNgayGiaHan > 30) {
    return res.status(400).json({ error: 'Số ngày gia hạn phải là số nguyên từ 1 đến tối đa 30 ngày!' });
  }

  const pool = await getPool();
  await syncOverdueLoans(pool);

  try {
    const phieuRes = await pool.request()
      .input('MaMuon', sql.VarChar(10), maMuon)
      .query(`
        SELECT 
          m.MaMuon, m.MaSach, m.MaDocGia, m.TrangThai,
          ISNULL(m.SoLanGiaHan, 0) AS SoLanGiaHan,
          CONVERT(varchar(10), m.NgayMuon, 23) AS NgayMuonStr,
          CONVERT(varchar(10), ISNULL(m.NgayTra, DATEADD(DAY, 60, m.NgayMuon)), 23) AS HanTraCuStr,
          s.TenSach, s.TacGia, s.TheLoai,
          d.HoTen, d.MaSV_NV, d.Email, d.LoaiDocGia
        FROM dbo.MuonTra m
        JOIN dbo.Sach s ON m.MaSach = s.MaSach
        LEFT JOIN dbo.DocGia d ON m.MaDocGia = d.MaDocGia
        WHERE m.MaMuon = @MaMuon
      `);

    if (phieuRes.recordset.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu mượn!' });
    }

    const phieu = phieuRes.recordset[0];
    if (phieu.TrangThai === 'Đã trả') {
      return res.status(400).json({ error: 'Phiếu mượn đã trả không thể gia hạn!' });
    }
    if (Number(phieu.SoLanGiaHan || 0) >= 1) {
      return res.status(400).json({
        error: `Phiếu mượn ${phieu.MaMuon} đã được gia hạn 1 lần trước đó. Mỗi lượt mượn chỉ được gia hạn tối đa 1 lần!`,
      });
    }

    const updateRes = await pool.request()
      .input('MaMuon', sql.VarChar(10), maMuon)
      .input('SoNgayGiaHan', sql.Int, soNgayGiaHan)
      .query(`
        UPDATE dbo.MuonTra
        SET NgayTra = DATEADD(DAY, @SoNgayGiaHan, ISNULL(NgayTra, DATEADD(DAY, 60, NgayMuon))),
            SoLanGiaHan = ISNULL(SoLanGiaHan, 0) + 1,
            TrangThai = CASE
              WHEN DATEADD(DAY, @SoNgayGiaHan, ISNULL(NgayTra, DATEADD(DAY, 60, NgayMuon))) >= CAST(GETDATE() AS DATE)
              THEN N'Đang mượn'
              ELSE TrangThai
            END
        OUTPUT 
          CONVERT(varchar(10), inserted.NgayTra, 23) AS HanTraMoiStr,
          inserted.TrangThai AS TrangThaiMoi,
          inserted.SoLanGiaHan AS SoLanGiaHanMoi
        WHERE MaMuon = @MaMuon
      `);

    const ngayBatDau = phieu.HanTraCuStr;
    const ngayKetThuc = updateRes.recordset[0]?.HanTraMoiStr;
    const trangThaiMoi = updateRes.recordset[0]?.TrangThaiMoi || phieu.TrangThai;
    const soLanGiaHanMoi = Number(updateRes.recordset[0]?.SoLanGiaHanMoi ?? 1);

    let emailStatusText = 'Độc giả chưa cập nhật email nên chưa gửi mail tự động.';
    if (phieu.Email?.trim()) {
      try {
        await sendExtensionReceiptEmail({
          Email: phieu.Email.trim(),
          MaMuon: phieu.MaMuon,
          MaDocGia: phieu.MaDocGia,
          HoTen: phieu.HoTen,
          MaSV_NV: phieu.MaSV_NV,
          LoaiDocGia: phieu.LoaiDocGia,
          MaSach: phieu.MaSach,
          TenSach: phieu.TenSach,
          TacGia: phieu.TacGia,
          TheLoai: phieu.TheLoai,
          soNgayGiaHan,
          ngayBatDau,
          ngayKetThuc,
        });
        emailStatusText = `Đã gửi thông báo gia hạn tới email ${phieu.Email.trim()}.`;
      } catch (mailErr) {
        console.error('❌ Lỗi gửi email gia hạn:', mailErr);
        emailStatusText = `Đã gia hạn thành công nhưng gửi email chưa thành công: ${mailErr.message}`;
      }
    }

    const extensionSummary = {
      MaMuon: phieu.MaMuon,
      MaSach: phieu.MaSach,
      TenSach: phieu.TenSach,
      TacGia: phieu.TacGia,
      TheLoai: phieu.TheLoai,
      MaDocGia: phieu.MaDocGia,
      HoTen: phieu.HoTen,
      LoaiDocGia: phieu.LoaiDocGia,
      Email: phieu.Email || null,
      soNgayGiaHan,
      ngayBatDau,
      ngayKetThuc,
      SoLanGiaHan: soLanGiaHanMoi,
      TrangThai: trangThaiMoi,
      emailStatusText,
    };

    res.json({
      message: `Gia hạn phiếu ${phieu.MaMuon} thành công (${soLanGiaHanMoi}/1 lần): thêm ${soNgayGiaHan} ngày, từ ngày ${ngayBatDau} đến ngày ${ngayKetThuc}. ${emailStatusText}`,
      extensionSummary,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;