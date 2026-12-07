import React, { useEffect, useMemo, useRef, useState } from 'react';
import logoUlm from '../assets/Logo-ULM.svg';
import '../styles/ReaderPortal.css';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TRIMMED_API_URL = String(RAW_API_URL).trim().replace(/\/+$/, '');
const API_URL = TRIMMED_API_URL.endsWith('/api')
  ? TRIMMED_API_URL
  : `${TRIMMED_API_URL}/api`;

const SESSION_KEY = 'library_reader_session_v1';
const READER_TAB_KEY = 'library_reader_active_tab_v1';
const VALID_READER_TABS = new Set(['profile', 'books', 'loans', 'online']);

// Đổi số giờ cần bù nếu backend/DB trả mốc thời gian lệch giờ cố định (VD: -6 hoặc +7)
const TIME_OFFSET_HOURS = 0;

const QUICK_BOT_PROMPTS = [
  'Quy định mượn & gia hạn sách',
  'Cách nhận sách đặt online',
  'Kiểm tra phiếu đang mượn',
];

const getSeenMsgKey = (maDocGia) =>
  `library_reader_seen_msg_id_${String(maDocGia || '').trim().toUpperCase()}`;

const parseDateSafe = (val) => {
  if (!val) return null;
  const raw = String(val).trim();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + TIME_OFFSET_HOURS * 60 * 60 * 1000);
};

const formatDateTime = (val) => {
  if (!val) return '';
  const d = parseDateSafe(val);
  if (!d) return String(val);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

const formatDate = (val) => {
  if (!val) return '-';
  const d = parseDateSafe(val);
  if (!d) return String(val).slice(0, 10);
  return d.toLocaleDateString('vi-VN');
};

export default function ReaderPortal() {
  const [session, setSession] = useState(() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  // Form đăng nhập độc giả
  const [loginEmail, setLoginEmail] = useState('');
  const [loginCode, setLoginCode] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Dữ liệu cổng độc giả (giữ nguyên tab khi F5)
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const saved = sessionStorage.getItem(READER_TAB_KEY);
      return saved && VALID_READER_TABS.has(saved) ? saved : 'books';
    } catch {
      return 'books';
    }
  });
  const [readerInfo, setReaderInfo] = useState(session);
  const [hasOverdue, setHasOverdue] = useState(false);
  const [books, setBooks] = useState([]);
  const [loans, setLoans] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [bookSearch, setBookSearch] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Form mượn sách online
  const [reqBookCode, setReqBookCode] = useState('');
  const [reqNote, setReqNote] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);

  // Số ngày gia hạn (1 - 30 ngày)
  const [extendDays, setExtendDays] = useState({});

  // Tin nhắn 2 chiều giữa Độc giả và Quản lý (mặc định ẩn, bấm nút mới mở)
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [lastSeenMsgId, setLastSeenMsgId] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  // Chatbot hỗ trợ độc giả
  const [botOpen, setBotOpen] = useState(false);
  const [botInput, setBotInput] = useState('');
  const [botSending, setBotSending] = useState(false);
  const [botMessages, setBotMessages] = useState([
    {
      id: 'welcome',
      role: 'bot',
      text: 'Xin chào! Mình là trợ lý ảo thư viện. Bạn có thể hỏi về sách đang rỗi, gia hạn phiếu, nhận sách online hoặc bấm "Nhắn tin" để trao đổi trực tiếp với thủ thư.',
    },
  ]);

  const chatSectionRef = useRef(null);
  const chatBoxRef = useRef(null);
  const chatInputRef = useRef(null);
  const botBoxRef = useRef(null);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;

  useEffect(() => {
    try {
      sessionStorage.setItem(READER_TAB_KEY, activeTab);
    } catch {
      // Bỏ qua lỗi lưu trữ trình duyệt nếu có
    }
  }, [activeTab]);

  useEffect(() => {
    const code = session?.MaDocGia || readerInfo?.MaDocGia;
    if (!code) {
      setLastSeenMsgId(0);
      return;
    }
    try {
      const savedId = Number(localStorage.getItem(getSeenMsgKey(code)) || 0);
      setLastSeenMsgId(Number.isFinite(savedId) ? savedId : 0);
    } catch {
      setLastSeenMsgId(0);
    }
  }, [session?.MaDocGia, readerInfo?.MaDocGia]);

  const markMessagesAsSeen = (maDocGia, msgList) => {
    const maxId = (msgList || []).reduce(
      (acc, m) => Math.max(acc, Number(m.Id || 0)),
      0
    );
    setLastSeenMsgId((prev) => {
      const next = Math.max(prev, maxId);
      if (maDocGia) {
        try {
          localStorage.setItem(getSeenMsgKey(maDocGia), String(next));
        } catch {
          // Bỏ qua lỗi lưu trữ trình duyệt nếu có
        }
      }
      return next;
    });
  };

  const unreadFromAdminOrSystem = useMemo(() => {
    return messages.filter(
      (m) => m.NguoiGui !== 'READER' && Number(m.Id || 0) > lastSeenMsgId
    );
  }, [messages, lastSeenMsgId]);

  const latestAlertItem = useMemo(() => {
    if (unreadFromAdminOrSystem.length > 0) {
      return unreadFromAdminOrSystem[unreadFromAdminOrSystem.length - 1];
    }
    const nonReader = messages.filter((m) => m.NguoiGui !== 'READER');
    return nonReader.length > 0 ? nonReader[nonReader.length - 1] : null;
  }, [messages, unreadFromAdminOrSystem]);

  useEffect(() => {
    if (chatOpen && chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
    }
  }, [messages, chatOpen]);

  useEffect(() => {
    if (botOpen && botBoxRef.current) {
      botBoxRef.current.scrollTop = botBoxRef.current.scrollHeight;
    }
  }, [botMessages, botOpen]);

  const sendAdminNotification = async (payload) => {
    try {
      await fetch(`${API_URL}/reader-portal/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      // Không làm gián đoạn thao tác chính nếu gửi thông báo phụ gặp lỗi
    }
  };

  const fetchMessages = async (maDocGia) => {
    if (!maDocGia) return;
    try {
      const res = await fetch(
        `${API_URL}/reader-portal/messages/${encodeURIComponent(maDocGia)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data.messages) ? data.messages : [];
      setMessages(list);
      if (chatOpenRef.current) {
        markMessagesAsSeen(maDocGia, list);
      }
    } catch {
      // Bỏ qua lỗi mạng tạm thời khi polling tin nhắn
    }
  };

  const fetchPortalData = async (maDocGia) => {
    setLoadingData(true);
    try {
      const [ovRes, bkRes] = await Promise.all([
        fetch(`${API_URL}/reader-portal/overview/${encodeURIComponent(maDocGia)}`),
        fetch(`${API_URL}/sach`),
      ]);

      const ovData = await ovRes.json();
      if (!ovRes.ok) throw new Error(ovData.message || 'Không tải được dữ liệu độc giả.');

      setReaderInfo(ovData.reader);
      setHasOverdue(Boolean(ovData.hasOverdue));
      setLoans(Array.isArray(ovData.loans) ? ovData.loans : []);
      setReservations(Array.isArray(ovData.reservations) ? ovData.reservations : []);

      if (bkRes.ok) {
        const bkData = await bkRes.json();
        const list = Array.isArray(bkData) ? bkData : bkData.items || bkData.books || [];
        setBooks(list);
      }

      await fetchMessages(maDocGia);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (!session?.MaDocGia) return;
    fetchPortalData(session.MaDocGia);
    const chatTimer = setInterval(() => {
      fetchMessages(session.MaDocGia);
    }, 5000);
    return () => clearInterval(chatTimer);
  }, [session?.MaDocGia]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch(`${API_URL}/reader-portal/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim(),
          maDocGia: loginCode.trim().toUpperCase(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Đăng nhập thất bại.');

      localStorage.setItem(SESSION_KEY, JSON.stringify(data.reader));
      setSession(data.reader);
      setReaderInfo(data.reader);
      setFeedback({ type: '', text: '' });
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
    setReaderInfo(null);
    setLoans([]);
    setReservations([]);
    setMessages([]);
    setChatOpen(false);
    setBotOpen(false);
    setFeedback({ type: '', text: '' });
  };

  const handleToggleChat = () => {
    const nextOpen = !chatOpen;
    setChatOpen(nextOpen);
    if (nextOpen) {
      markMessagesAsSeen(readerInfo?.MaDocGia, messages);
      setTimeout(() => {
        chatSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        chatInputRef.current?.focus();
      }, 150);
    }
  };

  const buildLocalBotReply = (question) => {
    const q = question.toLowerCase();
    const activeLoanCount = loans.filter((l) => l.TrangThai !== 'Đã trả').length;
    const readyCount = reservations.filter((r) => r.TrangThai === 'Sẵn sàng nhận').length;

    if (q.includes('gia hạn') || q.includes('mượn')) {
      return `Mỗi phiếu đang mượn có thể gia hạn thêm 7, 14 hoặc 30 ngày (tối đa 1 lần/phiếu) tại tab "3. Sách đã & đang mượn". Hiện bạn có ${activeLoanCount} phiếu chưa trả và ${availableBooks.length} đầu sách đang rỗi.`;
    }
    if (q.includes('nhận') || q.includes('online') || q.includes('đặt')) {
      return `Khi phiếu ở tab "4. Mượn sách online" chuyển sang "Sẵn sàng nhận", bạn bấm "Xác nhận đã nhận sách" để tạo phiếu mượn tự động. Hiện bạn có ${readyCount} phiếu sẵn sàng nhận.`;
    }
    if (q.includes('phiếu') || q.includes('quá hạn')) {
      return hasOverdue
        ? 'Tài khoản của bạn đang có phiếu quá hạn. Vui lòng trả sách sớm hoặc bấm "Nhắn tin" để trao đổi trực tiếp với quản lý.'
        : `Bạn hiện có ${loans.length} phiếu mượn (${activeLoanCount} phiếu chưa trả) và không có phiếu quá hạn.`;
    }
    return `Bạn hiện có ${availableBooks.length} đầu sách đang rỗi và ${reservations.length} phiếu đặt online. Nếu cần hỗ trợ cụ thể, hãy bấm "Nhắn tin" để gửi tin trực tiếp tới quản lý thư viện nhé.`;
  };

  const handleAskBot = async (presetText) => {
    const text = String(presetText ?? botInput).trim();
    if (!text || botSending) return;
    setBotSending(true);
    if (presetText === undefined) setBotInput('');

    setBotMessages((prev) => [
      ...prev,
      { id: `${Date.now()}-u`, role: 'user', text },
    ]);

    try {
      const res = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          maDocGia: readerInfo?.MaDocGia || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      const reply =
        res.ok && (data.reply || data.message || data.answer)
          ? String(data.reply || data.message || data.answer)
          : buildLocalBotReply(text);

      setBotMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-b`, role: 'bot', text: reply },
      ]);
    } catch {
      setBotMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-b`,
          role: 'bot',
          text: buildLocalBotReply(text),
        },
      ]);
    } finally {
      setBotSending(false);
    }
  };

  const availableBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    return books.filter((b) => {
      const qty = Number(b.SoBanHienCo ?? 0);
      if (qty <= 0) return false;
      if (!q) return true;
      return (
        String(b.MaSach || '').toLowerCase().includes(q) ||
        String(b.TenSach || '').toLowerCase().includes(q) ||
        String(b.TacGia || '').toLowerCase().includes(q) ||
        String(b.TheLoai || '').toLowerCase().includes(q)
      );
    });
  }, [books, bookSearch]);

  const handleSelectBookToBorrow = (maSach) => {
    setReqBookCode(maSach);
    setActiveTab('online');
    setFeedback({ type: '', text: '' });
  };

  const handleCreateOnlineRequest = async (e) => {
    e.preventDefault();
    if (!readerInfo?.MaDocGia) return;
    const cleanBookId = reqBookCode.trim().toUpperCase();
    setSubmittingReq(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${API_URL}/dat-truoc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maSach: cleanBookId,
          maDocGia: readerInfo.MaDocGia,
          ghiChu: reqNote.trim() || 'Mượn sách online từ cổng độc giả',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Gửi yêu cầu mượn online thất bại.');

      const createdId = data.item?.MaDatTruoc || data.MaDatTruoc || '';
      await sendAdminNotification({
        loaiSuKien: 'MUON_ONLINE',
        maDocGia: readerInfo.MaDocGia,
        maSach: cleanBookId,
        maThamChieu: createdId,
        noiDung: `Độc giả ${readerInfo.HoTen || readerInfo.MaDocGia} (${readerInfo.MaDocGia}) yêu cầu mượn online sách ${cleanBookId}.`,
      });

      setReqBookCode('');
      setReqNote('');
      setFeedback({
        type: 'success',
        text: data.message || 'Đã gửi yêu cầu mượn online, vui lòng chờ quản lý duyệt.',
      });
      await fetchPortalData(readerInfo.MaDocGia);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleConfirmPickup = async (maDatTruoc) => {
    if (!readerInfo?.MaDocGia) return;
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(
        `${API_URL}/reader-portal/confirm-pickup/${encodeURIComponent(maDatTruoc)}`,
        { method: 'PUT' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Xác nhận nhận sách thất bại.');

      await sendAdminNotification({
        loaiSuKien: 'XAC_NHAN_NHAN',
        maDocGia: readerInfo.MaDocGia,
        maThamChieu: data.maMuon || maDatTruoc,
        noiDung: `Độc giả ${readerInfo.HoTen || readerInfo.MaDocGia} (${readerInfo.MaDocGia}) đã xác nhận nhận sách (Phiếu ${maDatTruoc}).`,
      });

      setFeedback({ type: 'success', text: data.message });
      await fetchPortalData(readerInfo.MaDocGia);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleExtendLoan = async (loan) => {
    const maMuon = loan.MaMuon;
    const days = Number(extendDays[maMuon] ?? 14);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(
        `${API_URL}/muon-tra/${encodeURIComponent(maMuon)}/gia-han`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ soNgayGiaHan: days }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.message || 'Gia hạn thất bại.');

      await sendAdminNotification({
        loaiSuKien: 'GIA_HAN',
        maDocGia: readerInfo.MaDocGia,
        maSach: loan.MaSach,
        maThamChieu: maMuon,
        noiDung: `Độc giả ${readerInfo.HoTen || readerInfo.MaDocGia} (${readerInfo.MaDocGia}) vừa gia hạn phiếu ${maMuon} (+${days} ngày).`,
      });

      setFeedback({ type: 'success', text: data.message });
      await fetchPortalData(readerInfo.MaDocGia);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleSendChat = async (e) => {
    e.preventDefault();
    if (!readerInfo?.MaDocGia || !chatInput.trim()) return;
    setSendingChat(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${API_URL}/reader-portal/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maDocGia: readerInfo.MaDocGia,
          nguoiGui: 'READER',
          noiDung: chatInput.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Gửi tin nhắn thất bại (HTTP ${res.status}).`);
      }

      setChatInput('');
      setFeedback({ type: 'success', text: 'Đã gửi tin nhắn tới quản lý thư viện.' });
      await fetchMessages(readerInfo.MaDocGia);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSendingChat(false);
    }
  };

  // Màn hình đăng nhập độc giả khi chưa đăng nhập
  if (!session) {
    return (
      <div className="reader-login-wrap">
        <form className="reader-login-card" onSubmit={handleLogin}>
          <div className="reader-brand-row" style={{ alignItems: 'center' }}>
            <div className="reader-logo-box">
              <img src={logoUlm} alt="Logo ULM" className="reader-logo-img" />
            </div>
            <div>
              <div className="reader-brand" style={{ marginBottom: 2 }}>
                CỔNG THÔNG TIN ĐỘC GIẢ
              </div>
              <h2 style={{ margin: 0 }}>Đăng nhập tài khoản độc giả</h2>
            </div>
          </div>
          <p className="reader-desc" style={{ marginTop: 0 }}>
            Trang web hỗ trợ độc giả tra cứu đầu sách đang rỗi, đặt mượn sách online, xác nhận nhận
            sách, gia hạn phiếu mượn và nhắn tin trực tiếp với thủ thư. Nhập Email đã đăng ký và Mã
            độc giả để bắt đầu.
          </p>

          {authError && <div className="reader-alert reader-alert--error">{authError}</div>}

          <label className="reader-label">
            Email đã đăng ký
            <input
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="VD: sv@uth.edu.vn"
              className="reader-input"
            />
          </label>

          <label className="reader-label">
            Mã độc giả
            <input
              type="text"
              required
              value={loginCode}
              onChange={(e) => setLoginCode(e.target.value)}
              placeholder="VD: DG0001"
              className="reader-input"
            />
          </label>

          <button type="submit" disabled={authLoading} className="reader-btn-primary reader-btn-full">
            {authLoading ? 'Đang kiểm tra...' : 'Đăng nhập vào trang độc giả'}
          </button>
        </form>
      </div>
    );
  }

  const unreadCount = unreadFromAdminOrSystem.length;

  return (
    <div className="reader-page">
      <header className="reader-topbar">
        <div className="reader-brand-row">
          <div className="reader-logo-box">
            <img src={logoUlm} alt="Logo ULM" className="reader-logo-img" />
          </div>
          <div>
            <div className="reader-brand">CỔNG ĐỘC GIẢ THƯ VIỆN • ULM</div>
            <h1 className="reader-welcome">
              Xin chào, {readerInfo?.HoTen || readerInfo?.MaDocGia} ({readerInfo?.MaDocGia})
            </h1>
            <p className="reader-desc">
              Cổng dịch vụ trực tuyến dành cho độc giả: tra cứu sách đang rỗi, đăng ký mượn sách
              online, xác nhận nhận sách, theo dõi &amp; gia hạn phiếu mượn, và trao đổi trực tiếp với
              quản lý thư viện.
            </p>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              onClick={handleToggleChat}
              aria-expanded={chatOpen}
              className="reader-btn-primary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
              }}
            >
              <span>{chatOpen ? 'Đóng khung nhắn tin' : 'Nhắn tin'}</span>
              {unreadCount > 0 && (
                <span
                  style={{
                    background: '#dc2626',
                    color: '#ffffff',
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: 999,
                    lineHeight: 1.2,
                  }}
                >
                  {unreadCount} mới
                </span>
              )}
            </button>
            <button type="button" onClick={handleLogout} className="reader-btn-outline">
              Đăng xuất
            </button>
          </div>

          {latestAlertItem && (
            <button
              type="button"
              onClick={() => {
                if (!chatOpen) {
                  setChatOpen(true);
                  markMessagesAsSeen(readerInfo?.MaDocGia, messages);
                }
                setTimeout(() => {
                  chatSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  chatInputRef.current?.focus();
                }, 150);
              }}
              style={{
                background: unreadCount > 0 ? '#fef2f2' : '#f0fdfa',
                border: `1px solid ${unreadCount > 0 ? '#fecaca' : '#99f6e4'}`,
                color: unreadCount > 0 ? '#991b1b' : '#0f766e',
                borderRadius: 8,
                padding: '4px 10px',
                fontSize: 12,
                maxWidth: 340,
                textAlign: 'left',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={latestAlertItem.NoiDung}
            >
              {unreadCount > 0 ? '● Thông báo mới: ' : 'Thông báo: '}
              {latestAlertItem.NoiDung}
            </button>
          )}
        </div>
      </header>

      {hasOverdue && (
        <div className="reader-alert reader-alert--warn">
          Bạn hiện có phiếu mượn quá hạn chưa trả. Vui lòng trả sách sớm để tránh bị hạn chế mượn mới.
        </div>
      )}

      {feedback.text && (
        <div
          className={`reader-alert ${
            feedback.type === 'error' ? 'reader-alert--error' : 'reader-alert--success'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <nav className="reader-tabs">
        <button
          type="button"
          className={`reader-tab ${activeTab === 'profile' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('profile')}
        >
          1. Thông tin độc giả
        </button>
        <button
          type="button"
          className={`reader-tab ${activeTab === 'books' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('books')}
        >
          2. Sách đang rỗi ({availableBooks.length})
        </button>
        <button
          type="button"
          className={`reader-tab ${activeTab === 'loans' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('loans')}
        >
          3. Sách đã &amp; đang mượn ({loans.length})
        </button>
        <button
          type="button"
          className={`reader-tab ${activeTab === 'online' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('online')}
        >
          4. Mượn sách online ({reservations.length})
        </button>
      </nav>

      {loadingData ? (
        <p className="reader-muted">Đang tải dữ liệu...</p>
      ) : (
        <section className="reader-panel">
          {activeTab === 'profile' && (
            <div className="reader-profile-grid">
              <div className="reader-profile-card">
                <span className="reader-profile-label">Mã độc giả</span>
                <span className="reader-profile-value">{readerInfo?.MaDocGia}</span>
              </div>
              <div className="reader-profile-card">
                <span className="reader-profile-label">Họ tên</span>
                <span className="reader-profile-value">{readerInfo?.HoTen || 'Chưa cập nhật'}</span>
              </div>
              <div className="reader-profile-card">
                <span className="reader-profile-label">Mã SV / NV</span>
                <span className="reader-profile-value">{readerInfo?.MaSV_NV || '-'}</span>
              </div>
              <div className="reader-profile-card">
                <span className="reader-profile-label">Loại độc giả</span>
                <span className="reader-profile-value">{readerInfo?.LoaiDocGia || '-'}</span>
              </div>
              <div className="reader-profile-card">
                <span className="reader-profile-label">Email</span>
                <span className="reader-profile-value">{readerInfo?.Email || '-'}</span>
              </div>
              <div className="reader-profile-card">
                <span className="reader-profile-label">Số điện thoại</span>
                <span className="reader-profile-value">{readerInfo?.SoDienThoai || '-'}</span>
              </div>
              <div className="reader-profile-card">
                <span className="reader-profile-label">Ngày đăng ký</span>
                <span className="reader-profile-value">{formatDate(readerInfo?.NgayDangKy)}</span>
              </div>
            </div>
          )}

          {activeTab === 'books' && (
            <div>
              <div className="reader-toolbar">
                <input
                  type="text"
                  value={bookSearch}
                  onChange={(e) => setBookSearch(e.target.value)}
                  placeholder="Tìm theo mã sách, tên sách, tác giả, thể loại..."
                  className="reader-input"
                />
              </div>
              <div className="reader-table-wrap">
                <table className="reader-table">
                  <thead>
                    <tr>
                      <th>Mã sách</th>
                      <th>Tên sách</th>
                      <th>Tác giả</th>
                      <th>Thể loại</th>
                      <th>Số bản rỗi</th>
                      <th>Mượn online</th>
                    </tr>
                  </thead>
                  <tbody>
                    {availableBooks.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="reader-empty">Không có đầu sách đang rỗi phù hợp.</td>
                      </tr>
                    ) : (
                      availableBooks.map((b) => (
                        <tr key={b.MaSach}>
                          <td><strong>{b.MaSach}</strong></td>
                          <td>{b.TenSach}</td>
                          <td>{b.TacGia || '-'}</td>
                          <td>{b.TheLoai || '-'}</td>
                          <td><strong>{b.SoBanHienCo}</strong></td>
                          <td>
                            <button
                              type="button"
                              onClick={() => handleSelectBookToBorrow(b.MaSach)}
                              className="reader-btn-primary"
                            >
                              Mượn online
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'loans' && (
            <div className="reader-table-wrap">
              <table className="reader-table">
                <thead>
                  <tr>
                    <th>Mã phiếu</th>
                    <th>Mã sách</th>
                    <th>Tên sách</th>
                    <th>Ngày mượn</th>
                    <th>Hạn / Ngày trả</th>
                    <th>Trạng thái</th>
                    <th>Gia hạn</th>
                  </tr>
                </thead>
                <tbody>
                  {loans.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="reader-empty">Bạn chưa có phiếu mượn nào.</td>
                    </tr>
                  ) : (
                    loans.map((l) => {
                      const canExtend =
                        l.TrangThai !== 'Đã trả' && Number(l.SoLanGiaHan || 0) < 1;
                      return (
                        <tr key={l.MaMuon}>
                          <td><strong>{l.MaMuon}</strong></td>
                          <td>{l.MaSach}</td>
                          <td>{l.TenSach}</td>
                          <td>{formatDate(l.NgayMuon)}</td>
                          <td>{formatDate(l.NgayTra)}</td>
                          <td>{l.TrangThai}</td>
                          <td>
                            {canExtend ? (
                              <div className="reader-inline-actions">
                                <select
                                  value={extendDays[l.MaMuon] ?? 14}
                                  onChange={(e) =>
                                    setExtendDays((prev) => ({
                                      ...prev,
                                      [l.MaMuon]: Number(e.target.value),
                                    }))
                                  }
                                  className="reader-select"
                                >
                                  <option value={7}>+7 ngày</option>
                                  <option value={14}>+14 ngày</option>
                                  <option value={30}>+30 ngày</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => handleExtendLoan(l)}
                                  className="reader-btn-primary"
                                >
                                  Gia hạn
                                </button>
                              </div>
                            ) : (
                              <span className="reader-muted">
                                {l.TrangThai === 'Đã trả' ? 'Đã trả' : 'Đã gia hạn'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'online' && (
            <div>
              <form onSubmit={handleCreateOnlineRequest} className="reader-borrow-form">
                <input
                  type="text"
                  required
                  value={reqBookCode}
                  onChange={(e) => setReqBookCode(e.target.value)}
                  placeholder="Nhập mã sách muốn mượn (VD: S0001)"
                  className="reader-input"
                />
                <input
                  type="text"
                  value={reqNote}
                  onChange={(e) => setReqNote(e.target.value)}
                  placeholder="Ghi chú (VD: Chiều mai lên nhận sách)"
                  className="reader-input"
                />
                <button type="submit" disabled={submittingReq} className="reader-btn-primary">
                  {submittingReq ? 'Đang gửi...' : 'Gửi yêu cầu mượn online'}
                </button>
              </form>

              <div className="reader-table-wrap">
                <table className="reader-table">
                  <thead>
                    <tr>
                      <th>Mã phiếu</th>
                      <th>Sách</th>
                      <th>Ngày đặt</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reservations.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="reader-empty">Chưa có yêu cầu mượn online nào.</td>
                      </tr>
                    ) : (
                      reservations.map((r) => (
                        <tr key={r.MaDatTruoc}>
                          <td><strong>{r.MaDatTruoc}</strong></td>
                          <td>{r.TenSach} ({r.MaSach})</td>
                          <td>{formatDate(r.NgayDat)}</td>
                          <td><strong>{r.TrangThai}</strong></td>
                          <td>
                            {r.TrangThai === 'Sẵn sàng nhận' ? (
                              <button
                                type="button"
                                onClick={() => handleConfirmPickup(r.MaDatTruoc)}
                                className="reader-btn-primary"
                              >
                                Xác nhận đã nhận sách
                              </button>
                            ) : (
                              <span className="reader-muted">{r.GhiChu || '-'}</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {chatOpen && (
        <section className="reader-panel" ref={chatSectionRef} style={{ marginTop: 16 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <div style={{ fontWeight: 700 }}>
              Trao đổi trực tiếp với Quản lý thư viện
            </div>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="reader-btn-outline"
              style={{ padding: '4px 10px', fontSize: 12 }}
            >
              Thu gọn
            </button>
          </div>

          <div
            ref={chatBoxRef}
            style={{
              maxHeight: 240,
              overflowY: 'auto',
              border: '1px solid #e2e8f0',
              borderRadius: 10,
              padding: 10,
              marginBottom: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              background: '#f8fafc',
            }}
          >
            {messages.length === 0 ? (
              <div className="reader-muted">
                Chưa có tin nhắn nào. Bạn có thể gửi tin nhắn cho quản lý bên dưới.
              </div>
            ) : (
              messages.map((m) =>
                m.NguoiGui === 'SYSTEM' ? (
                  <div
                    key={m.Id}
                    style={{
                      alignSelf: 'center',
                      background: '#ecfdf5',
                      color: '#065f46',
                      border: '1px solid #a7f3d0',
                      padding: '6px 12px',
                      borderRadius: 999,
                      fontSize: 12,
                      textAlign: 'center',
                      maxWidth: '92%',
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
                    style={{
                      alignSelf: m.NguoiGui === 'READER' ? 'flex-end' : 'flex-start',
                      background: m.NguoiGui === 'READER' ? '#085750' : '#ffffff',
                      color: m.NguoiGui === 'READER' ? '#ffffff' : '#0f172a',
                      border: m.NguoiGui === 'READER' ? 'none' : '1px solid #cbd5e1',
                      padding: '8px 12px',
                      borderRadius: 10,
                      fontSize: 13.5,
                      maxWidth: '82%',
                    }}
                  >
                    <div>
                      <strong>{m.NguoiGui === 'READER' ? 'Bạn' : 'Quản lý'}:</strong>{' '}
                      {m.NoiDung}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        opacity: 0.78,
                        marginTop: 3,
                        textAlign: m.NguoiGui === 'READER' ? 'right' : 'left',
                      }}
                    >
                      {formatDateTime(m.NgayGui)}
                    </div>
                  </div>
                )
              )
            )}
          </div>

          <form onSubmit={handleSendChat} style={{ display: 'flex', gap: 8 }}>
            <input
              ref={chatInputRef}
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Nhập tin nhắn gửi tới quản lý..."
              className="reader-input"
              style={{ flex: 1 }}
            />
            <button type="submit" disabled={sendingChat} className="reader-btn-primary">
              {sendingChat ? 'Đang gửi...' : 'Gửi tin nhắn'}
            </button>
          </form>
        </section>
      )}

      {/* Chatbot hỗ trợ độc giả */}
      {botOpen && (
        <div className="reader-bot-panel" role="dialog" aria-label="Chatbot thư viện">
          <div className="reader-bot-header">
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Trợ lý Thư viện AI</div>
              <div style={{ fontSize: 11, opacity: 0.85 }}>Hỗ trợ tra cứu &amp; thao tác nhanh</div>
            </div>
            <button
              type="button"
              onClick={() => setBotOpen(false)}
              style={{
                background: 'rgba(255,255,255,0.18)',
                color: '#ffffff',
                border: 'none',
                borderRadius: 8,
                padding: '4px 8px',
                cursor: 'pointer',
                fontWeight: 700,
              }}
            >
              ✕
            </button>
          </div>

          <div className="reader-bot-messages" ref={botBoxRef}>
            {botMessages.map((bm) => (
              <div
                key={bm.id}
                className={`reader-bot-bubble ${
                  bm.role === 'user'
                    ? 'reader-bot-bubble--user'
                    : 'reader-bot-bubble--bot'
                }`}
              >
                {bm.text}
              </div>
            ))}
          </div>

          <div className="reader-bot-quick">
            {QUICK_BOT_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                className="reader-bot-chip"
                onClick={() => handleAskBot(qp)}
              >
                {qp}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAskBot();
            }}
            style={{ display: 'flex', gap: 6, padding: 10, background: '#ffffff' }}
          >
            <input
              type="text"
              value={botInput}
              onChange={(e) => setBotInput(e.target.value)}
              placeholder="Hỏi chatbot thư viện..."
              className="reader-input"
              style={{ padding: '8px 10px', fontSize: 13 }}
            />
            <button
              type="submit"
              disabled={botSending}
              className="reader-btn-primary"
              style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}
            >
              {botSending ? '...' : 'Hỏi'}
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setBotOpen((prev) => !prev)}
        aria-expanded={botOpen}
        className="reader-bot-fab"
      >
        <span>🤖</span>
        <span>{botOpen ? 'Đóng Bot' : 'Chatbot'}</span>
      </button>
    </div>
  );
}