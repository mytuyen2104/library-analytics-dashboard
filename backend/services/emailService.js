const nodemailer = require('nodemailer');

const mailTransporter =
  process.env.MAIL_USER && process.env.MAIL_PASS
    ? nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.MAIL_USER,
          pass: process.env.MAIL_PASS,
        },
      })
    : null;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(email) {
  return Boolean(email && EMAIL_REGEX.test(email.trim()));
}

// 1. Email thông báo cấp thẻ độc giả mới
async function sendReaderWelcomeEmail({ Email, MaDocGia, HoTen, MaSV_NV, LoaiDocGia, NgayDangKy }) {
  if (!mailTransporter || !Email) return;
  if (!isValidEmail(Email)) {
    console.log(`⚠️ Bỏ qua gửi mail vì địa chỉ không đúng định dạng: ${Email}`);
    return;
  }

  const mailOptions = {
    from: `"Trung Tâm Thông Tin - Thư Viện UTH" <${process.env.MAIL_USER}>`,
    to: Email.trim(),
    subject: `[Thư viện UTH] Cấp thẻ độc giả thành công - Mã thẻ: ${MaDocGia}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #085750; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Trường Đại học Giao thông vận tải TP. Hồ Chí Minh</p>
        </div>

        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Xin chào <strong>${HoTen || 'Quý độc giả'}</strong>,</p>
          <p>Thẻ độc giả thư viện của bạn đã được đăng ký thành công trên hệ thống. Dưới đây là thông tin thẻ của bạn:</p>

          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f8fafc; border-radius: 8px;">
            <tr>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 42%;">Mã thẻ độc giả:</td>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #085750; font-size: 16px;">${MaDocGia}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Họ và tên:</td>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${HoTen || 'Chưa cập nhật'}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Mã SV / Mã NV:</td>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0;">${MaSV_NV || 'Chưa cập nhật'}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Đối tượng độc giả:</td>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0;">${LoaiDocGia}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; color: #64748b;">Ngày đăng ký thẻ:</td>
              <td style="padding: 10px 14px;">${NgayDangKy}</td>
            </tr>
          </table>

          <div style="background: #EAF7F6; border-left: 4px solid #16877F; padding: 12px 14px; border-radius: 6px; font-size: 13px; color: #085750;">
            <strong>Quy định mượn trả tài liệu:</strong><br/>
- Thời hạn mượn tiêu chuẩn là <strong>60 ngày</strong> kể từ ngày mượn.<br/>
- Độc giả có tài liệu quá hạn chưa trả sẽ tạm khóa quyền mượn sách mới cho đến khi hoàn trả.
          </div>
        </div>

        <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
          Email này được gửi tự động từ Hệ thống Quản lý Thư viện UTH - Nhóm 4.
        </div>
      </div>
    `,
  };

  try {
    await mailTransporter.sendMail(mailOptions);
    console.log(`✅ Đã gửi email thông tin thẻ ${MaDocGia} tới ${Email}`);
  } catch (err) {
    console.error(`⚠️ Không thể gửi email tới ${Email}:`, err.message);
  }
}

// 2. Email xác nhận phiếu mượn sách (kèm ngày hẹn trả sau 60 ngày)
async function sendBorrowReceiptEmail({
  Email,
  MaMuon,
  MaDocGia,
  HoTen,
  MaSV_NV,
  LoaiDocGia,
  MaSach,
  TenSach,
  TacGia,
  TheLoai,
  NgayMuon,
  HanTra,
}) {
  if (!mailTransporter || !Email) return;
  if (!isValidEmail(Email)) {
    console.log(`⚠️ Bỏ qua gửi mail phiếu mượn vì email không hợp lệ: ${Email}`);
    return;
  }

  const mailOptions = {
    from: `"Trung Tâm Thông Tin - Thư Viện UTH" <${process.env.MAIL_USER}>`,
    to: Email.trim(),
    subject: `[Thư viện UTH] Xác nhận mượn sách thành công - Phiếu ${MaMuon}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #085750; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Biên nhận điện tử xác nhận giao dịch mượn tài liệu</p>
        </div>

        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Xin chào <strong>${HoTen || 'Quý độc giả'}</strong>,</p>
          <p>Hệ thống thư viện ghi nhận bạn vừa thực hiện mượn tài liệu thành công với thông tin chi tiết sau:</p>

          <h4 style="margin: 18px 0 8px; color: #085750; font-size: 14px; text-transform: uppercase;">1. Thông tin độc giả</h4>
          <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border-radius: 8px;">
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 42%;">Mã thẻ độc giả:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #085750;">${MaDocGia}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Họ và tên:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${HoTen || 'Chưa cập nhật'}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Mã SV / Mã NV:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${MaSV_NV || 'Chưa cập nhật'}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; color: #64748b;">Đối tượng độc giả:</td>
              <td style="padding: 9px 14px;">${LoaiDocGia}</td>
            </tr>
          </table>

          <h4 style="margin: 18px 0 8px; color: #085750; font-size: 14px; text-transform: uppercase;">2. Thông tin tài liệu mượn</h4>
          <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border-radius: 8px;">
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 42%;">Mã phiếu mượn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #085750; font-size: 15px;">${MaMuon}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Mã sách:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${MaSach}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Tên sách:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #0f172a;">${TenSach}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Tác giả / Thể loại:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${TacGia || 'Đang cập nhật'} — ${TheLoai || ''}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Ngày mượn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${NgayMuon}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Hạn trả dự kiến (60 ngày):</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #b91c1c;">${HanTra}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; color: #64748b;">Trạng thái:</td>
              <td style="padding: 9px 14px; color: #b45309; font-weight: 600;">Chưa trả</td>
            </tr>
          </table>

          <div style="margin-top: 16px; background: #EAF7F6; border-left: 4px solid #16877F; padding: 12px 14px; border-radius: 6px; font-size: 13px; color: #085750;">
            <strong>Lưu ý từ Thư viện UTH:</strong><br/>
- Vui lòng hoàn trả sách trước hoặc đúng ngày <strong>${HanTra}</strong> (thời hạn 60 ngày).<br/>
- Nếu quá hạn chưa trả, tài khoản độc giả sẽ bị <strong>tạm khóa quyền mượn sách mới</strong>.
          </div>
        </div>

        <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
          Email này được gửi tự động từ Hệ thống Quản lý Thư viện UTH - Nhóm 4.
        </div>
      </div>
    `,
  };

  try {
    await mailTransporter.sendMail(mailOptions);
    console.log(`✅ Đã gửi email biên nhận mượn sách (${MaMuon}) tới ${Email}`);
  } catch (err) {
    console.error(`⚠️ Không thể gửi email biên nhận tới ${Email}:`, err.message);
  }
}

// 3. Email xác nhận hoàn trả sách
async function sendReturnReceiptEmail({
  Email,
  MaMuon,
  MaDocGia,
  HoTen,
  MaSV_NV,
  LoaiDocGia,
  MaSach,
  TenSach,
  TacGia,
  TheLoai,
  NgayMuon,
  NgayTra,
}) {
  if (!mailTransporter || !Email) return;
  if (!isValidEmail(Email)) {
    console.log(`⚠️ Bỏ qua gửi mail trả sách vì email không hợp lệ: ${Email}`);
    return;
  }

  const mailOptions = {
    from: `"Trung Tâm Thông Tin - Thư Viện UTH" <${process.env.MAIL_USER}>`,
    to: Email.trim(),
    subject: `[Thư viện UTH] Xác nhận hoàn trả sách thành công - Phiếu ${MaMuon}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #085750; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Biên nhận điện tử xác nhận hoàn trả tài liệu</p>
        </div>

        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Xin chào <strong>${HoTen || 'Quý độc giả'}</strong>,</p>
          <p>Thư viện xác nhận bạn đã <strong>hoàn trả tài liệu thành công</strong>. Chi tiết giao dịch như sau:</p>

          <h4 style="margin: 18px 0 8px; color: #085750; font-size: 14px; text-transform: uppercase;">1. Thông tin độc giả</h4>
          <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border-radius: 8px;">
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 42%;">Mã thẻ độc giả:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #085750;">${MaDocGia}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Họ và tên:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${HoTen || 'Chưa cập nhật'}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Mã SV / Mã NV:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${MaSV_NV || 'Chưa cập nhật'}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; color: #64748b;">Đối tượng độc giả:</td>
              <td style="padding: 9px 14px;">${LoaiDocGia}</td>
            </tr>
          </table>

          <h4 style="margin: 18px 0 8px; color: #085750; font-size: 14px; text-transform: uppercase;">2. Thông tin tài liệu đã trả</h4>
          <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border-radius: 8px;">
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 42%;">Mã phiếu mượn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #085750; font-size: 15px;">${MaMuon}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Mã sách:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${MaSach}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Tên sách:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #0f172a;">${TenSach}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Tác giả / Thể loại:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${TacGia || 'Đang cập nhật'} — ${TheLoai || ''}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Ngày mượn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${NgayMuon}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Ngày trả thực tế:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${NgayTra}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; color: #64748b;">Trạng thái:</td>
              <td style="padding: 9px 14px; color: #047857; font-weight: 700;">Đã trả</td>
            </tr>
          </table>

          <div style="margin-top: 16px; background: #EAF7F6; border-left: 4px solid #16877F; padding: 12px 14px; border-radius: 6px; font-size: 13px; color: #085750;">
            Cảm ơn bạn đã sử dụng dịch vụ của <strong>Trung tâm Thông tin - Thư viện UTH</strong>. Quyền mượn tài liệu của bạn luôn sẵn sàng cho những lần tiếp theo!
          </div>
        </div>

        <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
          Email này được gửi tự động từ Hệ thống Quản lý Thư viện UTH - Nhóm 4.
        </div>
      </div>
    `,
  };

  try {
    await mailTransporter.sendMail(mailOptions);
    console.log(`✅ Đã gửi email biên nhận trả sách (${MaMuon}) tới ${Email}`);
  } catch (err) {
    console.error(`⚠️ Không thể gửi email trả sách tới ${Email}:`, err.message);
  }
}

// 4. Email nhắc hạn trả sách / cảnh báo quá hạn
async function sendDueReminderEmail({ reader, activeLoans }) {
  if (!mailTransporter) {
    throw new Error('Hệ thống chưa cấu hình MAIL_USER / MAIL_PASS trong file .env!');
  }

  const { MaDocGia, HoTen, Email } = reader;
  const hasOverdue = activeLoans.some((item) => item.TinhTrang === 'Quá hạn');
  const headerBg = hasOverdue ? '#991b1b' : '#085750';
  const subjectPrefix = hasOverdue
    ? `[KHẨN - Thư viện UTH] Thông báo SÁCH QUÁ HẠN trả - Mã thẻ: ${MaDocGia}`
    : `[Thư viện UTH] Nhắc nhở thời hạn hoàn trả tài liệu - Mã thẻ: ${MaDocGia}`;

  const rowsHtml = activeLoans
    .map(
      (item) => `
      <tr>
        <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${item.MaMuon}</td>
        <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${item.TenSach} (${item.MaSach})</td>
        <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${item.NgayMuon}</td>
        <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${item.HanTra}</td>
        <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: ${
          item.TinhTrang === 'Quá hạn' ? '#dc2626' : '#047857'
        };">${item.TinhTrang}</td>
      </tr>
    `
    )
    .join('');

  await mailTransporter.sendMail({
    from: `"Trung Tâm Thông Tin - Thư Viện UTH" <${process.env.MAIL_USER}>`,
    to: Email.trim(),
    subject: subjectPrefix,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: ${headerBg}; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.92;">
            ${hasOverdue ? 'Thông báo quá hạn hoàn trả tài liệu & tạm khóa quyền mượn' : 'Thông báo nhắc nhở thời hạn hoàn trả tài liệu'}
          </p>
        </div>

        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Xin chào <strong>${HoTen || 'Quý độc giả'}</strong> (Mã thẻ: <strong>${MaDocGia}</strong>),</p>
          <p>
            ${
              hasOverdue
                ? 'Hệ thống thư viện ghi nhận bạn hiện có <strong>tài liệu đã quá thời hạn trả (60 ngày)</strong> và tài khoản độc giả đang tạm khóa quyền mượn mới:'
                : 'Thư viện xin gửi thông tin chi tiết các tài liệu bạn đang mượn để bạn chủ động sắp xếp thời gian hoàn trả đúng hạn:'
            }
          </p>

          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; background: #f8fafc;">
            <thead>
              <tr style="background: #e2e8f0; text-align: left; color: #334155;">
                <th style="padding: 9px 10px;">Mã Phiếu</th>
                <th style="padding: 9px 10px;">Tên Tài Liệu</th>
                <th style="padding: 9px 10px;">Ngày Mượn</th>
                <th style="padding: 9px 10px;">Hạn Trả</th>
                <th style="padding: 9px 10px;">Tình Trạng</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          <div style="background: ${hasOverdue ? '#fef2f2' : '#EAF7F6'}; border-left: 4px solid ${
            hasOverdue ? '#dc2626' : '#16877F'
          }; padding: 12px 14px; border-radius: 6px; font-size: 13px; color: ${
            hasOverdue ? '#991b1b' : '#085750'
          };">
            ${
              hasOverdue
                ? '<strong>Yêu cầu xử lý:</strong> Vui lòng mang các tài liệu quá hạn đến quầy thủ thư UTH để hoàn trả sớm nhất nhằm mở lại quyền mượn sách.'
                : '<strong>Lưu ý:</strong> Thời hạn mượn tiêu chuẩn là 60 ngày kể từ ngày mượn. Vui lòng hoàn trả đúng hạn tại quầy thủ thư UTH.'
            }
          </div>
        </div>

        <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
          Email này được gửi tự động từ Hệ thống Quản lý Thư viện UTH - Nhóm 4.
        </div>
      </div>
    `,
  });

  return hasOverdue;
}

// 5. Email xác nhận gia hạn phiếu mượn (1 lần / lượt mượn, tối đa 30 ngày)
async function sendExtensionReceiptEmail({
  Email,
  MaMuon,
  MaDocGia,
  HoTen,
  MaSV_NV,
  LoaiDocGia,
  MaSach,
  TenSach,
  TacGia,
  TheLoai,
  soNgayGiaHan,
  ngayBatDau,
  ngayKetThuc,
}) {
  if (!mailTransporter) {
    throw new Error('Hệ thống chưa cấu hình MAIL_USER / MAIL_PASS trong file .env!');
  }
  if (!Email || !isValidEmail(Email)) {
    throw new Error(`Địa chỉ email độc giả không hợp lệ hoặc trống (${Email || 'không có'})`);
  }

  const mailOptions = {
    from: `"Trung Tâm Thông Tin - Thư Viện UTH" <${process.env.MAIL_USER}>`,
    to: Email.trim(),
    subject: `[Thư viện UTH] Xác nhận gia hạn phiếu mượn ${MaMuon} (+${soNgayGiaHan} ngày)`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #085750; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Biên nhận điện tử xác nhận gia hạn tài liệu</p>
        </div>

        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Xin chào <strong>${HoTen || 'Quý độc giả'}</strong>,</p>
          <p>Hệ thống thư viện xác nhận phiếu mượn của bạn đã được <strong>gia hạn thành công</strong> (1/1 lần gia hạn cho phép). Chi tiết như sau:</p>

          <h4 style="margin: 18px 0 8px; color: #085750; font-size: 14px; text-transform: uppercase;">1. Thông tin độc giả</h4>
          <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border-radius: 8px;">
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 42%;">Mã thẻ độc giả:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #085750;">${MaDocGia}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Họ và tên:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${HoTen || 'Chưa cập nhật'}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Mã SV / Mã NV:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${MaSV_NV || 'Chưa cập nhật'}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; color: #64748b;">Đối tượng độc giả:</td>
              <td style="padding: 9px 14px;">${LoaiDocGia || 'Độc giả'}</td>
            </tr>
          </table>

          <h4 style="margin: 18px 0 8px; color: #085750; font-size: 14px; text-transform: uppercase;">2. Thông tin gia hạn tài liệu</h4>
          <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border-radius: 8px;">
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 42%;">Mã phiếu mượn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #085750; font-size: 15px;">${MaMuon}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Mã sách:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${MaSach}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Tên sách:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #0f172a;">${TenSach}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Tác giả / Thể loại:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${TacGia || 'Đang cập nhật'} — ${TheLoai || ''}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Số ngày gia hạn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #085750;">${soNgayGiaHan} ngày (1/1 lần)</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Ngày bắt đầu gia hạn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${ngayBatDau}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; color: #64748b;">Ngày kết thúc (Hạn trả mới):</td>
              <td style="padding: 9px 14px; font-weight: 700; color: #b91c1c;">${ngayKetThuc}</td>
            </tr>
          </table>

          <div style="margin-top: 16px; background: #EAF7F6; border-left: 4px solid #16877F; padding: 12px 14px; border-radius: 6px; font-size: 13px; color: #085750;">
            <strong>Lưu ý từ Thư viện UTH:</strong><br/>
- Mỗi lượt mượn chỉ được gia hạn <strong>1 lần</strong> (tối đa 30 ngày).<br/>
- Vui lòng hoàn trả tài liệu trước hoặc đúng ngày kết thúc <strong>${ngayKetThuc}</strong>.
          </div>
        </div>

        <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
          Email này được gửi tự động từ Hệ thống Quản lý Thư viện UTH - Nhóm 4.
        </div>
      </div>
    `,
  };

  await mailTransporter.sendMail(mailOptions);
  console.log(`✅ Đã gửi email gia hạn phiếu (${MaMuon}) tới ${Email}`);
}

// 6. Email nhắc nhở trả sách quá hạn khi chuyển sang trạng thái "Đã nhắc nhở"
async function sendOverdueReminderEmail({
  Email,
  MaMuon,
  MaDocGia,
  HoTen,
  MaSach,
  TenSach,
  NgayMuon,
  NgayTra,
  SoNgayTreHan,
  GhiChu,
}) {
  if (!mailTransporter) {
    throw new Error('Hệ thống chưa cấu hình MAIL_USER / MAIL_PASS trong file .env!');
  }
  if (!Email || !isValidEmail(Email)) {
    throw new Error(`Địa chỉ email độc giả không hợp lệ hoặc trống (${Email || 'không có'})`);
  }

  const borrowDateStr = NgayMuon ? String(NgayMuon).slice(0, 10) : 'Không rõ';
  const dueDateStr = NgayTra ? String(NgayTra).slice(0, 10) : 'Không rõ';
  const overdueDays = Number(SoNgayTreHan ?? 0);

  const mailOptions = {
    from: `"Trung Tâm Thông Tin - Thư Viện UTH" <${process.env.MAIL_USER}>`,
    to: Email.trim(),
    subject: `[KHẨN - Thư viện UTH] Nhắc nhở trả sách quá hạn (${overdueDays} ngày) - Phiếu ${MaMuon}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #991b1b; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.92;">Thông báo nhắc nhở hoàn trả tài liệu quá hạn</p>
        </div>

        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Xin chào <strong>${HoTen || 'Quý độc giả'}</strong> (Mã thẻ: <strong>${MaDocGia}</strong>),</p>
          <p>Thư viện thông báo phiếu mượn sau của bạn hiện đang <strong>quá hạn trả</strong>, vui lòng sắp xếp lên trả sách sớm:</p>

          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f8fafc; border-radius: 8px; font-size: 14px;">
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 40%;">Mã phiếu mượn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #085750;">${MaMuon}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Đầu sách quá hạn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #0f172a;">${TenSach} (${MaSach})</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Ngày mượn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${borrowDateStr}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Hạn / Ngày trả:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${dueDateStr}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Số ngày trễ hạn:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #dc2626;">${overdueDays} ngày</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; color: #64748b;">Ghi chú từ thủ thư:</td>
              <td style="padding: 9px 14px;">${GhiChu || 'Vui lòng mang sách đến trả tại thư viện sớm nhất.'}</td>
            </tr>
          </table>

          <div style="background: #fef2f2; border-left: 4px solid #dc2626; padding: 12px 14px; border-radius: 6px; font-size: 13px; color: #991b1b;">
            <strong>Lưu ý:</strong> Phiếu quá hạn chưa giải quyết sẽ tạm khóa quyền mượn sách mới. Sau khi trả sách, thủ thư sẽ chuyển phiếu sang trạng thái <strong>Đã xử lý</strong>.
          </div>
        </div>

        <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
          Email này được gửi tự động từ Hệ thống Quản lý Thư viện UTH - Nhóm 4.
        </div>
      </div>
    `,
  };

  await mailTransporter.sendMail(mailOptions);
  console.log(`✅ Đã gửi email nhắc nhở quá hạn (${MaMuon}) tới ${Email.trim()}`);
}

// 7. Email thông báo các thao tác đặt trước sách (tạo mới, cập nhật trạng thái/ghi chú, hủy phiếu)
async function sendReservationNotificationEmail({
  Email,
  MaDatTruoc,
  MaDocGia,
  HoTen,
  MaSach,
  TenSach,
  SoBanHienCo,
  NgayDat,
  TrangThai,
  GhiChu,
  HanhDong,
}) {
  if (!mailTransporter) {
    throw new Error('Hệ thống chưa cấu hình MAIL_USER / MAIL_PASS trong file .env!');
  }
  if (!Email || !isValidEmail(Email)) {
    throw new Error(`Địa chỉ email độc giả không hợp lệ hoặc trống (${Email || 'không có'})`);
  }

  const actionTitleMap = {
    CREATE: 'Xác nhận tạo yêu cầu đặt trước sách',
    UPDATE: 'Cập nhật trạng thái phiếu đặt trước sách',
    CANCEL: 'Thông báo hủy phiếu đặt trước sách',
  };
  const headerTitle = actionTitleMap[HanhDong] || 'Thông báo đặt trước sách';
  const orderDateStr = NgayDat ? String(NgayDat).slice(0, 10) : new Date().toISOString().slice(0, 10);

  const mailOptions = {
    from: `"Trung Tâm Thông Tin - Thư Viện UTH" <${process.env.MAIL_USER}>`,
    to: Email.trim(),
    subject: `[Thư viện UTH] ${headerTitle} - Phiếu ${MaDatTruoc} (${TenSach})`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #085750; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.92;">${headerTitle}</p>
        </div>

        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Xin chào <strong>${HoTen || 'Quý độc giả'}</strong> (Mã thẻ: <strong>${MaDocGia}</strong>),</p>
          <p>Hệ thống thư viện cập nhật thông tin yêu cầu đặt trước sách của bạn như sau:</p>

          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f8fafc; border-radius: 8px; font-size: 14px;">
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 40%;">Mã đặt trước:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #085750;">${MaDatTruoc}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Đầu sách:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #0f172a;">${TenSach} (${MaSach})</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Số bản hiện có:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${SoBanHienCo ?? 0}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Ngày đặt:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0;">${orderDateStr}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Trạng thái hiện tại:</td>
              <td style="padding: 9px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #085750;">${TrangThai}</td>
            </tr>
            <tr>
              <td style="padding: 9px 14px; color: #64748b;">Ghi chú:</td>
              <td style="padding: 9px 14px;">${GhiChu || 'Không có ghi chú'}</td>
            </tr>
          </table>

          <div style="background: #EAF7F6; border-left: 4px solid #16877F; padding: 12px 14px; border-radius: 6px; font-size: 13px; color: #085750;">
            Khi sách ở trạng thái <strong>Sẵn sàng nhận</strong>, vui lòng đến quầy thủ thư UTH để nhận tài liệu sớm.
          </div>
        </div>

        <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
          Email này được gửi tự động từ Hệ thống Quản lý Thư viện UTH - Nhóm 4.
        </div>
      </div>
    `,
  };

  await mailTransporter.sendMail(mailOptions);
  console.log(`✅ Đã gửi email đặt trước (${MaDatTruoc} - ${TrangThai}) tới ${Email.trim()}`);
}

// 8. Email gửi mật khẩu tạm 6 ký tự khi độc giả bấm Quên mật khẩu
async function sendForgotPasswordEmail({ Email, MaDocGia, HoTen, tempPassword }) {
  if (!mailTransporter) {
    throw new Error('Hệ thống chưa cấu hình MAIL_USER / MAIL_PASS trong file .env!');
  }
  if (!Email || !isValidEmail(Email)) {
    throw new Error(`Địa chỉ email độc giả không hợp lệ hoặc trống (${Email || 'không có'})`);
  }

  const mailOptions = {
    from: `"Trung Tâm Thông Tin - Thư Viện UTH" <${process.env.MAIL_USER}>`,
    to: Email.trim(),
    subject: `[Thư viện UTH] Khôi phục mật khẩu cổng độc giả - Mã thẻ: ${MaDocGia}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #085750; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TRUNG TÂM THÔNG TIN - THƯ VIỆN UTH</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Khôi phục mật khẩu đăng nhập cổng độc giả</p>
        </div>

        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Xin chào <strong>${HoTen || 'Quý độc giả'}</strong> (Mã thẻ: <strong>${MaDocGia}</strong>),</p>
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
  };

  await mailTransporter.sendMail(mailOptions);
  console.log(`✅ Đã gửi mật khẩu khôi phục tới ${Email.trim()}`);
}

module.exports = {
  isValidEmail,
  sendReaderWelcomeEmail,
  sendBorrowReceiptEmail,
  sendReturnReceiptEmail,
  sendDueReminderEmail,
  sendExtensionReceiptEmail,
  sendOverdueReminderEmail,
  sendReservationNotificationEmail,
  sendForgotPasswordEmail,
};