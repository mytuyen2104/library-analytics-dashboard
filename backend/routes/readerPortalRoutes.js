const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const router = express.Router();
const { sql, getPool } = require('../config/db');
const { generateNextId, syncOverdueLoans } = require('../utils/helpers');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(email) {
  return Boolean(email && EMAIL_REGEX.test(String(email).trim()));
}

function createMailTransporter() {
  const mailUser = String(process.env.MAIL_USER || process.env.SMTP_USER || '').trim();
  const mailPass = String(process.env.MAIL_PASS || process.env.SMTP_PASS || '').trim();
  if (!mailUser || !mailPass) return null;

  const host = String(process.env.SMTP_HOST || process.env.MAIL_HOST || '').trim();
  if (host) {
    const port = Number(process.env.SMTP_PORT || process.env.MAIL_PORT || 587);
    return nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user: mailUser, pass: mailPass },
    });
  }

  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user: mailUser, pass: mailPass },
  });
}

const mailTransporter = createMailTransporter();

function generateTempPassword6() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(6);
  let result = '';
  for (let i = 0; i < 6; i += 1) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}

async function ensureMessagingTables(pool) {
  await pool.request().query(`
    IF OBJECT_ID('dbo.ThongBaoThuVien', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.ThongBaoThuVien (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        LoaiSuKien NVARCHAR(50) NOT NULL,
        MaDocGia VARCHAR(20) NOT NULL,
        TenDocGia NVARCHAR(200) NULL,
        EmailDocGia NVARCHAR(200) NULL,
        LoaiDocGia NVARCHAR(100) NULL,
        MaSach VARCHAR(20) NULL,
        TenSach NVARCHAR(300) NULL,
        MaThamChieu VARCHAR(50) NULL,
        NoiDung NVARCHAR(600) NOT NULL,
        DaDocAdmin BIT NOT NULL DEFAULT 0,
        NgayTao DATETIME NOT NULL DEFAULT GETDATE()
      );
    END;

    IF OBJECT_ID('dbo.TinNhanThuVien', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.TinNhanThuVien (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        MaDocGia VARCHAR(20) NOT NULL,
        MaSach VARCHAR(20) NULL,
        TenSach NVARCHAR(300) NULL,
        NguoiGui NVARCHAR(20) NOT NULL,
        NoiDung NVARCHAR(1000) NOT NULL,
        NgayGui DATETIME NOT NULL DEFAULT GETDATE()
      );
    END;
  `);
}

async function appendSystemChatLog(poolOrTx, { maDocGia, maSach = null, tenSach = '', noiDung }) {
  const cleanReaderId = String(maDocGia || '').trim().toUpperCase();
  const cleanText = String(noiDung || '').trim();
  if (!cleanReaderId || !cleanText) return;

  const request = new sql.Request(poolOrTx);
  await request
    .input('maDocGia', sql.VarChar(20), cleanReaderId)
    .input('maSach', sql.VarChar(20), String(maSach || '').trim().toUpperCase() || null)
    .input('tenSach', sql.NVarChar(300), String(tenSach || '').trim())
    .input('nguoiGui', sql.NVarChar(20), 'SYSTEM')
    .input('noiDung', sql.NVarChar(1000), cleanText)
    .query(`
      INSERT INTO dbo.TinNhanThuVien (MaDocGia, MaSach, TenSach, NguoiGui, NoiDung, NgayGui)
      VALUES (@maDocGia, @maSach, @tenSach, @nguoiGui, @noiDung, GETDATE())
    `);
}

// Đăng nhập độc giả bằng Mã SV / Mã GV / Mã độc giả / Email + mật khẩu (hoặc mã DG...)
router.post('/login', async (req, res) => {
  try {
    const rawIdentifier = String(
      req.body?.maSvGv ??
        req.body?.maSV_NV ??
        req.body?.MaSV_NV ??
        req.body?.username ??
        req.body?.email ??
        ''
    ).trim();
    const maSvGv = rawIdentifier.toLowerCase();
    const maDocGia = String(
      req.body?.maDocGia ?? req.body?.MaDocGia ?? ''
    )
      .trim()
      .toUpperCase();
    const matKhauNhap = String(
      req.body?.password ?? req.body?.matKhau ?? req.body?.MatKhau ?? ''
    ).trim();

    if (!maSvGv && !maDocGia) {
      return res.status(400).json({
        message: 'Vui lòng nhập đầy đủ Mã SV / Mã GV và Mã độc giả.',
      });
    }

    const pool = await getPool();
    let result;

    if (maDocGia && maSvGv && maDocGia !== maSvGv.toUpperCase()) {
      result = await pool.request()
        .input('maSvGv', sql.VarChar(50), maSvGv)
        .input('maDocGia', sql.VarChar(20), maDocGia)
        .query(`
          SELECT TOP 10
            MaDocGia,
            HoTen,
            MaSV_NV,
            Email,
            SoDienThoai,
            LoaiDocGia,
            MatKhau,
            CONVERT(varchar(10), NgayDangKy, 23) AS NgayDangKy
          FROM dbo.DocGia
          WHERE LOWER(LTRIM(RTRIM(ISNULL(MaSV_NV, '')))) = @maSvGv
            AND UPPER(LTRIM(RTRIM(MaDocGia))) = @maDocGia
        `);
    } else {
      const idUpper = (maDocGia || maSvGv).toUpperCase();
      const idLower = (maSvGv || maDocGia).toLowerCase();
      result = await pool.request()
        .input('idUpper', sql.VarChar(50), idUpper)
        .input('idLower', sql.NVarChar(200), idLower)
        .query(`
          SELECT TOP 10
            MaDocGia,
            HoTen,
            MaSV_NV,
            Email,
            SoDienThoai,
            LoaiDocGia,
            MatKhau,
            CONVERT(varchar(10), NgayDangKy, 23) AS NgayDangKy
          FROM dbo.DocGia
          WHERE UPPER(LTRIM(RTRIM(MaDocGia))) = @idUpper
             OR LOWER(LTRIM(RTRIM(ISNULL(MaSV_NV, '')))) = @idLower
             OR LOWER(LTRIM(RTRIM(ISNULL(Email, '')))) = @idLower
        `);
    }

    if (!result.recordset.length) {
      return res.status(401).json({
        message: 'Mã SV / Mã GV hoặc Mã độc giả không đúng, hoặc chưa được đăng ký trên hệ thống.',
      });
    }

    let matchedRow = null;
    for (const row of result.recordset) {
      if (row.MatKhau) {
        if (matKhauNhap && (await bcrypt.compare(matKhauNhap, String(row.MatKhau)))) {
          matchedRow = row;
          break;
        }
      } else if (
        !matKhauNhap ||
        matKhauNhap.toUpperCase() === String(row.MaDocGia || '').trim().toUpperCase()
      ) {
        matchedRow = row;
        break;
      }
    }

    if (!matchedRow) {
      const hasAnyPassword = result.recordset.some((r) => Boolean(r.MatKhau));
      return res.status(401).json({
        message:
          hasAnyPassword && !matKhauNhap
            ? 'Tài khoản này đã thiết lập mật khẩu riêng. Vui lòng nhập mật khẩu.'
            : 'Mật khẩu không chính xác.',
      });
    }

    const { MatKhau, ...safeReader } = matchedRow;
    res.json({ reader: safeReader });
  } catch (err) {
    console.error('POST /api/reader-portal/login error:', err);
    res.status(500).json({ message: `Lỗi đăng nhập độc giả: ${err.message}` });
  }
});

// Quên mật khẩu: sinh mật khẩu tạm 6 ký tự chữ/số, lưu hash vào MatKhau và gửi qua email
router.post('/forgot-password', async (req, res) => {
  try {
    const identifier = String(
      req.body?.maDocGia ?? req.body?.MaDocGia ?? req.body?.email ?? req.body?.maSvGv ?? ''
    ).trim();

    if (!identifier) {
      return res.status(400).json({
        message: 'Vui lòng nhập Mã độc giả, Mã SV/GV hoặc Email đã đăng ký.',
      });
    }

    const pool = await getPool();
    const foundRes = await pool.request()
      .input('idUpper', sql.VarChar(50), identifier.toUpperCase())
      .input('idLower', sql.NVarChar(200), identifier.toLowerCase())
      .query(`
        SELECT TOP 1 MaDocGia, HoTen, MaSV_NV, Email
        FROM dbo.DocGia
        WHERE UPPER(LTRIM(RTRIM(MaDocGia))) = @idUpper
           OR LOWER(LTRIM(RTRIM(ISNULL(Email, '')))) = @idLower
           OR LOWER(LTRIM(RTRIM(ISNULL(MaSV_NV, '')))) = @idLower
      `);

    const reader = foundRes.recordset?.[0];
    if (!reader) {
      return res.status(404).json({
        message: 'Không tìm thấy tài khoản độc giả phù hợp.',
      });
    }

    const targetEmail = String(reader.Email || '').trim();
    if (!isValidEmail(targetEmail)) {
      return res.status(400).json({
        message: 'Tài khoản độc giả chưa có địa chỉ email hợp lệ để nhận mật khẩu khôi phục.',
      });
    }

    const transporter = mailTransporter || createMailTransporter();
    if (!transporter) {
      return res.status(500).json({
        message: 'Hệ thống chưa cấu hình MAIL_USER / MAIL_PASS trong file .env để gửi email.',
      });
    }

    const tempPassword = generateTempPassword6();
    const hashedTempPassword = await bcrypt.hash(tempPassword, 8);

    await pool.request()
      .input('maDocGia', sql.VarChar(20), reader.MaDocGia)
      .input('matKhau', sql.NVarChar(255), hashedTempPassword)
      .query(`
        UPDATE dbo.DocGia
        SET MatKhau = @matKhau
        WHERE MaDocGia = @maDocGia
      `);

    const senderEmail = String(process.env.MAIL_USER || process.env.SMTP_USER || '').trim();
    const fromAddress =
      process.env.MAIL_FROM || `"Trung Tâm Thông Tin - Thư Viện UTH" <${senderEmail}>`;

    await transporter.sendMail({
      from: fromAddress,
      to: targetEmail,
      subject: `[Thư viện UTH] Khôi phục mật khẩu cổng độc giả - Mã thẻ: ${reader.MaDocGia}`,
      text: [
        `Xin chào ${reader.HoTen || reader.MaDocGia} (${reader.MaDocGia}),`,
        '',
        `Mật khẩu tạm thời của bạn là: ${tempPassword}`,
        'Vui lòng đăng nhập vào trang độc giả bằng mật khẩu này và vào mục "1. Thông tin của bạn" -> "Đổi mật khẩu" để đặt lại mật khẩu riêng của bạn.',
      ].join('\n'),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: #085750; color: #ffffff; padding: 20px 24px;">
            <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
            <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Khôi phục mật khẩu đăng nhập cổng độc giả</p>
          </div>
          <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
            <p>Xin chào <strong>${reader.HoTen || 'Quý độc giả'}</strong> (Mã thẻ: <strong>${reader.MaDocGia}</strong>),</p>
            <p>Hệ thống vừa cấp mật khẩu tạm thời gồm 6 ký tự cho tài khoản của bạn:</p>
            <div style="margin: 16px 0; padding: 14px; background: #EAF7F6; border: 1px solid #99f6e4; border-radius: 8px; text-align: center;">
              <div style="font-size: 12px; color: #0f766e; margin-bottom: 4px;">MẬT KHẨU TẠM THỜI</div>
              <div style="font-size: 24px; font-weight: 700; letter-spacing: 4px; color: #085750;">${tempPassword}</div>
            </div>
            <p style="margin: 0; font-size: 13.5px; color: #334155;">
              Vui lòng đăng nhập vào trang độc giả bằng mật khẩu này, sau đó vào tab <strong>1. Thông tin của bạn</strong> &rarr; <strong>Đổi mật khẩu</strong> để đặt lại mật khẩu mới.
            </p>
          </div>
          <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
            Email này được gửi tự động từ Hệ thống Quản lý Thư viện UTH - Nhóm 4.
          </div>
        </div>
      `,
    });

    console.log(`✅ Đã gửi mật khẩu khôi phục tới ${targetEmail}`);
    res.json({
      ok: true,
      message: 'Đã gửi mật khẩu tạm 6 ký tự về email của bạn. Vui lòng kiểm tra hộp thư để đăng nhập và đổi mật khẩu.',
    });
  } catch (err) {
    console.error('POST /api/reader-portal/forgot-password error:', err);
    res.status(500).json({ message: `Lỗi gửi mật khẩu khôi phục: ${err.message}` });
  }
});

// Đổi mật khẩu độc giả (không ảnh hưởng tài khoản chưa từng đổi mật khẩu)
router.put('/change-password', async (req, res) => {
  try {
    const maDocGia = String(req.body?.maDocGia ?? req.body?.MaDocGia ?? '')
      .trim()
      .toUpperCase();
    const currentSecret = String(
      req.body?.currentPassword ?? req.body?.matKhauCu ?? ''
    ).trim();
    const newPassword = String(
      req.body?.newPassword ?? req.body?.matKhauMoi ?? ''
    ).trim();

    if (!maDocGia || !currentSecret || !newPassword) {
      return res.status(400).json({
        message: 'Vui lòng nhập đầy đủ mã độc giả, mật khẩu/mã hiện tại và mật khẩu mới.',
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        message: 'Mật khẩu mới phải có ít nhất 6 ký tự.',
      });
    }

    const pool = await getPool();
    const foundRes = await pool.request()
      .input('maDocGia', sql.VarChar(20), maDocGia)
      .query(`
        SELECT TOP 1 MaDocGia, MaSV_NV, MatKhau
        FROM dbo.DocGia
        WHERE UPPER(LTRIM(RTRIM(MaDocGia))) = @maDocGia
      `);

    const reader = foundRes.recordset?.[0];
    if (!reader) {
      return res.status(404).json({ message: 'Không tìm thấy độc giả.' });
    }

    let isValidCurrent = false;
    if (reader.MatKhau) {
      isValidCurrent = await bcrypt.compare(currentSecret, String(reader.MatKhau));
    } else {
      const cleanCurrent = currentSecret.toLowerCase();
      isValidCurrent =
        cleanCurrent === String(reader.MaSV_NV || '').trim().toLowerCase() ||
        cleanCurrent === String(reader.MaDocGia || '').trim().toLowerCase();
    }

    if (!isValidCurrent) {
      return res.status(401).json({
        message: 'Mật khẩu hoặc mã hiện tại không chính xác.',
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await pool.request()
      .input('maDocGia', sql.VarChar(20), maDocGia)
      .input('matKhau', sql.NVarChar(255), hashedPassword)
      .query(`
        UPDATE dbo.DocGia
        SET MatKhau = @matKhau
        WHERE UPPER(LTRIM(RTRIM(MaDocGia))) = @maDocGia
      `);

    res.json({
      ok: true,
      message: 'Đổi mật khẩu thành công!',
    });
  } catch (err) {
    console.error('PUT /api/reader-portal/change-password error:', err);
    res.status(500).json({ message: `Lỗi đổi mật khẩu: ${err.message}` });
  }
});

// Lấy tổng quan hồ sơ, sách đã/đang mượn và phiếu mượn online của độc giả
router.get('/overview/:maDocGia', async (req, res) => {
  try {
    const maDocGia = String(req.params.maDocGia || '').trim().toUpperCase();
    if (!maDocGia) {
      return res.status(400).json({ message: 'Thiếu mã độc giả.' });
    }

    const pool = await getPool();
    await syncOverdueLoans(pool);

    const readerRes = await pool.request()
      .input('maDocGia', sql.VarChar(20), maDocGia)
      .query(`
        SELECT TOP 1
          MaDocGia,
          HoTen,
          MaSV_NV,
          Email,
          SoDienThoai,
          LoaiDocGia,
          CONVERT(varchar(10), NgayDangKy, 23) AS NgayDangKy
        FROM dbo.DocGia
        WHERE MaDocGia = @maDocGia
      `);

    if (!readerRes.recordset.length) {
      return res.status(404).json({ message: 'Không tìm thấy độc giả.' });
    }

    const loansRes = await pool.request()
      .input('maDocGia', sql.VarChar(20), maDocGia)
      .query(`
        SELECT
          m.MaMuon,
          m.MaSach,
          s.TenSach,
          s.TacGia,
          s.TheLoai,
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
        WHERE m.MaDocGia = @maDocGia
        ORDER BY m.NgayMuon DESC, m.MaMuon DESC
      `);

    let reservations = [];
    const tableCheck = await pool.request().query(`
      SELECT OBJECT_ID('dbo.DatTruocSach', 'U') AS TableId
    `);
    if (tableCheck.recordset[0]?.TableId) {
      const resvQuery = await pool.request()
        .input('maDocGia', sql.VarChar(20), maDocGia)
        .query(`
          SELECT
            dt.MaDatTruoc,
            dt.MaSach,
            ISNULL(s.TenSach, dt.MaSach) AS TenSach,
            ISNULL(s.SoBanHienCo, 0) AS SoBanHienCo,
            dt.NgayDat,
            dt.TrangThai,
            ISNULL(dt.GhiChu, N'') AS GhiChu
          FROM dbo.DatTruocSach dt
          LEFT JOIN dbo.Sach s ON dt.MaSach = s.MaSach
          WHERE dt.MaDocGia = @maDocGia
          ORDER BY dt.NgayDat DESC, dt.MaDatTruoc DESC
        `);
      reservations = resvQuery.recordset;
    }

    const overdueLoans = loansRes.recordset.filter((l) => l.TrangThai === 'Quá hạn');

    res.json({
      reader: readerRes.recordset[0],
      hasOverdue: overdueLoans.length > 0,
      overdueCount: overdueLoans.length,
      loans: loansRes.recordset,
      reservations,
    });
  } catch (err) {
    console.error('GET /api/reader-portal/overview/:maDocGia error:', err);
    res.status(500).json({ message: `Lỗi tải dữ liệu độc giả: ${err.message}` });
  }
});

// Độc giả xác nhận đã nhận sách -> đồng bộ trạng thái 'Đã hoàn tất' bên Đặt trước + tạo phiếu mượn + trừ kho + ghi thông báo + ghi vào khung chat
router.put('/confirm-pickup/:maDatTruoc', async (req, res) => {
  const maDatTruoc = String(req.params.maDatTruoc || '').trim().toUpperCase();
  const pool = await getPool();
  await ensureMessagingTables(pool);
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const resvRes = await new sql.Request(transaction)
      .input('maDatTruoc', sql.VarChar(50), maDatTruoc)
      .query(`
        SELECT TOP 1
          dt.MaDatTruoc,
          dt.MaSach,
          dt.MaDocGia,
          dt.TrangThai,
          ISNULL(dt.GhiChu, N'') AS GhiChu,
          ISNULL(s.TenSach, dt.MaSach) AS TenSach,
          ISNULL(s.SoBanHienCo, 0) AS SoBanHienCo,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), dt.MaDocGia) AS HoTen,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.Email)), ''), N'') AS Email,
          ISNULL(dg.LoaiDocGia, N'') AS LoaiDocGia
        FROM dbo.DatTruocSach dt
        LEFT JOIN dbo.Sach s ON dt.MaSach = s.MaSach
        LEFT JOIN dbo.DocGia dg ON dt.MaDocGia = dg.MaDocGia
        WHERE dt.MaDatTruoc = @maDatTruoc
      `);

    if (!resvRes.recordset.length) {
      throw new Error('Không tìm thấy phiếu mượn online.');
    }

    const row = resvRes.recordset[0];
    if (row.TrangThai !== 'Sẵn sàng nhận') {
      throw new Error('Chỉ có thể xác nhận nhận sách khi phiếu ở trạng thái "Sẵn sàng nhận".');
    }
    if (Number(row.SoBanHienCo) <= 0) {
      throw new Error('Sách hiện đã hết bản có sẵn trong kho, vui lòng liên hệ thủ thư.');
    }

    const maMuon = await generateNextId(pool, 'MuonTra', 'MaMuon', 'M');

    await new sql.Request(transaction)
      .input('maMuon', sql.VarChar(10), maMuon)
      .input('maSach', sql.VarChar(10), row.MaSach)
      .input('maDocGia', sql.VarChar(10), row.MaDocGia)
      .query(`
        INSERT INTO dbo.MuonTra (MaMuon, MaSach, MaDocGia, NgayMuon, NgayTra, TrangThai, SoLanGiaHan)
        VALUES (@maMuon, @maSach, @maDocGia, CAST(GETDATE() AS DATE), DATEADD(DAY, 60, CAST(GETDATE() AS DATE)), N'Chưa trả', 0)
      `);

    await new sql.Request(transaction)
      .input('maSach', sql.VarChar(10), row.MaSach)
      .query(`
        UPDATE dbo.Sach
        SET SoBanHienCo = SoBanHienCo - 1
        WHERE MaSach = @maSach
      `);

    const updatedNote = row.GhiChu
      ? `${row.GhiChu} | Độc giả đã nhận sách (Phiếu mượn: ${maMuon})`
      : `Độc giả đã nhận sách (Phiếu mượn: ${maMuon})`;

    await new sql.Request(transaction)
      .input('maDatTruoc', sql.VarChar(50), maDatTruoc)
      .input('ghiChu', sql.NVarChar(500), updatedNote)
      .query(`
        UPDATE dbo.DatTruocSach
        SET TrangThai = N'Đã hoàn tất', GhiChu = @ghiChu
        WHERE MaDatTruoc = @maDatTruoc
      `);

    await new sql.Request(transaction)
      .input('maDatTruoc', sql.VarChar(50), maDatTruoc)
      .input('maSach', sql.VarChar(50), row.MaSach)
      .input('tenSach', sql.NVarChar(300), row.TenSach)
      .input('maDocGia', sql.VarChar(50), row.MaDocGia)
      .input('hoTen', sql.NVarChar(200), row.HoTen)
      .input('email', sql.NVarChar(200), row.Email)
      .input('ghiChu', sql.NVarChar(500), updatedNote)
      .query(`
        IF OBJECT_ID('dbo.LichSuDatTruoc', 'U') IS NOT NULL
        BEGIN
          INSERT INTO dbo.LichSuDatTruoc (
            MaDatTruoc, MaSach, TenSach, MaDocGia, HoTen, Email,
            TrangThai, GhiChu, ThaoTac, TrangThaiGuiEmail, NgayThucHien
          )
          VALUES (
            @maDatTruoc, @maSach, @tenSach, @maDocGia, @hoTen, @email,
            N'Đã hoàn tất', @ghiChu, N'Độc giả xác nhận đã nhận sách', N'Không gửi', GETDATE()
          );
        END
      `);

    const pickupText = `Độc giả ${row.HoTen} (${row.MaDocGia}) đã xác nhận nhận sách ${row.TenSach} (${row.MaSach}) — Phiếu đặt ${maDatTruoc} hoàn tất, tạo phiếu mượn ${maMuon}.`;

    await new sql.Request(transaction)
      .input('maDocGia', sql.VarChar(20), row.MaDocGia)
      .input('tenDocGia', sql.NVarChar(200), row.HoTen)
      .input('emailDocGia', sql.NVarChar(200), row.Email)
      .input('loaiDocGia', sql.NVarChar(100), row.LoaiDocGia)
      .input('maSach', sql.VarChar(20), row.MaSach)
      .input('tenSach', sql.NVarChar(300), row.TenSach)
      .input('maThamChieu', sql.VarChar(50), maMuon)
      .input('noiDung', sql.NVarChar(600), pickupText)
      .query(`
        INSERT INTO dbo.ThongBaoThuVien (
          LoaiSuKien, MaDocGia, TenDocGia, EmailDocGia, LoaiDocGia,
          MaSach, TenSach, MaThamChieu, NoiDung, DaDocAdmin, NgayTao
        )
        VALUES (
          N'XAC_NHAN_NHAN', @maDocGia, @tenDocGia, @emailDocGia, @loaiDocGia,
          @maSach, @tenSach, @maThamChieu, @noiDung, 0, GETDATE()
        )
      `);

    await appendSystemChatLog(transaction, {
      maDocGia: row.MaDocGia,
      maSach: row.MaSach,
      tenSach: row.TenSach,
      noiDung: `[Đã nhận sách] ${pickupText}`,
    });

    await transaction.commit();

    res.json({
      message: `Xác nhận đã nhận sách thành công! Phiếu đặt ${maDatTruoc} đã hoàn tất và tạo phiếu mượn ${maMuon}.`,
      maMuon,
    });
  } catch (err) {
    await transaction.rollback();
    res.status(400).json({ message: err.message });
  }
});

// Ghi thông báo khi độc giả gia hạn hoặc đặt mượn online + chèn trực tiếp vào luồng tin nhắn
router.post('/notify', async (req, res) => {
  try {
    const {
      loaiSuKien = 'MUON_ONLINE',
      maDocGia = '',
      maSach = '',
      maThamChieu = '',
      noiDung = '',
    } = req.body;

    const cleanReaderId = String(maDocGia).trim().toUpperCase();
    const cleanBookId = String(maSach).trim().toUpperCase();
    const cleanEvent = String(loaiSuKien).trim().toUpperCase();
    const cleanContent = String(noiDung).trim();

    if (!cleanReaderId || !cleanContent) {
      return res.status(400).json({ message: 'Thiếu mã độc giả hoặc nội dung thông báo.' });
    }

    const pool = await getPool();
    await ensureMessagingTables(pool);

    const readerRes = await pool.request()
      .input('maDocGia', sql.VarChar(20), cleanReaderId)
      .query(`
        SELECT TOP 1 MaDocGia, HoTen, Email, LoaiDocGia
        FROM dbo.DocGia WHERE MaDocGia = @maDocGia
      `);

    const bookRes = cleanBookId
      ? await pool.request()
          .input('maSach', sql.VarChar(20), cleanBookId)
          .query(`SELECT TOP 1 MaSach, TenSach FROM dbo.Sach WHERE MaSach = @maSach`)
      : { recordset: [] };

    const r = readerRes.recordset[0] || {};
    const b = bookRes.recordset[0] || {};

    await pool.request()
      .input('loaiSuKien', sql.NVarChar(50), cleanEvent)
      .input('maDocGia', sql.VarChar(20), cleanReaderId)
      .input('tenDocGia', sql.NVarChar(200), r.HoTen || cleanReaderId)
      .input('emailDocGia', sql.NVarChar(200), r.Email || '')
      .input('loaiDocGia', sql.NVarChar(100), r.LoaiDocGia || '')
      .input('maSach', sql.VarChar(20), cleanBookId || null)
      .input('tenSach', sql.NVarChar(300), b.TenSach || '')
      .input('maThamChieu', sql.VarChar(50), String(maThamChieu || '').trim())
      .input('noiDung', sql.NVarChar(600), cleanContent)
      .query(`
        INSERT INTO dbo.ThongBaoThuVien (
          LoaiSuKien, MaDocGia, TenDocGia, EmailDocGia, LoaiDocGia,
          MaSach, TenSach, MaThamChieu, NoiDung, DaDocAdmin, NgayTao
        )
        VALUES (
          @loaiSuKien, @maDocGia, @tenDocGia, @emailDocGia, @loaiDocGia,
          @maSach, @tenSach, @maThamChieu, @noiDung, 0, GETDATE()
        )
      `);

    // Tránh ghi trùng 2 lần sự kiện XAC_NHAN_NHAN vì confirm-pickup đã ghi trực tiếp trong transaction
    if (cleanEvent !== 'XAC_NHAN_NHAN') {
      const eventLabel =
        cleanEvent === 'GIA_HAN' ? 'Gia hạn sách' : 'Mượn sách online';
      const bookDetail = b.TenSach
        ? ` — Sách: ${b.TenSach} (${cleanBookId})`
        : cleanBookId
          ? ` — Mã sách: ${cleanBookId}`
          : '';

      await appendSystemChatLog(pool, {
        maDocGia: cleanReaderId,
        maSach: cleanBookId || null,
        tenSach: b.TenSach || '',
        noiDung: `[${eventLabel}] ${cleanContent}${bookDetail}`,
      });
    }

    res.status(201).json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Lấy danh sách thông báo cho chuông bên trang Quản lý (đồng bộ cả các phiếu đặt trước có sẵn)
router.get('/notifications', async (req, res) => {
  try {
    const pool = await getPool();
    await ensureMessagingTables(pool);

    await pool.request().query(`
      IF OBJECT_ID('dbo.DatTruocSach', 'U') IS NOT NULL
      BEGIN
        INSERT INTO dbo.ThongBaoThuVien (
          LoaiSuKien, MaDocGia, TenDocGia, EmailDocGia, LoaiDocGia,
          MaSach, TenSach, MaThamChieu, NoiDung, DaDocAdmin, NgayTao
        )
        SELECT
          N'MUON_ONLINE',
          dt.MaDocGia,
          ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), dt.MaDocGia),
          ISNULL(NULLIF(LTRIM(RTRIM(dg.Email)), ''), N''),
          ISNULL(dg.LoaiDocGia, N''),
          dt.MaSach,
          ISNULL(s.TenSach, dt.MaSach),
          dt.MaDatTruoc,
          CONCAT(
            N'Độc giả ',
            ISNULL(NULLIF(LTRIM(RTRIM(dg.HoTen)), ''), dt.MaDocGia),
            N' (', dt.MaDocGia, N') đặt mượn online sách ', dt.MaSach,
            N' (', dt.TrangThai, N')'
          ),
          0,
          ISNULL(dt.NgayDat, GETDATE())
        FROM dbo.DatTruocSach dt
        LEFT JOIN dbo.Sach s ON dt.MaSach = s.MaSach
        LEFT JOIN dbo.DocGia dg ON dt.MaDocGia = dg.MaDocGia
        WHERE NOT EXISTS (
          SELECT 1 FROM dbo.ThongBaoThuVien tb
          WHERE tb.MaThamChieu = dt.MaDatTruoc AND tb.LoaiSuKien = N'MUON_ONLINE'
        );
      END
    `);

    const listRes = await pool.request().query(`
      SELECT TOP 40
        Id, LoaiSuKien, MaDocGia, TenDocGia, EmailDocGia, LoaiDocGia,
        MaSach, TenSach, MaThamChieu, NoiDung, DaDocAdmin, NgayTao
      FROM dbo.ThongBaoThuVien
      ORDER BY NgayTao DESC, Id DESC
    `);

    const unreadCount = listRes.recordset.filter((x) => !x.DaDocAdmin).length;
    res.json({ items: listRes.recordset, unreadCount });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Đánh dấu đã đọc tất cả thông báo khi mở chuông
router.put('/notifications/read-all', async (req, res) => {
  try {
    const pool = await getPool();
    await ensureMessagingTables(pool);
    await pool.request().query(`UPDATE dbo.ThongBaoThuVien SET DaDocAdmin = 1 WHERE DaDocAdmin = 0`);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Lấy lịch sử tin nhắn giữa Quản lý và 1 độc giả
router.get('/messages/:maDocGia', async (req, res) => {
  try {
    const maDocGia = String(req.params.maDocGia || '').trim().toUpperCase();
    const pool = await getPool();
    await ensureMessagingTables(pool);

    const msgRes = await pool.request()
      .input('maDocGia', sql.VarChar(20), maDocGia)
      .query(`
        SELECT Id, MaDocGia, MaSach, TenSach, NguoiGui, NoiDung, NgayGui
        FROM dbo.TinNhanThuVien
        WHERE MaDocGia = @maDocGia
        ORDER BY NgayGui ASC, Id ASC
      `);

    res.json({ messages: msgRes.recordset });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Gửi tin nhắn (NguoiGui = 'ADMIN' hoặc 'READER') + tạo thông báo chuông khi độc giả nhắn
router.post('/messages', async (req, res) => {
  try {
    const {
      maDocGia = '',
      maSach = '',
      tenSach = '',
      nguoiGui = 'ADMIN',
      noiDung = '',
    } = req.body;

    const cleanReaderId = String(maDocGia).trim().toUpperCase();
    const cleanRole = String(nguoiGui).trim().toUpperCase() === 'READER' ? 'READER' : 'ADMIN';
    const cleanText = String(noiDung || '').trim();

    if (!cleanReaderId || !cleanText) {
      return res.status(400).json({ message: 'Vui lòng nhập nội dung tin nhắn.' });
    }

    const pool = await getPool();
    await ensureMessagingTables(pool);

    await pool.request()
      .input('maDocGia', sql.VarChar(20), cleanReaderId)
      .input('maSach', sql.VarChar(20), String(maSach || '').trim().toUpperCase() || null)
      .input('tenSach', sql.NVarChar(300), String(tenSach || '').trim())
      .input('nguoiGui', sql.NVarChar(20), cleanRole)
      .input('noiDung', sql.NVarChar(1000), cleanText)
      .query(`
        INSERT INTO dbo.TinNhanThuVien (MaDocGia, MaSach, TenSach, NguoiGui, NoiDung, NgayGui)
        VALUES (@maDocGia, @maSach, @tenSach, @nguoiGui, @noiDung, GETDATE())
      `);

    if (cleanRole === 'READER') {
      const readerRes = await pool.request()
        .input('maDocGia', sql.VarChar(20), cleanReaderId)
        .query(`
          SELECT TOP 1 MaDocGia, HoTen, Email, LoaiDocGia
          FROM dbo.DocGia WHERE MaDocGia = @maDocGia
        `);
      const r = readerRes.recordset[0] || {};
      const tenDocGia = r.HoTen || cleanReaderId;

      await pool.request()
        .input('loaiSuKien', sql.NVarChar(50), 'TIN_NHAN')
        .input('maDocGia', sql.VarChar(20), cleanReaderId)
        .input('tenDocGia', sql.NVarChar(200), tenDocGia)
        .input('emailDocGia', sql.NVarChar(200), r.Email || '')
        .input('loaiDocGia', sql.NVarChar(100), r.LoaiDocGia || '')
        .input('maSach', sql.VarChar(20), String(maSach || '').trim().toUpperCase() || null)
        .input('tenSach', sql.NVarChar(300), String(tenSach || '').trim())
        .input('noiDung', sql.NVarChar(600), `Tin nhắn từ ${tenDocGia} (${cleanReaderId}): ${cleanText}`)
        .query(`
          INSERT INTO dbo.ThongBaoThuVien (
            LoaiSuKien, MaDocGia, TenDocGia, EmailDocGia, LoaiDocGia,
            MaSach, TenSach, MaThamChieu, NoiDung, DaDocAdmin, NgayTao
          )
          VALUES (
            @loaiSuKien, @maDocGia, @tenDocGia, @emailDocGia, @loaiDocGia,
            @maSach, @tenSach, N'CHAT', @noiDung, 0, GETDATE()
          )
        `);
    }

    res.status(201).json({ ok: true, message: 'Đã gửi tin nhắn.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;