import React, { useState, useEffect } from "react";

import Header from "../components/Header.jsx";
import LoanManagement from "../components/LoanManagement.jsx";
import InventoryManagement from "../components/InventoryManagement.jsx";
import ReaderManagement from "../components/ReaderManagement.jsx";
import OverdueViolationsPage from "../components/OverdueViolationsPage.jsx";
import ReservationsPage from "../components/ReservationsPage.jsx";
import StocktakingDisposalPage from "../components/StocktakingDisposalPage.jsx";
import ProcurementBatchesPage from "../components/ProcurementBatchesPage.jsx";
import ReaderBellCenter from "../components/ReaderBellCenter.jsx";
import ChatWidget from "../components/ChatWidget.jsx";

import "../styles/Management.css";

const rawApi = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const trimmedApi = String(rawApi).trim().replace(/\/+$/, "");
const API_BASE_URL = trimmedApi.endsWith("/api") ? trimmedApi : `${trimmedApi}/api`;

const MANAGEMENT_TAB_KEY = "library_management_active_tab_v1";

const TABS_DATA = [
  {
    id: "muon-tra",
    shortLabel: "MƯỢN TRẢ",
    fullLabel: "QUẢN LÝ MƯỢN TRẢ",
    content: "Nội dung quản lý mượn trả sách...",
  },
  {
    id: "kho-sach",
    shortLabel: "KHO SÁCH",
    fullLabel: "QUẢN LÝ KHO SÁCH",
    content: "Nội dung quản lý kho sách...",
  },
  {
    id: "doc-gia",
    shortLabel: "ĐỘC GIẢ",
    fullLabel: "QUẢN LÝ ĐỘC GIẢ",
    content: "Nội dung quản lý độc giả...",
  },
  {
    id: "qua-han",
    shortLabel: "QUÁ HẠN",
    fullLabel: "QUÁ HẠN & VI PHẠM",
    content: "Nội dung quản lý quá hạn và xử lý vi phạm...",
  },
  {
    id: "dat-truoc",
    shortLabel: "ĐẶT TRƯỚC",
    fullLabel: "ĐẶT TRƯỚC SÁCH",
    content: "Nội dung quản lý đặt trước sách...",
  },
  {
    id: "kiem-ke",
    shortLabel: "KIỂM KÊ",
    fullLabel: "KIỂM KÊ",
    content: "Nội dung kiểm kê số sách có trong kho so với số sách thực tế...",
  },
  {
    id: "dot-nhap",
    shortLabel: "NHẬP SÁCH",
    fullLabel: "KỲ NHẬP SÁCH",
    content: "Nội dung quản lý đợt nhập bổ sung...",
  },
];

const VALID_MANAGEMENT_TABS = new Set(TABS_DATA.map((t) => t.id));

export default function LibraryManagement({ onLogout }) {
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const saved = sessionStorage.getItem(MANAGEMENT_TAB_KEY);
      return saved && VALID_MANAGEMENT_TABS.has(saved) ? saved : "muon-tra";
    } catch {
      return "muon-tra";
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(MANAGEMENT_TAB_KEY, activeTab);
    } catch {
      // Bỏ qua lỗi lưu trữ trình duyệt nếu có
    }
  }, [activeTab]);

  useEffect(() => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });
  }, []);

  return (
    <div className="management-page">
      <div className="management-orbs-container">
        <div className="management-orb management-orb-alpha" />
        <div className="management-orb management-orb-beta" />
        <div className="management-orb management-orb-gamma" />
      </div>

      <div className="management-header">
        <Header activeSection="management" onLogout={onLogout} />
      </div>

      <div className="management-content">
        <section className="management-frame">
          {/* Thanh chuông thông báo & trao đổi trực tiếp với độc giả */}
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              alignItems: "center",
              gap: 10,
              marginBottom: 10,
            }}
          >
            <ReaderBellCenter
              apiBaseUrl={API_BASE_URL}
              onJumpToReservations={() => setActiveTab("dat-truoc")}
            />
          </div>

          {/* Thanh điều hướng Tabs */}
          <div className="tabs-header" role="tablist">
            {TABS_DATA.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={isActive}
                  className={`tab-btn ${isActive ? "active" : ""}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {isActive ? tab.fullLabel : tab.shortLabel}
                </button>
              );
            })}
          </div>

          {/* Khung hiển thị nội dung tương ứng */}
          <div className="tab">
            <div className="tab-content">
              <div className="tab-panel" role="tabpanel">
                {activeTab === "muon-tra" && <LoanManagement />}

                {activeTab === "kho-sach" && (
                  <div className="inventory-scroll">
                    <InventoryManagement />
                  </div>
                )}

                {activeTab === "doc-gia" && (
                  <div>
                    <ReaderManagement />
                  </div>
                )}

                {activeTab === "qua-han" && (
                  <div>
                    <OverdueViolationsPage apiBaseUrl={API_BASE_URL} />
                  </div>
                )}

                {activeTab === "dat-truoc" && (
                  <div>
                    <ReservationsPage apiBaseUrl={API_BASE_URL} />
                  </div>
                )}

                {activeTab === "kiem-ke" && (
                  <div>
                    <StocktakingDisposalPage apiBaseUrl={API_BASE_URL} />
                  </div>
                )}

                {activeTab === "dot-nhap" && (
                  <div>
                    <ProcurementBatchesPage apiBaseUrl={API_BASE_URL} />
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
      <ChatWidget />
    </div>
  );
}