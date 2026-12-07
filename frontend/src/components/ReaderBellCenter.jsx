import React, { useEffect, useMemo, useRef, useState } from "react";
import "../styles/ReaderBellCenter.css";

const defaultApiBase = (() => {
  const raw = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
  const trimmed = String(raw).trim().replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
})();

// Đồng bộ với ReaderPortal.jsx nếu backend/DB trả mốc thời gian lệch giờ cố định (VD: -6 hoặc +7)
const TIME_OFFSET_HOURS = 0;

const formatDateTime = (val) => {
  if (!val) return "";
  const d = new Date(String(val).trim());
  if (Number.isNaN(d.getTime())) return String(val);
  const adjusted = new Date(d.getTime() + TIME_OFFSET_HOURS * 60 * 60 * 1000);
  return adjusted.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};

export default function ReaderBellCenter({
  apiBaseUrl = defaultApiBase,
  onJumpToReservations,
}) {
  const API_URL = apiBaseUrl;

  const [open, setOpen] = useState(false);
  const [viewMode, setViewMode] = useState("list"); // 'list' | 'chat'
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedNotif, setSelectedNotif] = useState(null);
  const [messages, setMessages] = useState([]);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [statusNotice, setStatusNotice] = useState("");

  const chatBoxRef = useRef(null);
  const replyInputRef = useRef(null);

  // Mỗi tài khoản độc giả (MaDocGia) chỉ hiện đúng 1 dòng đại diện trong danh sách
  const uniqueReaderThreads = useMemo(() => {
    const map = new Map();
    for (const row of items) {
      const code = String(row.MaDocGia || "").trim().toUpperCase();
      if (!code) continue;
      if (!map.has(code)) {
        map.set(code, row);
      }
    }
    return Array.from(map.values());
  }, [items]);

  const loadNotifications = async () => {
    try {
      const res = await fetch(`${API_URL}/reader-portal/notifications`);
      if (!res.ok) return;
      const data = await res.json();
      setItems(Array.isArray(data.items) ? data.items : []);
      setUnreadCount(Number(data.unreadCount || 0));
    } catch {
      // Bỏ qua lỗi mạng tạm thời
    }
  };

  const loadMessages = async (maDocGia) => {
    if (!maDocGia) return;
    try {
      const res = await fetch(
        `${API_URL}/reader-portal/messages/${encodeURIComponent(maDocGia)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      setMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch {
      // Bỏ qua lỗi mạng tạm thời
    }
  };

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 6000);
    return () => clearInterval(timer);
  }, [API_URL]);

  useEffect(() => {
    if (viewMode !== "chat" || !selectedNotif?.MaDocGia) return;
    loadMessages(selectedNotif.MaDocGia);
    const chatTimer = setInterval(
      () => loadMessages(selectedNotif.MaDocGia),
      4000
    );
    return () => clearInterval(chatTimer);
  }, [viewMode, selectedNotif?.MaDocGia, API_URL]);

  useEffect(() => {
    if (viewMode === "chat" && chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
    }
  }, [messages, viewMode]);

  useEffect(() => {
    if (viewMode === "chat" && replyInputRef.current) {
      replyInputRef.current.focus();
    }
  }, [viewMode, selectedNotif?.Id]);

  const handleToggleBell = async () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    setStatusNotice("");
    if (nextOpen) {
      setViewMode("list");
      await loadNotifications();
      if (unreadCount > 0) {
        try {
          await fetch(`${API_URL}/reader-portal/notifications/read-all`, {
            method: "PUT",
          });
          setUnreadCount(0);
        } catch {
          // Bỏ qua lỗi tạm thời
        }
      }
    }
  };

  const handleOpenChatWithNotif = async (notif) => {
    setSelectedNotif(notif);
    setViewMode("chat");
    setStatusNotice("");
    await loadMessages(notif.MaDocGia);
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!selectedNotif?.MaDocGia || !replyText.trim()) return;
    setSending(true);
    setStatusNotice("");
    try {
      const res = await fetch(`${API_URL}/reader-portal/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maDocGia: selectedNotif.MaDocGia,
          maSach: selectedNotif.MaSach || "",
          tenSach: selectedNotif.TenSach || "",
          nguoiGui: "ADMIN",
          noiDung: replyText.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setReplyText("");
        setStatusNotice("Đã gửi tin nhắn tới độc giả.");
        await Promise.all([
          loadMessages(selectedNotif.MaDocGia),
          loadNotifications(),
        ]);
      } else {
        setStatusNotice(data.message || "Gửi tin nhắn thất bại.");
      }
    } catch {
      setStatusNotice("Không thể kết nối tới máy chủ.");
    } finally {
      setSending(false);
    }
  };

  const getEventLabel = (loaiSuKien) => {
    if (loaiSuKien === "GIA_HAN") return "Gia hạn";
    if (loaiSuKien === "XAC_NHAN_NHAN") return "Đã nhận sách";
    if (loaiSuKien === "TIN_NHAN") return "Tin nhắn";
    return "Mượn online";
  };

  const getInitials = (name, code) => {
    const src = String(name || code || "DG").trim();
    const parts = src.split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
    }
    return src.slice(0, 2).toUpperCase();
  };

  return (
    <div className="bell-center">
      <button
        type="button"
        onClick={handleToggleBell}
        title={open ? "Đóng thông báo" : "Thông báo độc giả & nhắn tin"}
        aria-expanded={open}
        className={`bell-trigger-btn ${open ? "is-open" : ""}`}
      >
        🔔
        {unreadCount > 0 && <span className="bell-badge">{unreadCount}</span>}
      </button>

      {open && (
        <div
          className="bell-popover"
          role="dialog"
          aria-label="Thông báo độc giả"
        >
          <div className="bell-popover-header">
            {viewMode === "chat" && selectedNotif ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode("list");
                    setStatusNotice("");
                  }}
                  className="bell-back-btn"
                >
                  ← Danh sách
                </button>
                <div className="bell-popover-title">
                  {selectedNotif.TenDocGia} ({selectedNotif.MaDocGia})
                </div>
                <span style={{ width: 64 }} />
              </>
            ) : (
              <div className="bell-popover-title">Thông báo &amp; Tin nhắn</div>
            )}
          </div>

          {viewMode === "list" ? (
            <div className="bell-notif-list">
              {uniqueReaderThreads.length === 0 ? (
                <p className="bell-muted">Chưa có thông báo mới từ độc giả.</p>
              ) : (
                uniqueReaderThreads.map((n) => (
                  <div
                    key={n.MaDocGia}
                    className={`bell-thread-card ${
                      !n.DaDocAdmin ? "is-unread" : ""
                    }`}
                  >
                    <div className="bell-avatar">
                      {getInitials(n.TenDocGia, n.MaDocGia)}
                    </div>

                    <div className="bell-thread-body">
                      <div className="bell-thread-top">
                        <span className="bell-thread-name">
                          {n.TenDocGia || n.MaDocGia} ({n.MaDocGia})
                        </span>
                        <span className="bell-thread-tag">
                          {getEventLabel(n.LoaiSuKien)}
                        </span>
                      </div>
                      <div className="bell-thread-preview">{n.NoiDung}</div>
                      <div className="bell-thread-meta">
                        {formatDateTime(n.NgayTao)} • Sách:{" "}
                        {n.TenSach || n.MaSach || "-"}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenChatWithNotif(n)}
                      className="bell-msg-action-btn"
                    >
                      Nhắn tin
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="bell-chat-view">
              <div className="bell-info-card">
                <div>
                  <strong>Độc giả:</strong> {selectedNotif.TenDocGia} (
                  {selectedNotif.MaDocGia})
                </div>
                <div>
                  <strong>Email:</strong> {selectedNotif.EmailDocGia || "-"} •{" "}
                  <strong>Loại:</strong> {selectedNotif.LoaiDocGia || "-"}
                </div>
                <div>
                  <strong>Sách:</strong> {selectedNotif.TenSach || "-"}{" "}
                  {selectedNotif.MaSach ? `(${selectedNotif.MaSach})` : ""}
                </div>
                {selectedNotif.MaThamChieu && (
                  <div>
                    <strong>Mã phiếu:</strong> {selectedNotif.MaThamChieu}
                  </div>
                )}
              </div>

              {onJumpToReservations &&
                selectedNotif.LoaiSuKien === "MUON_ONLINE" && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onJumpToReservations();
                    }}
                    className="bell-jump-btn"
                  >
                    Mở tab Đặt trước để duyệt phiếu
                  </button>
                )}

              <div className="bell-chat-box" ref={chatBoxRef}>
                {messages.length === 0 ? (
                  <div className="bell-muted">
                    Chưa có tin nhắn trao đổi với độc giả này.
                  </div>
                ) : (
                  messages.map((m) =>
                    m.NguoiGui === "SYSTEM" ? (
                      <div
                        key={m.Id}
                        style={{
                          alignSelf: "center",
                          background: "#ecfdf5",
                          color: "#065f46",
                          border: "1px solid #a7f3d0",
                          padding: "6px 12px",
                          borderRadius: 999,
                          fontSize: 12,
                          textAlign: "center",
                          maxWidth: "92%",
                        }}
                      >
                        <span>{m.NoiDung}</span>
                        <span style={{ marginLeft: 8, fontSize: 11, opacity: 0.8 }}>
                          ({formatDateTime(m.NgayGui)})
                        </span>
                      </div>
                    ) : (
                      <div
                        key={m.Id}
                        className={`bell-chat-msg ${
                          m.NguoiGui === "ADMIN"
                            ? "bell-chat-msg--admin"
                            : "bell-chat-msg--reader"
                        }`}
                      >
                        <div>
                          <strong>
                            {m.NguoiGui === "ADMIN" ? "Quản lý" : "Độc giả"}:
                          </strong>{" "}
                          {m.NoiDung}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            opacity: 0.78,
                            marginTop: 3,
                            textAlign:
                              m.NguoiGui === "ADMIN" ? "right" : "left",
                          }}
                        >
                          {formatDateTime(m.NgayGui)}
                        </div>
                      </div>
                    )
                  )
                )}
              </div>

              {statusNotice && (
                <div
                  style={{
                    fontSize: 12.5,
                    color: "#085750",
                    fontWeight: 600,
                  }}
                >
                  {statusNotice}
                </div>
              )}

              <form onSubmit={handleSendReply} className="bell-chat-form">
                <input
                  ref={replyInputRef}
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Nhập tin nhắn cho độc giả..."
                  className="bell-chat-input"
                />
                <button
                  type="submit"
                  disabled={sending}
                  className="bell-chat-send"
                >
                  {sending ? "..." : "Gửi"}
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}