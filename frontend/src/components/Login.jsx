import React, { useState } from 'react';
import '../styles/Login.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const READER_SESSION_KEY = 'library_reader_session_v1';

const looksLikeReaderCode = (value) =>
  /^DG\d+$/i.test(String(value || '').trim());

export default function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const finishAdminLogin = (data) => {
    sessionStorage.setItem('isAdminLoggedIn', 'true');
    if (data?.role) {
      sessionStorage.setItem('userRole', String(data.role).toUpperCase());
    }
    if (typeof onLoginSuccess === 'function') {
      onLoginSuccess('admin', data);
    }
  };

  const finishReaderLogin = (readerData, rawResponse) => {
    try {
      localStorage.setItem(READER_SESSION_KEY, JSON.stringify(readerData));
    } catch {
      // Bỏ qua lỗi lưu trữ trình duyệt nếu có
    }
    sessionStorage.setItem('userRole', 'READER');
    if (typeof onLoginSuccess === 'function') {
      onLoginSuccess('reader', { ...rawResponse, reader: readerData });
    }
  };

  const tryReaderPortalLogin = async (maSvGvInput, codeInput) => {
    const cleanMaSvGv = String(maSvGvInput || '').trim();
    const cleanMaDocGia = String(codeInput || '').trim().toUpperCase();

    const res = await fetch(`${API_URL}/reader-portal/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        maSvGv: cleanMaSvGv,
        maSV_NV: cleanMaSvGv,
        maDocGia: cleanMaDocGia,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.reader) {
      return {
        ok: false,
        message: data.message || 'Mã SV / Mã GV hoặc Mã độc giả không đúng!',
      };
    }
    return { ok: true, reader: data.reader, raw: data };
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage('');

    const cleanUser = username.trim();
    const cleanPass = password.trim();

    try {
      if (looksLikeReaderCode(cleanPass)) {
        const readerTry = await tryReaderPortalLogin(cleanUser, cleanPass);
        if (readerTry.ok) {
          finishReaderLogin(readerTry.reader, readerTry.raw);
          return;
        }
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

      setMessage(data.message || 'Thông tin đăng nhập không đúng!');
    } catch {
      setMessage('Không thể kết nối đến server!');
    } finally {
      setLoading(false);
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
            Đăng nhập bằng tài khoản quản lý để vào trang quản trị, hoặc dùng Mã SV / Mã GV &amp; Mã độc giả để vào cổng độc giả.
          </p>
        </div>

        {/* ERROR MESSAGE */}
        {message && <div className="login-message">{message}</div>}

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

            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="VD: •••••• hoặc DG0001"
              autoComplete="current-password"
              required
            />
          </div>

          <button type="submit" className="login-submit-btn" disabled={loading}>
            {loading ? 'Đang kiểm tra...' : 'Đăng nhập'}
          </button>
        </form>

        {/* FOOTER */}
        <div className="login-footer">
          <span>BY HỌC KỲ DOANH NGHIỆP - NHÓM 4</span>
          <p>UTH Library Analytics Dashboard</p>
        </div>
      </div>
    </div>
  );
}