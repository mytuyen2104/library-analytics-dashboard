import React, { useState } from 'react';
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './components/Sidebar.jsx';
import Header from './components/Header.jsx';
import Home from './pages/Home.jsx';
import About from './pages/About.jsx';
import Management from './pages/Management.jsx';
import ReaderPortal from './pages/ReaderPortal.jsx';
import ChatWidget from './components/ChatWidget';
import Login from './components/Login';

const READER_SESSION_KEY = 'library_reader_session_v1';

const headings = {
  '/overview': ['TỔNG QUAN THƯ VIỆN', 'Theo dõi các chỉ số hoạt động của thư viện'],
  '/borrowing': ['THỐNG KÊ LƯỢT MƯỢN', 'Theo dõi lượt mượn và những đầu sách phổ biến'],
  '/demand-analysis': ['PHÂN TÍCH NHU CẦU', 'Khám phá xu hướng và nhu cầu tài liệu'],
  '/acquisition': ['GỢI Ý BỔ SUNG TÀI LIỆU', 'Xếp hạng ưu tiên dựa trên nhu cầu và số bản hiện có'],
  '/log-details': ['CHI TIẾT NHẬT KÝ', 'Theo dõi lịch sử giao dịch và hoạt động của hệ thống'],
  '/loan-management': ['QUẢN LÝ MƯỢN TRẢ', 'Theo dõi và quản lý quá trình mượn trả sách'],
  '/inventory-management': ['QUẢN LÝ KHO SÁCH', 'Quản lý tồn kho và bổ sung sách mới'],
  '/reader-management': ['QUẢN LÝ ĐỘC GIẢ', 'Quản lý thông tin và hoạt động của độc giả'],
};

const hasReaderSession = () => {
  try {
    const raw = localStorage.getItem(READER_SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed && (parsed.MaDocGia || parsed.maDocGia || parsed.Email || parsed.email));
  } catch {
    return false;
  }
};

export default function App() {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(() => {
    localStorage.removeItem('isAdminLoggedIn');
    return sessionStorage.getItem('isAdminLoggedIn') === 'true';
  });

  const [isReaderLoggedIn, setIsReaderLoggedIn] = useState(() => hasReaderSession());

  const handleLoginSuccess = (role = 'admin') => {
    if (role === 'reader') {
      setIsAdminLoggedIn(false);
      setIsReaderLoggedIn(true);
      if (!pathname.startsWith('/reader')) {
        navigate('/reader', { replace: true });
      }
      return;
    }

    setIsReaderLoggedIn(false);
    setIsAdminLoggedIn(true);
    if (pathname.startsWith('/reader')) {
      navigate('/management', { replace: true });
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem('isAdminLoggedIn');
    sessionStorage.removeItem('userRole');
    localStorage.removeItem('isAdminLoggedIn');
    localStorage.removeItem(READER_SESSION_KEY);
    setIsAdminLoggedIn(false);
    setIsReaderLoggedIn(false);
    navigate('/', { replace: true });
  };

  // Chưa đăng nhập bất kỳ vai trò nào -> chỉ hiển thị 1 cổng đăng nhập duy nhất
  if (!isAdminLoggedIn && !isReaderLoggedIn) {
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  // Nếu đã đăng nhập bằng tài khoản độc giả -> điều hướng vào cổng độc giả (/reader)
  if (isReaderLoggedIn && !isAdminLoggedIn) {
    if (!pathname.startsWith('/reader')) {
      return (
        <Routes>
          <Route path="*" element={<ReaderPortal onLogout={handleLogout} />} />
        </Routes>
      );
    }
    return (
      <Routes>
        <Route path="/reader/*" element={<ReaderPortal onLogout={handleLogout} />} />
        <Route path="/reader" element={<ReaderPortal onLogout={handleLogout} />} />
        <Route path="*" element={<ReaderPortal onLogout={handleLogout} />} />
      </Routes>
    );
  }

  // Cho phép quản trị viên mở /reader nếu cần xem thử cổng độc giả
  if (pathname.startsWith('/reader')) {
    return (
      <Routes>
        <Route path="/reader/*" element={<ReaderPortal onLogout={handleLogout} />} />
        <Route path="/reader" element={<ReaderPortal onLogout={handleLogout} />} />
      </Routes>
    );
  }

  // Trang chủ, trang Giới thiệu và trang Quản lý
  if (
    pathname === '/' ||
    pathname === '/about' ||
    pathname === '/management' ||
    [
      '/overview',
      '/borrowing',
      '/demand-analysis',
      '/acquisition',
      '/log-details',
    ].includes(pathname)
  ) {
    return (
      <Routes>
        <Route path="/" element={<Home onLogout={handleLogout} />} />
        <Route path="/about" element={<About onLogout={handleLogout} />} />
        <Route path="/management" element={<Management onLogout={handleLogout} />} />
        <Route path="/overview" element={<Home onLogout={handleLogout} />} />
        <Route path="/borrowing" element={<Home onLogout={handleLogout} />} />
        <Route path="/demand-analysis" element={<Home onLogout={handleLogout} />} />
        <Route path="/acquisition" element={<Home onLogout={handleLogout} />} />
        <Route path="/log-details" element={<Home onLogout={handleLogout} />} />
      </Routes>
    );
  }

  // Các trang Dashboard quản trị bên trong (truyền onLogout vào Header)
  const [title, subtitle] = headings[pathname] || ['LIBRARY ANALYTICS', ''];

  return (
    <div className="app-shell">
      <Sidebar />
      <div className="main-column">
        <Header title={title} subtitle={subtitle} onLogout={handleLogout} />
        <main className="content">
          <Routes>
            <Route path="/loan-management" element={<LoanManagement />} />
            <Route path="/inventory-management" element={<InventoryManagement />} />
            <Route path="/reader-management" element={<ReaderManagement />} />
            <Route path="*" element={<Overview />} />
          </Routes>
        </main>
      </div>
      <ChatWidget />
    </div>
  );
}