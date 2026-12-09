import React, { useRef, useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';

import '../styles/home.css';
import uthImg from '../assets/uth.png';

import Header from '../components/Header.jsx';
import Sidebar from '../components/Sidebar.jsx';
import Overview from '../components/Overview.jsx';
import Borrowing from '../components/Borrowing.jsx';
import DemandAnalysis from '../components/DemandAnalysis.jsx';
import Acquisition from '../components/Acquisition.jsx';
import LogDetails from '../components/LogDetails.jsx';
import ChatWidget from '../components/ChatWidget.jsx';

export default function Home({ onLogout }) {
  const dashboardRef = useRef(null);
  const homeSectionRef = useRef(null);
  const location = useLocation();
  const contentRef = useRef(null);
  const [activeSection, setActiveSection] = useState('home');
  const [heroFade, setHeroFade] = useState(1);

  useEffect(() => {
    if (location.pathname === '/') return;

    requestAnimationFrame(() => {
      if (contentRef.current) {
        contentRef.current.scrollTop = 0;
        contentRef.current.scrollLeft = 0;
      }

      dashboardRef.current?.scrollIntoView({
        behavior: 'instant',
        block: 'start',
      });
    });
  }, [location.pathname]);

  useEffect(() => {
    if (location.pathname !== '/') {
      setActiveSection('dashboard');
    } else if (location.hash === '#dashboard') {
      setActiveSection('dashboard');
    } else {
      setActiveSection('home');
    }
  }, [location.pathname, location.hash]);

  useEffect(() => {
    if (location.pathname === '/' && !location.hash) {
      requestAnimationFrame(() => {
        window.scrollTo({
          top: 0,
          behavior: 'smooth',
        });
      });
    }
  }, [location.pathname, location.hash]);

  useEffect(() => {
    if (location.hash === '#dashboard') {
      requestAnimationFrame(() => {
        dashboardRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    }
  }, [location]);

  useEffect(() => {
    const handleScroll = () => {
      const sectionEl = homeSectionRef.current;
      const sectionHeight = sectionEl ? sectionEl.offsetHeight : 520;
      const fadeRange = Math.max(220, sectionHeight * 0.75);
      const progress = Math.min(1, Math.max(0, window.scrollY / fadeRange));
      setHeroFade(Number((1 - progress * 0.88).toFixed(3)));

      if (location.pathname !== '/') {
        setActiveSection('dashboard');
        return;
      }

      if (!dashboardRef.current) return;

      const dashboardTop = dashboardRef.current.getBoundingClientRect().top;

      if (dashboardTop <= window.innerHeight * 0.35) {
        setActiveSection('dashboard');
      } else {
        setActiveSection('home');
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [location.pathname]);

  const renderDashboard = () => {
    switch (location.pathname) {
      case '/overview':
        return <Overview />;

      case '/borrowing':
        return <Borrowing />;

      case '/electronic-access':
        return <ElectronicAccess />;

      case '/demand-analysis':
        return <DemandAnalysis />;

      case '/acquisition':
        return <Acquisition />;

      case '/log-details':
        return <LogDetails />;

      default:
        return <Overview />;
    }
  };

  return (
    <div className="home-main-layout">
      <div className="home-orbs-container">
        <div className="home-orb orb-alpha" />
        <div className="home-orb orb-beta" />
        <div className="home-orb orb-gamma" />
      </div>

      {/* 1. HEADER */}
      <div className="home-header">
        <Header activeSection={activeSection} onLogout={onLogout} />
      </div>

      {/* 2. HOME CONTENT */}
      <div className="home-content" ref={homeSectionRef}>
        <div
          className="home-campus-backdrop"
          style={{
            opacity: heroFade,
            transform: `scale(${1 + (1 - heroFade) * 0.05})`,
          }}
        >
          <img
            src={uthImg}
            alt="Trường Đại học Giao thông vận tải TP. Hồ Chí Minh (UTH)"
          />
          <div className="home-campus-scrim" />
        </div>

        <section className="home-text">
          <div className="home-main-text">
            <span className="home-campus-pill">
              UTH • Trung tâm Thông tin – Thư viện
            </span>

            <h1>
              <span className="home-gradient-text">
                Nền Tảng Phân Tích Dữ Liệu Và Quản Lý Thư Viện Thông Minh
              </span>
            </h1>

            <p>
              Số hóa nghiệp vụ mượn trả, quản lý kho sách – độc giả và trực quan hóa dữ liệu thư viện UTH, tích hợp gợi ý bổ sung tài liệu và hỏi đáp AI thông minh
            </p>
          </div>
        </section>
      </div>

      {/* 3. DASHBOARD */}
      <div className="home-dashboard" id="dashboard" ref={dashboardRef}>
        <aside className="dashboard-sidebar">
          <Sidebar activeSection={activeSection} />
        </aside>

        <main className="dashboard-content" ref={contentRef}>
          {renderDashboard()}
        </main>
      </div>
      <ChatWidget />
    </div>
  );
}