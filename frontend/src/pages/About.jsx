import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChevronDown,
  BookOpen,
  Repeat,
  AlertTriangle,
  BookmarkCheck,
  ClipboardCheck,
  BarChart3,
  CheckCircle2
} from 'lucide-react';

import Header from '../components/Header.jsx';
import uthImg from '../assets/uth.png';
import '../styles/About.css';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TRIMMED_API_URL = String(RAW_API_URL).trim().replace(/\/+$/, '');
const API_URL = TRIMMED_API_URL.endsWith('/api')
  ? TRIMMED_API_URL
  : `${TRIMMED_API_URL}/api`;

const INITIAL_STATS = {
  books: null,
  copies: null,
  loans: null,
};

function TiltCard({ children, className = '' }) {
  const [transform, setTransform] = useState(
    'perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)'
  );

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const rotateX = ((y - centerY) / centerY) * -8;
    const rotateY = ((x - centerX) / centerX) * 8;

    setTransform(
      `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(1.03, 1.03, 1.03)`
    );
  };

  const handleMouseLeave = () => {
    setTransform(
      'perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)'
    );
  };

  return (
    <div
      className={`tilt-card ${className}`}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{ transform }}
    >
      <div className="tilt-card-glare" />
      {children}
    </div>
  );
}

export default function About({ onLogout }) {
  const [stats, setStats] = useState(INITIAL_STATS);
  const [scrollProgress, setScrollProgress] = useState(0);
  const heroSectionRef = useRef(null);

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      const heroEl = heroSectionRef.current;
      const heroHeight = heroEl ? heroEl.offsetHeight : window.innerHeight || 800;
      const fadeDistance = Math.max(260, heroHeight * 0.72);
      const progress = Math.min(1, Math.max(0, window.scrollY / fadeDistance));
      setScrollProgress(progress);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    let active = true;

    const extractArray = (payload) => {
      if (Array.isArray(payload)) return payload;
      if (Array.isArray(payload?.items)) return payload.items;
      if (Array.isArray(payload?.data)) return payload.data;
      if (Array.isArray(payload?.books)) return payload.books;
      if (Array.isArray(payload?.sach)) return payload.sach;
      if (Array.isArray(payload?.loans)) return payload.loans;
      if (Array.isArray(payload?.muonTra)) return payload.muonTra;
      return null;
    };

    const loadLiveStats = async () => {
      let nextBooks = null;
      let nextCopies = null;
      let nextLoans = null;

      for (const route of ['/public-stats', '/overview-stats', '/overview', '/stats']) {
        try {
          const res = await fetch(`${API_URL}${route}`);
          if (!res.ok) continue;
          const data = await res.json();
          const obj =
            data?.data && typeof data.data === 'object' && !Array.isArray(data.data)
              ? data.data
              : data;

          const b = obj?.totalBooks ?? obj?.TongDauSach ?? obj?.booksCount ?? null;
          const c = obj?.totalCopies ?? obj?.TongBanSach ?? obj?.copiesCount ?? null;
          const l = obj?.totalLoans ?? obj?.TongLuotMuon ?? obj?.loansCount ?? null;

          if (b !== null) nextBooks = Number(b);
          if (c !== null) nextCopies = Number(c);
          if (l !== null) nextLoans = Number(l);

          if (nextBooks !== null && nextCopies !== null && nextLoans !== null) {
            break;
          }
        } catch {
          // Thử endpoint tiếp theo
        }
      }

      if (nextBooks === null || nextCopies === null) {
        try {
          const res = await fetch(`${API_URL}/sach`);
          if (res.ok) {
            const payload = await res.json();
            const list = extractArray(payload);
            if (list) {
              if (nextBooks === null) nextBooks = list.length;
              if (nextCopies === null) {
                nextCopies = list.reduce(
                  (sum, row) => sum + Number(row?.SoBanHienCo ?? row?.soBanHienCo ?? 0),
                  0
                );
              }
            }
          }
        } catch {
          // Bỏ qua nếu lỗi mạng
        }
      }

      if (nextLoans === null) {
        try {
          const res = await fetch(`${API_URL}/muon-tra`);
          if (res.ok) {
            const payload = await res.json();
            const list = extractArray(payload);
            if (list) {
              nextLoans = list.length;
            }
          }
        } catch {
          // Bỏ qua nếu lỗi mạng
        }
      }

      if (!active) return;
      setStats({
        books: Number.isFinite(nextBooks) ? nextBooks : 0,
        copies: Number.isFinite(nextCopies) ? nextCopies : 0,
        loans: Number.isFinite(nextLoans) ? nextLoans : 0,
      });
    };

    loadLiveStats();
    return () => {
      active = false;
    };
  }, []);

  const formatStat = (val) => {
    if (val === null || val === undefined || Number.isNaN(Number(val))) {
      return '0';
    }
    return Number(val).toLocaleString('vi-VN');
  };

  const libraryFunctions = [
    {
      name: 'Quản lý Mượn trả & Gia hạn',
      role: 'Nghiệp vụ lưu thông tài liệu',
      desc: 'Tạo phiếu mượn nhanh, kiểm soát thời hạn mượn, trả sách cập nhật tồn kho và gia hạn phiếu mượn theo quy định.',
      icon: Repeat,
      color: '#16877F',
    },
    {
      name: 'Kho sách & Kỳ nhập sách',
      role: 'Quản trị nguồn học liệu',
      desc: 'Quản lý danh mục đầu sách, số bản hiện có, theo dõi biến động theo từng kỳ nhập sách và xuất báo cáo dữ liệu.',
      icon: BookOpen,
      color: '#16877F',
    },
    {
      name: 'Quá hạn & Xử lý vi phạm',
      role: 'Kiểm soát tuân thủ quy chế',
      desc: 'Theo dõi phiếu trễ hạn, tính ngày trễ và phí phạt, cập nhật trạng thái/ghi chú xử lý và nhắc nhở độc giả.',
      icon: AlertTriangle,
      color: '#399C91',
    },
    {
      name: 'Đặt trước & Cổng Độc giả',
      role: 'Tiện ích phục vụ người học',
      desc: 'Hỗ trợ sinh viên và giảng viên đăng nhập cổng độc giả, đặt trước tài liệu và theo dõi tình trạng mượn trả cá nhân.',
      icon: BookmarkCheck,
      color: '#5A9F97',
    },
    {
      name: 'Kiểm kê & Thanh lý tài liệu',
      role: 'Bảo toàn & làm mới kho sách',
      desc: 'Đối chiếu thực tế tồn kho, ghi nhận chênh lệch kiểm kê và xử lý thanh lý tài liệu hư hỏng, lạc hậu.',
      icon: ClipboardCheck,
      color: '#78AFA7',
    },
    {
      name: 'Dashboard Phân tích & Trợ lý AI',
      role: 'Hỗ trợ ra quyết định & tra cứu',
      desc: 'Trực quan hóa chỉ số KPI, xu hướng mượn theo thể loại, gợi ý bổ sung sách và hỏi đáp dữ liệu thư viện.',
      icon: BarChart3,
      color: '#397D76',
    },
  ];

  const highlights = [
    { number: formatStat(stats.books), label: 'Đầu sách quản lý' },
    { number: formatStat(stats.copies), label: 'Bản sách lưu kho' },
    { number: formatStat(stats.loans), label: 'Giao dịch mượn trả' },
  ];

  const heroMediaOpacity = Math.max(0.06, 1 - scrollProgress * 0.94);
  const heroMediaScale = 1 + scrollProgress * 0.05;
  const heroContentOpacity = Math.max(0, 1 - scrollProgress * 1.25);
  const heroContentTranslateY = scrollProgress * -36;
  const lowerContentOpacity = Math.min(1, 0.35 + scrollProgress * 0.85);

  return (
    <>
      <Header onLogout={onLogout} />

      <div className="about-3d-wrapper about-3d-wrapper--fullbleed">
        <div className="bg-orb orb-1" />
        <div className="bg-orb orb-2" />
        <div className="bg-orb orb-3" />

        {/* BANNER FULL MÀN HÌNH LÚC ĐẦU, MỜ DẦN KHI LƯỚT XUỐNG */}
        <section ref={heroSectionRef} className="about-hero-fullscreen">
          <div
            className="hero-bg-layer"
            style={{
              opacity: heroMediaOpacity,
              transform: `scale(${heroMediaScale})`,
            }}
          >
            <img
              src={uthImg}
              alt="Trường Đại học Giao thông vận tải TP. Hồ Chí Minh (UTH)"
              className="hero-bg-image"
            />
            <div className="hero-bg-scrim" />
          </div>

          <div
            className="hero-fullscreen-inner"
            style={{
              opacity: heroContentOpacity,
              transform: `translateY(${heroContentTranslateY}px)`,
            }}
          >
            <div className="hero-glass-box hero-glass-box--split">
              <div className="hero-glass-main">
                <h1 className="hero-title hero-title--light">
                  Thư viện <span className="gradient-text--light">UTH</span> &amp; Không gian Học liệu Số
                </h1>

                <p className="hero-subtitle hero-subtitle--light">
                  Chào mừng đến với <strong>Trường Đại học Giao thông vận tải TP. Hồ Chí Minh (UTH)</strong> và{' '}
                  <strong>Trung tâm Thông tin – Thư viện UTH</strong> — nơi kết nối nguồn sách chuyên ngành,
                  tài nguyên học tập và hệ thống quản lý, phân tích thư viện phục vụ giảng dạy, học tập và nghiên cứu.
                </p>

                <div className="hero-buttons">
                  <Link to="/overview" className="btn-3d-primary">
                    <span>Khám phá Dashboard thư viện</span>
                    <ArrowRight size={18} />
                  </Link>

                  <a href="#functions" className="btn-3d-secondary btn-3d-secondary--glass">
                    <span>Các chức năng thư viện</span>
                  </a>
                </div>
              </div>

              <div className="hero-glass-side">
                <div className="hero-side-item">
                  <strong>Học liệu &amp; Kệ sách</strong>
                  <span>Quản lý đầu sách, bản lưu kho, kỳ nhập sách và kiểm kê rõ ràng.</span>
                </div>
                <div className="hero-side-item">
                  <strong>Dịch vụ Độc giả</strong>
                  <span>Tra cứu sách rỗi, đặt mượn online, xác nhận nhận sách &amp; gia hạn.</span>
                </div>
                <div className="hero-side-item">
                  <strong>Phân tích &amp; Hỗ trợ</strong>
                  <span>Theo dõi mượn trả, xử lý quá hạn và hỗ trợ tra cứu thông minh.</span>
                </div>
              </div>
            </div>

            <a href="#stats" className="scroll-hint">
              <span>Lướt xuống để xem chi tiết</span>
              <ChevronDown size={18} />
            </a>
          </div>
        </section>

        {/* NỘI DUNG PHÍA DƯỚI RÕ DẦN KHI LƯỚT XUỐNG */}
        <div
          className="below-hero-content"
          style={{
            opacity: lowerContentOpacity,
          }}
        >
          <section id="stats" className="stats-ribbon">
            {highlights.map((item, idx) => (
              <TiltCard key={idx} className="stat-box">
                <strong className="stat-num">{item.number}</strong>
                <span className="stat-label">{item.label}</span>
              </TiltCard>
            ))}
          </section>

          <section id="functions" className="tech-section">
            <div className="section-heading">
              <h2>Các Chức Năng Trong Thư Viện</h2>
              <p>
                Hệ thống hỗ trợ trọn vẹn các nghiệp vụ phục vụ độc giả và công tác quản lý, phân tích dữ liệu tại thư viện
              </p>
            </div>

            <div className="tech-grid">
              {libraryFunctions.map((fn, idx) => {
                const Icon = fn.icon;

                return (
                  <TiltCard key={idx} className="tech-card">
                    <div className="tech-icon-wrap" style={{ '--accent': fn.color }}>
                      <Icon size={24} />
                    </div>

                    <span className="tech-role">{fn.role}</span>
                    <h3>{fn.name}</h3>
                    <p>{fn.desc}</p>
                  </TiltCard>
                );
              })}
            </div>
          </section>

          <section className="value-section">
            <div className="value-glass-panel">
              <div className="value-left">
                <h2>Đồng Hành Cùng Người Học &amp; Công Tác Thư Viện UTH</h2>

                <p>
                  Tập trung tối ưu trải nghiệm tra cứu, mượn trả, đặt giữ tài liệu cho độc giả cũng như hỗ trợ
                  quản trị kho sách và ra quyết định bổ sung học liệu hiệu quả.
                </p>

                <ul className="value-list">
                  <li>
                    <CheckCircle2 size={18} />
                    <span>Phục vụ tra cứu tài liệu, đặt trước sách và theo dõi lịch sử mượn trả thuận tiện.</span>
                  </li>

                  <li>
                    <CheckCircle2 size={18} />
                    <span>Quản lý lưu thông, gia hạn, xử lý quá hạn và kiểm kê kho sách rõ ràng, minh bạch.</span>
                  </li>

                  <li>
                    <CheckCircle2 size={18} />
                    <span>Phân tích nhu cầu đọc theo thể loại và đề xuất bổ sung sách bám sát thực tế đào tạo.</span>
                  </li>
                </ul>
              </div>

              <div className="value-right">
                <Link to="/overview" className="launch-orb">
                  <span>MỞ DASHBOARD</span>
                  <ArrowRight size={24} />
                </Link>
              </div>
            </div>
          </section>

          <footer className="about-footer">
            <p>
              © 2026 Trường Đại học Giao thông vận tải TP. Hồ Chí Minh (UTH) • Đồ án Học kỳ Doanh nghiệp Nhóm 4
            </p>
          </footer>
        </div>
      </div>
    </>
  );
}