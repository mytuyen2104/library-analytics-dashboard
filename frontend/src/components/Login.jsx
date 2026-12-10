import React, { useState } from 'react';
import '../styles/Login.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const READER_SESSION_KEY = 'library_reader_session_v1';

const looksLikeReaderCode = (value) =>
  /^DG\d+$/i.test(String(value || '').trim());

export default function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [noticeType, setNoticeType] = useState('error'); // 'error' | 'success'

  // Quên mật khẩu độc giả (gửi mật khẩu tạm 6 ký tự chữ/số qua email)
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);

  const finishAdminLogin = (data) => {
    try {
      localStorage.removeItem('isAdminLoggedIn');
      sessionStorage.setItem('isAdminLoggedIn', 'true');
      if (data?.role) {
        sessionStorage.setItem('adminRole', String(data.role).toUpperCase());
      }
      if (!sessionStorage.getItem(READER_SESSION_KEY)) {
        sessionStorage.setItem(
          'userRole',
          data?.role ? String(data.role).toUpperCase() : 'ADMIN'
        );
      }
    } catch {
      // Bỏ qua lỗi lưu trữ trình duyệt nếu có
    }

    if (typeof onLoginSuccess === 'function') {
      onLoginSuccess('admin', data);
    }
  };

  const finishReaderLogin = (readerData, rawResponse) => {
    try {
      localStorage.removeItem(READER_SESSION_KEY);
      sessionStorage.setItem(READER_SESSION_KEY, JSON.stringify(readerData));
      if (!sessionStorage.getItem('isAdminLoggedIn')) {
        sessionStorage.setItem('userRole', 'READER');
      }
    } catch {
      // Bỏ qua lỗi lưu trữ trình duyệt nếu có
    }

    if (typeof onLoginSuccess === 'function') {
      onLoginSuccess('reader', { ...rawResponse, reader: readerData });
    }
  };

  const tryReaderPortalLogin = async (userOrCodeInput, codeOrPassInput) => {
    const cleanUser = String(userOrCodeInput || '').trim();
    const cleanSecret = String(codeOrPassInput || '').trim();
    const isCode = looksLikeReaderCode(cleanSecret);

    const res = await fetch(`${API_URL}/reader-portal/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: cleanUser,
        maSvGv: cleanUser,
        maSV_NV: cleanUser,
        maDocGia: isCode ? cleanSecret.toUpperCase() : cleanUser.toUpperCase(),
        email: cleanUser,
        password: cleanSecret,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.reader) {
      return {
        ok: false,
        message: data.message || 'Thông tin đăng nhập không đúng!',
      };
    }
    return { ok: true, reader: data.reader, raw: data };
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage('');
    setNoticeType('error');

    const cleanUser = username.trim();
    const cleanPass = password.trim();

    try {
      if (looksLikeReaderCode(cleanPass)) {
        const readerTry = await tryReaderPortalLogin(cleanUser, cleanPass);
        if (readerTry.ok) {
          finishReaderLogin(readerTry.reader, readerTry.raw);
          return;
        }
        setNoticeType('error');
        setMessage(readerTry.message);
        return;
      }

      const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, password: cleanPass }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && (data.success || data.token || data.user || data.role)) {
        const role = String(data.role || data.user?.role || 'ADMIN').toUpperCase();

        if (role === 'READER' && data.reader) {
          finishReaderLogin(data.reader, data);
          return;
        }

        if (role === 'READER' && looksLikeReaderCode(cleanPass)) {
          finishReaderLogin(
            {
              ...(data.user || {}),
              MaSV_NV: data.user?.MaSV_NV || cleanUser,
              MaDocGia: data.user?.MaDocGia || cleanPass.toUpperCase(),
            },
            data
          );
          return;
        }

        finishAdminLogin(data);
        return;
      }

      // Nếu không phải tài khoản quản trị, thử đăng nhập độc giả bằng Mã SV/GV / Mã độc giả / Email + mật khẩu mới/tạm
      if (cleanUser && cleanPass) {
        const readerTry = await tryReaderPortalLogin(cleanUser, cleanPass);
        if (readerTry.ok) {
          finishReaderLogin(readerTry.reader, readerTry.raw);
          return;
        }
      }

      setNoticeType('error');
      setMessage(data.message || 'Thông tin đăng nhập không đúng!');
    } catch {
      setNoticeType('error');
      setMessage('Không thể kết nối đến server!');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    const target = String(forgotIdentifier || username || '').trim();
    if (!target) {
      setNoticeType('error');
      setMessage('Vui lòng nhập Mã độc giả, Mã SV/GV hoặc Email để nhận mật khẩu 6 ký tự.');
      return;
    }

    setForgotLoading(true);
    setMessage('');
    try {
      const res = await fetch(`${API_URL}/reader-portal/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maDocGia: target,
          email: target,
          maSvGv: target,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Không thể gửi mật khẩu khôi phục.');
      }

      setNoticeType('success');
      setMessage(
        data.message ||
          'Đã gửi mật khẩu tạm 6 ký tự về email của bạn. Vui lòng kiểm tra hộp thư để đăng nhập và đổi mật khẩu.'
      );
      setForgotOpen(false);
      setForgotIdentifier('');
    } catch (err) {
      setNoticeType('error');
      setMessage(err.message);
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        {/* HEADER */}
        <div className="login-heading">
          <div className="login-brand">
            <h1>UTH LIBRARY ANALYTICS DASHBOARD</h1>
            <span>Học Kỳ Doanh Nghiệp - Nhóm 4</span>
          </div>

          <div className="login-divider" />

          <h2>Đăng nhập hệ thống</h2>
          <p>
            Đăng nhập bằng tài khoản quản lý để vào trang quản trị, hoặc dùng Mã SV / Mã GV &amp; Mã độc giả (hoặc mật khẩu đã đổi) để vào cổng độc giả.
          </p>
        </div>

        {/* ERROR / SUCCESS MESSAGE */}
        {message && (
          <div
            className="login-message"
            style={
              noticeType === 'success'
                ? {
                    background: '#ecfdf5',
                    borderColor: '#a7f3d0',
                    color: '#065f46',
                  }
                : undefined
            }
          >
            {message}
          </div>
        )}

        {/* LOGIN FORM */}
        <form onSubmit={handleLogin} className="login-form">
          <div className="login-form-group">
            <label htmlFor="username">Tài khoản / Mã SV-GV</label>

            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="VD: admin hoặc 2251120001"
              autoComplete="username"
              required
            />
          </div>

          <div className="login-form-group">
            <label htmlFor="password">Mật khẩu / Mã độc giả</label>

            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="VD: •••••• hoặc DG0001"
                autoComplete="current-password"
                required
                style={{ width: '100%', paddingRight: 56 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                style={{
                  position: 'absolute',
                  right: 10,
                  background: 'transparent',
                  border: 'none',
                  color: '#085750',
                  fontWeight: 600,
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                {showPassword ? 'Ẩn' : 'Hiện'}
              </button>
            </div>
          </div>

          <button type="submit" className="login-submit-btn" disabled={loading}>
            {loading ? 'Đang kiểm tra...' : 'Đăng nhập'}
          </button>

          <div style={{ textAlign: 'right', marginTop: 8 }}>
            <button
              type="button"
              onClick={() => {
                setForgotOpen((prev) => !prev);
                if (!forgotIdentifier && username.trim()) {
                  setForgotIdentifier(username.trim());
                }
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#085750',
                fontWeight: 600,
                fontSize: 13,
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              {forgotOpen ? 'Đóng quên mật khẩu' : 'Quên mật khẩu?'}
            </button>
          </div>
        </form>

        {/* FORM QUÊN MẬT KHẨU ĐỘC GIẢ */}
        {forgotOpen && (
          <form
            onSubmit={handleForgotPassword}
            style={{
              marginTop: 12,
              padding: 12,
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              display: 'grid',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
              Khôi phục mật khẩu độc giả (gửi mật khẩu 6 ký tự qua email)
            </div>
            <input
              type="text"
              value={forgotIdentifier}
              onChange={(e) => setForgotIdentifier(e.target.value)}
              placeholder="Nhập Mã độc giả, Mã SV/GV hoặc Email đã đăng ký"
              required
              style={{
                padding: '9px 11px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                fontSize: 13.5,
              }}
            />
            <button
              type="submit"
              disabled={forgotLoading}
              className="login-submit-btn"
              style={{ padding: '9px 12px', fontSize: 13.5 }}
            >
              {forgotLoading ? 'Đang gửi email...' : 'Gửi mật khẩu 6 ký tự về email'}
            </button>
          </form>
        )}

        {/* FOOTER */}
        <div className="login-footer">
          <span>BY HỌC KỲ DOANH NGHIỆP - NHÓM 4</span>
          <p>UTH Library Analytics Dashboard</p>
        </div>
      </div>
    </div>
  );
}