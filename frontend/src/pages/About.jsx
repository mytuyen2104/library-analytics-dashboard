import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Database,
  BarChart3,
  Cpu,
  Layers,
  Server,
  Cloud,
  GitBranch,
  CheckCircle2
} from 'lucide-react';

import Header from '../components/Header.jsx';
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

// Component thẻ có hiệu ứng nghiêng 3D (3D Tilt Card)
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

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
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

      // 1. Thử các endpoint tổng hợp nếu backend có sẵn
      for (const route of ['/public-stats', '/overview-stats', '/overview', '/stats']) {
        try {
          const res = await fetch(`${API_URL}${route}`);
          if (!res.ok) continue;
          const data = await res.json();
          const obj = data?.data && typeof data.data === 'object' && !Array.isArray(data.data)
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

      // 2. Nếu chưa đủ số liệu, lấy trực tiếp từ danh sách sách & phiếu mượn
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

  const techStack = [
    {
      name: 'Microsoft SQL Server',
      role: 'Tầng Lưu Trữ Dữ Liệu (Data Storage)',
      desc: 'Quản trị cơ sở dữ liệu quan hệ chuẩn hóa trên LibraryAnalyticsDB, thực thi truy vấn T-SQL và SQL Transaction.',
      icon: Database,
      color: '#16877F'
    },
    {
      name: 'Metabase BI',
      role: 'Tầng Trực Quan Hóa (Analytics Engine)',
      desc: 'Chuyển đổi truy vấn thành thẻ KPI, biểu đồ đường, thanh ngang, vành khuyên & bảng cảnh báo động.',
      icon: BarChart3,
      color: '#16877F'
    },
    {
      name: 'Docker & AWS EC2',
      role: 'Hạ Tầng Đám Mây & Container',
      desc: 'Đóng gói dịch vụ độc lập trên máy chủ AWS EC2 (t3.small), vận hành ổn định 24/7 và CI/CD tự động.',
      icon: Server,
      color: '#399C91'
    },
    {
      name: 'React + Vite & Node.js',
      role: 'Giao Diện & RESTful API',
      desc: 'Ứng dụng web tương tác cao kết hợp Backend API, quản lý nghiệp vụ, cổng độc giả và trợ lý AI.',
      icon: Cpu,
      color: '#5A9F97'
    },
    {
      name: 'Cloudflare Tunnel',
      role: 'Triển Khai Trực Tuyến (Public Access)',
      desc: 'Kết nối đường hầm bảo mật HTTPS qua tên miền tùy chỉnh dashboardg4.click phục vụ truy cập từ xa.',
      icon: Cloud,
      color: '#78AFA7'
    },
    {
      name: 'Git & Jira Scrum',
      role: 'Quản Lý Mã Nguồn & Dự Án',
      desc: 'Phối hợp nhóm theo Sprint, kiểm soát phiên bản chặt chẽ trên GitHub và tự động hóa triển khai Backend.',
      icon: GitBranch,
      color: '#397D76'
    }
  ];

  const highlights = [
    { number: formatStat(stats.books), label: 'Đầu sách quản lý' },
    { number: formatStat(stats.copies), label: 'Bản sách lưu kho' },
    { number: formatStat(stats.loans), label: 'Giao dịch mượn trả' }
  ];

  return (
    <>
      <Header onLogout={onLogout} />

      <div className="about-3d-wrapper">
        <div className="bg-orb orb-1" />
        <div className="bg-orb orb-2" />
        <div className="bg-orb orb-3" />

        <section className="about-hero">
          <div className="hero-content">
            <div className="hero-tag">
              <Layers size={15} />
              <span>KIẾN TRÚC PHÂN TÍCH DỮ LIỆU THÔNG MINH</span>
            </div>

            <h1 className="hero-title">
              Khám phá <span className="gradient-text">Library Analytics</span> Dashboard
            </h1>

            <p className="hero-subtitle">
              Giải pháp Business Intelligence và quản trị thư viện dành cho <strong>Trung tâm Thông tin – Thư viện UTH</strong>.
              Biến dữ liệu vận hành thành tri thức quản trị trực quan, phân tích xu hướng học thuật và
              hỗ trợ đề xuất bổ sung tài liệu ưu tiên.
            </p>

            <div className="hero-buttons">
              <Link to="/overview" className="btn-3d-primary">
                <span>Trải nghiệm Dashboard ngay</span>
                <ArrowRight size={18} />
              </Link>

              <a href="#architecture" className="btn-3d-secondary">
                <span>Khám phá kiến trúc</span>
              </a>
            </div>
          </div>

          {/* Đã xóa layer-front ("Gợi ý bổ sung thông minh") */}
          <div className="hero-3d-stage">
            <div className="floating-cube-scene">
              <div className="glass-layer layer-back">
                <div className="layer-header">
                  <Database size={16} />
                  <span>SQL Server • LibraryAnalyticsDB</span>
                </div>

                <div className="code-lines">
                  <span>SELECT TOP 10 TenSach, COUNT(*)</span>
                  <span>FROM MuonTra JOIN Sach...</span>
                </div>
              </div>

              <div className="glass-layer layer-mid">
                <div className="layer-header">
                  <Server size={16} />
                  <span>Docker + Metabase BI Engine</span>
                </div>

                <div className="mini-bars">
                  <div style={{ height: '45%' }} />
                  <div style={{ height: '80%' }} />
                  <div style={{ height: '60%' }} />
                  <div style={{ height: '95%' }} />
                  <div style={{ height: '70%' }} />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Dải thông số động */}
        <section className="stats-ribbon">
          {highlights.map((item, idx) => (
            <TiltCard key={idx} className="stat-box">
              <strong className="stat-num">{item.number}</strong>
              <span className="stat-label">{item.label}</span>
            </TiltCard>
          ))}
        </section>

        <section id="architecture" className="tech-section">
          <div className="section-heading">
            <h2>Hệ sinh thái Công nghệ & Kiến trúc</h2>
            <p>
              Kết hợp xử lý dữ liệu quan hệ, trực quan hóa BI, quản trị nghiệp vụ và triển khai đám mây
            </p>
          </div>

          <div className="tech-grid">
            {techStack.map((tech, idx) => {
              const Icon = tech.icon;

              return (
                <TiltCard key={idx} className="tech-card">
                  <div className="tech-icon-wrap" style={{ '--accent': tech.color }}>
                    <Icon size={24} />
                  </div>

                  <span className="tech-role">{tech.role}</span>
                  <h3>{tech.name}</h3>
                  <p>{tech.desc}</p>
                </TiltCard>
              );
            })}
          </div>
        </section>

        <section className="value-section">
          <div className="value-glass-panel">
            <div className="value-left">
              <h2>Từ Dữ Liệu Thô Đến Quyết Định Quản Trị</h2>

              <p>
                Hỗ trợ theo dõi dữ liệu trực tuyến, quản lý nghiệp vụ thư viện và ra quyết định bổ sung tài nguyên
                dựa trên số liệu thực tế.
              </p>

              <ul className="value-list">
                <li>
                  <CheckCircle2 size={18} />
                  <span>Theo dõi các chỉ số KPI tổng quan và biến động mượn trả theo thời gian.</span>
                </li>

                <li>
                  <CheckCircle2 size={18} />
                  <span>Phân tích cơ cấu nhu cầu theo thể loại và xếp hạng đầu sách được quan tâm.</span>
                </li>

                <li>
                  <CheckCircle2 size={18} />
                  <span>Tính điểm ưu tiên bổ sung sách kèm cảnh báo trực quan và hỗ trợ tra cứu AI.</span>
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
    </>
  );
}