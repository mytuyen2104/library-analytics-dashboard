import React, { useEffect, useMemo, useRef, useState } from 'react';
import logoUlm from '../assets/Logo-ULM.svg';
import uthImg from '../assets/uth.png';
import '../styles/ReaderPortal.css';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TRIMMED_API_URL = String(RAW_API_URL).trim().replace(/\/+$/, '');
const API_URL = TRIMMED_API_URL.endsWith('/api')
  ? TRIMMED_API_URL
  : `${TRIMMED_API_URL}/api`;

const SESSION_KEY = 'library_reader_session_v1';
const READER_TAB_KEY = 'library_reader_active_tab_v1';
const VALID_READER_TABS = new Set(['profile', 'books', 'loans', 'online', 'rules']);

// Đổi số giờ cần bù nếu backend/DB trả mốc thời gian lệch giờ cố định (VD: -6 hoặc +7)
const TIME_OFFSET_HOURS = 0;
const FINE_PER_DAY = 1000;

const QUICK_BOT_PROMPTS = [
  'Quy định mượn & gia hạn sách',
  'Phí phạt quá hạn tính thế nào?',
  'Cách nhận sách đặt online',
];

const getSeenMsgKey = (maDocGia) =>
  `library_reader_seen_msg_id_${String(maDocGia || '').trim().toUpperCase()}`;

const readReaderSession = () => {
  try {
    localStorage.removeItem(SESSION_KEY);
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeReaderSession = (readerData) => {
  try {
    localStorage.removeItem(SESSION_KEY);
    if (readerData) {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(readerData));
    } else {
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Bỏ qua lỗi lưu trữ trình duyệt nếu có
  }
};

const parseDateSafe = (val) => {
  if (!val) return null;
  const raw = String(val).trim();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + TIME_OFFSET_HOURS * 60 * 60 * 1000);
};

const toMidnightDate = (val) => {
  const d = parseDateSafe(val);
  if (!d) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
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

const formatVnd = (amount) =>
  `${Math.max(0, Number(amount || 0)).toLocaleString('vi-VN')}đ`;

const getLoanOverdueInfo = (loan, now = new Date()) => {
  const effectiveDueRaw =
    loan?.HanTraSauGiaHan ||
    loan?.NgayHanTraMoi ||
    loan?.HanTraMoi ||
    loan?.HanTra ||
    null;

  const dueMidnight = toMidnightDate(effectiveDueRaw);
  const returnedMidnight = loan?.NgayTra ? toMidnightDate(loan.NgayTra) : null;
  const isReturned =
    Boolean(returnedMidnight) ||
    String(loan?.TrangThai || '').toLowerCase().includes('đã trả');

  const endMidnight =
    isReturned && returnedMidnight
      ? returnedMidnight
      : new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const msPerDay = 1000 * 60 * 60 * 24;
  let overdueDays = 0;

  if (dueMidnight) {
    overdueDays = Math.max(
      0,
      Math.floor((endMidnight.getTime() - dueMidnight.getTime()) / msPerDay)
    );
  } else {
    overdueDays = Math.max(0, Number(loan?.SoNgayTreHan ?? loan?.SoNgayTre ?? 0));
  }

  return {
    overdueDays,
    fineAmount: overdueDays * FINE_PER_DAY,
    effectiveDueRaw,
  };
};

const getReaderBorrowedCount = (reader) => {
  const raw =
    reader?.TongLuotMuon ??
    reader?.TongSachMuon ??
    reader?.SoSachDaMuon ??
    reader?.SoLanMuon ??
    reader?.TongMuon ??
    0;
  const num = Number(raw);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
};

const extractArrayPayload = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.books)) return payload.books;
  if (Array.isArray(payload?.sach)) return payload.sach;
  if (Array.isArray(payload?.loans)) return payload.loans;
  if (Array.isArray(payload?.muonTra)) return payload.muonTra;
  return [];
};

const getMonthKeyFromLoan = (loan) => {
  const raw = String(loan?.NgayMuon ?? loan?.ngayMuon ?? '').trim();
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${String(Number(isoMatch[2])).padStart(2, '0')}`;
  }
  const vnMatch = raw.match(/^\d{1,2}[-/](\d{1,2})[-/](\d{4})/);
  if (vnMatch) {
    return `${vnMatch[2]}-${String(Number(vnMatch[1])).padStart(2, '0')}`;
  }
  const d = parseDateSafe(raw);
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const formatMonthKeyLabel = (monthKey) => {
  if (!monthKey || monthKey === 'ALL') return 'Tất cả các tháng';
  const parts = String(monthKey).split('-');
  if (parts.length !== 2) return monthKey;
  return `Tháng ${Number(parts[1])}/${parts[0]}`;
};

export default function ReaderPortal({ onLogout }) {
  const [session, setSession] = useState(() => readReaderSession());

  // Form đăng nhập độc giả
  const [loginMaSvGv, setLoginMaSvGv] = useState('');
  const [loginCode, setLoginCode] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Form đổi mật khẩu trong tab Thông tin của bạn
  const [pwFormOpen, setPwFormOpen] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  // Hộp xác nhận đăng xuất tương thích mọi thiết bị
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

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
  const [allLoans, setAllLoans] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [leaderboardReaders, setLeaderboardReaders] = useState([]);
  const [selectedHotMonth, setSelectedHotMonth] = useState('CURRENT');
  const [bookSearch, setBookSearch] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [heroScrollProgress, setHeroScrollProgress] = useState(0);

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
      text: 'Chào bạn! Mình là trợ lý thư viện. Bạn có thể hỏi nhanh cách đặt mượn sách online, gia hạn phiếu mượn, cách tính phí phạt quá hạn (1.000đ/ngày) hoặc bấm "Nhắn tin" để trao đổi trực tiếp với thủ thư.',
    },
  ]);

  const heroSectionRef = useRef(null);
  const tabSectionRef = useRef(null);
  const chatSectionRef = useRef(null);
  const chatBoxRef = useRef(null);
  const chatInputRef = useRef(null);
  const botBoxRef = useRef(null);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;

  useEffect(() => {
    const handleScroll = () => {
      const heroEl = heroSectionRef.current;
      const heroHeight = heroEl ? heroEl.offsetHeight : 480;
      const fadeRange = Math.max(180, heroHeight * 0.75);
      const progress = Math.min(1, Math.max(0, window.scrollY / fadeRange));
      setHeroScrollProgress(progress);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!logoutConfirmOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setLogoutConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [logoutConfirmOpen]);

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

  const fetchLeaderboard = async () => {
    try {
      const [dgRes, mtRes, bkRes] = await Promise.all([
        fetch(`${API_URL}/doc-gia`),
        fetch(`${API_URL}/muon-tra`),
        fetch(`${API_URL}/sach`),
      ]);

      if (dgRes.ok) {
        const dgData = await dgRes.json();
        setLeaderboardReaders(extractArrayPayload(dgData));
      }
      if (mtRes.ok) {
        const mtData = await mtRes.json();
        setAllLoans(extractArrayPayload(mtData));
      }
      if (bkRes.ok) {
        const bkData = await bkRes.json();
        const bkList = extractArrayPayload(bkData);
        if (bkList.length > 0) setBooks(bkList);
      }
    } catch {
      // Bỏ qua lỗi mạng tạm thời khi cập nhật bảng xếp hạng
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
        const list = extractArrayPayload(bkData);
        setBooks(list);
      }

      await Promise.all([fetchMessages(maDocGia), fetchLeaderboard()]);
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
    const rankTimer = setInterval(() => {
      fetchLeaderboard();
    }, 10000);
    return () => {
      clearInterval(chatTimer);
      clearInterval(rankTimer);
    };
  }, [session?.MaDocGia]);

  const topThreeReaders = useMemo(() => {
    const mergedMap = new Map();
    const currentCode = String(readerInfo?.MaDocGia || session?.MaDocGia || '')
      .trim()
      .toUpperCase();

    for (const r of leaderboardReaders) {
      const code = String(r?.MaDocGia || '').trim().toUpperCase();
      if (!code) continue;
      mergedMap.set(code, {
        ...r,
        MaDocGia: code,
        borrowedCount: getReaderBorrowedCount(r),
      });
    }

    if (currentCode) {
      const existing = mergedMap.get(currentCode) || {
        ...(readerInfo || session || {}),
        MaDocGia: currentCode,
      };
      const liveLoanCount = Array.isArray(loans) ? loans.length : 0;
      const bestCount = Math.max(getReaderBorrowedCount(existing), liveLoanCount);
      mergedMap.set(currentCode, {
        ...existing,
        HoTen: readerInfo?.HoTen || existing.HoTen || '',
        LoaiDocGia: readerInfo?.LoaiDocGia || existing.LoaiDocGia || 'Độc giả',
        borrowedCount: bestCount,
      });
    }

    const sorted = Array.from(mergedMap.values())
      .filter((item) => item.borrowedCount > 0)
      .sort((a, b) => {
        if (b.borrowedCount !== a.borrowedCount) {
          return b.borrowedCount - a.borrowedCount;
        }
        return String(a.MaDocGia).localeCompare(String(b.MaDocGia), 'vi');
      })
      .slice(0, 3);

    const maxCount = sorted[0]?.borrowedCount || 1;
    return sorted.map((item, idx) => ({
      ...item,
      rank: idx + 1,
      percent: Math.max(16, Math.round((item.borrowedCount / maxCount) * 100)),
      isCurrentUser: Boolean(currentCode && item.MaDocGia === currentCode),
    }));
  }, [leaderboardReaders, readerInfo, session, loans]);

  const combinedLoansForHotBooks = useMemo(() => {
    const map = new Map();
    const pushLoan = (l, idx) => {
      if (!l) return;
      const key =
        String(l?.MaMuon ?? l?.maMuon ?? '').trim().toUpperCase() ||
        `${String(l?.MaSach ?? l?.maSach ?? '').trim().toUpperCase()}-${getMonthKeyFromLoan(l)}-${idx}`;
      if (!map.has(key)) {
        map.set(key, l);
      }
    };
    allLoans.forEach((l, i) => pushLoan(l, i));
    loans.forEach((l, i) => pushLoan(l, i + allLoans.length));
    return Array.from(map.values());
  }, [allLoans, loans]);

  const availableHotMonths = useMemo(() => {
    const monthSet = new Set();
    for (const l of combinedLoansForHotBooks) {
      const mk = getMonthKeyFromLoan(l);
      if (mk) monthSet.add(mk);
    }
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    monthSet.add(currentMonthKey);
    return {
      months: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
      currentMonthKey,
    };
  }, [combinedLoansForHotBooks]);

  const effectiveHotMonth = useMemo(() => {
    if (selectedHotMonth === 'CURRENT') {
      return availableHotMonths.currentMonthKey;
    }
    return selectedHotMonth;
  }, [selectedHotMonth, availableHotMonths.currentMonthKey]);

  const topThreeHotBooks = useMemo(() => {
    const bookMap = new Map();
    for (const b of books) {
      const code = String(b?.MaSach ?? b?.maSach ?? '').trim().toUpperCase();
      if (!code) continue;
      bookMap.set(code, b);
    }

    const countByBook = new Map();
    for (const l of combinedLoansForHotBooks) {
      const mk = getMonthKeyFromLoan(l);
      if (effectiveHotMonth !== 'ALL' && mk !== effectiveHotMonth) continue;

      const maSach = String(l?.MaSach ?? l?.maSach ?? '').trim().toUpperCase();
      if (!maSach) continue;

      const bookMeta = bookMap.get(maSach);
      const prev = countByBook.get(maSach) || {
        MaSach: maSach,
        TenSach:
          bookMeta?.TenSach ||
          l?.TenSach ||
          l?.tenSach ||
          maSach,
        TacGia: bookMeta?.TacGia || l?.TacGia || '',
        TheLoai: bookMeta?.TheLoai || l?.TheLoai || '',
        SoBanHienCo: Number(bookMeta?.SoBanHienCo ?? l?.SoBanHienCo ?? 0),
        loanCount: 0,
      };
      prev.loanCount += 1;
      countByBook.set(maSach, prev);
    }

    const sorted = Array.from(countByBook.values())
      .filter((item) => item.loanCount > 0)
      .sort((a, b) => {
        if (b.loanCount !== a.loanCount) {
          return b.loanCount - a.loanCount;
        }
        return String(a.MaSach).localeCompare(String(b.MaSach), 'vi');
      })
      .slice(0, 3);

    const maxLoans = sorted[0]?.loanCount || 1;
    return sorted.map((item, idx) => ({
      ...item,
      rank: idx + 1,
      percent: Math.max(18, Math.round((item.loanCount / maxLoans) * 100)),
    }));
  }, [books, combinedLoansForHotBooks, effectiveHotMonth]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const cleanMaSvGv = loginMaSvGv.trim();
      const cleanMaDocGia = loginCode.trim().toUpperCase();
      const cleanPassword = loginPassword.trim();
      const res = await fetch(`${API_URL}/reader-portal/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maSvGv: cleanMaSvGv,
          maSV_NV: cleanMaSvGv,
          maDocGia: cleanMaDocGia,
          password: cleanPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Đăng nhập thất bại.');

      writeReaderSession(data.reader);
      if (!sessionStorage.getItem('isAdminLoggedIn')) {
        sessionStorage.setItem('userRole', 'READER');
      }
      setSession(data.reader);
      setReaderInfo(data.reader);
      setLoginPassword('');
      setFeedback({ type: '', text: '' });
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!readerInfo?.MaDocGia) return;

    if (newPass.length < 6) {
      setFeedback({ type: 'error', text: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
      return;
    }
    if (newPass !== confirmPass) {
      setFeedback({ type: 'error', text: 'Mật khẩu mới và xác nhận mật khẩu không khớp.' });
      return;
    }

    setChangingPass(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${API_URL}/reader-portal/change-password`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maDocGia: readerInfo.MaDocGia,
          currentPassword: oldPass.trim(),
          newPassword: newPass.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Đổi mật khẩu thất bại.');
      }

      setOldPass('');
      setNewPass('');
      setConfirmPass('');
      setPwFormOpen(false);
      setFeedback({ type: 'success', text: data.message || 'Đổi mật khẩu thành công!' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setChangingPass(false);
    }
  };

  const requestLogout = () => {
    setLogoutConfirmOpen(true);
  };

  const confirmLogout = () => {
    setLogoutConfirmOpen(false);
    const isAdminActive = sessionStorage.getItem('isAdminLoggedIn') === 'true';

    try {
      writeReaderSession(null);
      sessionStorage.removeItem(READER_TAB_KEY);
      if (isAdminActive) {
        sessionStorage.setItem(
          'userRole',
          sessionStorage.getItem('adminRole') || 'ADMIN'
        );
      } else {
        sessionStorage.removeItem('userRole');
      }
    } catch {
      // Bỏ qua lỗi lưu trữ trình duyệt nếu có
    }

    setSession(null);
    setReaderInfo(null);
    setLoans([]);
    setReservations([]);
    setMessages([]);
    setChatOpen(false);
    setBotOpen(false);
    setFeedback({ type: '', text: '' });

    if (typeof onLogout === 'function') {
      onLogout();
    } else if (isAdminActive) {
      window.location.replace('/management');
    } else {
      window.location.replace('/');
    }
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

  const scrollToTabPanel = () => {
    setTimeout(() => {
      tabSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const jumpToTab = (tabName) => {
    setActiveTab(tabName);
    scrollToTabPanel();
  };

  const buildLocalBotReply = (question) => {
    const q = question.toLowerCase();
    const activeLoanCount = loans.filter((l) => l.TrangThai !== 'Đã trả').length;
    const readyCount = reservations.filter((r) => r.TrangThai === 'Sẵn sàng nhận').length;

    if (q.includes('phạt') || q.includes('trễ') || q.includes('quá hạn')) {
      return `Phí phạt quá hạn là 1.000đ/ngày, tính kể từ ngày bắt buộc trả gần nhất (nếu đã gia hạn thì tính từ ngày hạn trả sau khi gia hạn). ${
        hasOverdue
          ? 'Hiện bạn đang có phiếu quá hạn, hãy kiểm tra chi tiết ngày trễ và phí phạt ở tab "3. Sách đang & đã mượn".'
          : 'Hiện bạn không có phiếu quá hạn.'
      }`;
    }
    if (q.includes('gia hạn') || q.includes('mượn')) {
      return `Mỗi phiếu đang mượn có thể gia hạn thêm 7, 14 hoặc 30 ngày (tối đa 1 lần/phiếu) tại tab "3. Sách đang & đã mượn". Hiện bạn có ${activeLoanCount} phiếu chưa trả và ${availableBooks.length} đầu sách còn trống.`;
    }
    if (q.includes('nhận') || q.includes('online') || q.includes('đặt')) {
      return `Khi phiếu ở tab "4. Đặt mượn online" chuyển sang "Sẵn sàng nhận", bạn bấm "Xác nhận đã nhận sách" để tạo phiếu mượn tự động. Hiện bạn có ${readyCount} phiếu sẵn sàng nhận.`;
    }
    return `Bạn hiện có ${availableBooks.length} đầu sách còn trống và ${reservations.length} phiếu đặt online. Bạn cũng có thể xem chi tiết cách mượn sách và phí phạt ở tab "5. Hướng dẫn & nội quy".`;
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

  const selectedBook = useMemo(() => {
    const code = String(reqBookCode || '').trim().toLowerCase();
    if (!code) return null;
    return (
      books.find((b) => String(b?.MaSach || '').trim().toLowerCase() === code) ||
      null
    );
  }, [books, reqBookCode]);

  const activeLoansCount = useMemo(
    () => loans.filter((l) => l.TrangThai !== 'Đã trả').length,
    [loans]
  );

  const handleSelectBookToBorrow = (maSach) => {
    setReqBookCode(maSach);
    setActiveTab('online');
    setFeedback({ type: '', text: '' });
    scrollToTabPanel();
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

  const renderLogoutModal = () => {
    if (!logoutConfirmOpen) return null;
    const readerLabel = readerInfo?.HoTen || readerInfo?.MaDocGia || 'độc giả';

    return (
      <div
        className="reader-logout-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reader-logout-title"
        onClick={() => setLogoutConfirmOpen(false)}
      >
        <div
          className="reader-logout-modal"
          onClick={(e) => e.stopPropagation()}
        >
          <h3 id="reader-logout-title">Xác nhận đăng xuất</h3>
          <p>
            Bạn có chắc chắn muốn đăng xuất khỏi tài khoản <strong>{readerLabel}</strong> không?
          </p>
          <div className="reader-logout-actions">
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(false)}
              className="reader-btn-outline"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={confirmLogout}
              className="reader-btn-primary"
            >
              Đăng xuất
            </button>
          </div>
        </div>
      </div>
    );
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
                GÓC ĐỘC GIẢ THƯ VIỆN
              </div>
              <h2 style={{ margin: 0 }}>Đăng nhập xem sách &amp; mượn online</h2>
            </div>
          </div>
          <p className="reader-desc" style={{ marginTop: 0 }}>
            Dành cho sinh viên, giảng viên và bạn đọc: tìm sách còn trống trên kệ, gửi yêu cầu
            mượn online, gia hạn sách đang mượn hoặc nhắn tin hỏi thủ thư khi cần hỗ trợ. Hãy nhập{' '}
            <strong>Mã SV / Mã GV</strong> và <strong>Mã độc giả</strong> của bạn để bắt đầu.
          </p>

          {authError && <div className="reader-alert reader-alert--error">{authError}</div>}

          <label className="reader-label">
            Mã SV / Mã GV
            <input
              type="text"
              required
              value={loginMaSvGv}
              onChange={(e) => setLoginMaSvGv(e.target.value)}
              placeholder="VD: 2251120001 hoặc GV001"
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

          <label className="reader-label">
            Mật khẩu (nếu đã đổi mật khẩu)
            <input
              type="password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="Để trống nếu chưa từng đổi mật khẩu"
              className="reader-input"
            />
          </label>

          <button type="submit" disabled={authLoading} className="reader-btn-primary reader-btn-full">
            {authLoading ? 'Đang kiểm tra...' : 'Vào trang độc giả'}
          </button>
        </form>
      </div>
    );
  }

  const unreadCount = unreadFromAdminOrSystem.length;
  const heroFadeOpacity = Math.max(0.18, 1 - heroScrollProgress * 0.82);
  const heroFadeY = heroScrollProgress * -14;

  return (
    <div className="reader-page reader-page--hero">
      {renderLogoutModal()}

      {/* KHỐI MỞ ĐẦU GỘP CHUNG GỌN GÀNG, MỜ DẦN KHI LƯỚT XUỐNG */}
      <section
        ref={heroSectionRef}
        className="reader-hero-band"
        aria-label="Giới thiệu cổng độc giả thư viện"
      >
        <div
          className="reader-hero-bg"
          style={{
            opacity: heroFadeOpacity,
            transform: `scale(${1 + heroScrollProgress * 0.03})`,
          }}
        >
          <img
            src={uthImg}
            alt="Trường Đại học Giao thông vận tải TP. Hồ Chí Minh (UTH)"
          />
          <div className="reader-hero-scrim" />
        </div>

        <div
          className="reader-hero-shell"
          style={{
            opacity: heroFadeOpacity,
            transform: `translateY(${heroFadeY}px)`,
          }}
        >
          <div className="reader-hero-top">
            <div className="reader-brand-row">
              <div className="reader-logo-box">
                <img src={logoUlm} alt="Logo ULM" className="reader-logo-img" />
              </div>
              <div>
                <div className="reader-brand">GÓC ĐỘC GIẢ THƯ VIỆN • UTH</div>
                <h1 className="reader-welcome">
                  Xin chào, {readerInfo?.HoTen || readerInfo?.MaDocGia} ({readerInfo?.MaDocGia})
                </h1>
              </div>
            </div>

            <div className="reader-hero-actions-col">
              <div className="reader-hero-btns">
                <button
                  type="button"
                  onClick={handleToggleChat}
                  aria-expanded={chatOpen}
                  className="reader-btn-primary"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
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
                <button type="button" onClick={requestLogout} className="reader-btn-outline">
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
                  className="reader-hero-alert-btn"
                  style={{
                    background: unreadCount > 0 ? '#fef2f2' : '#f0fdfa',
                    border: `1px solid ${unreadCount > 0 ? '#fecaca' : '#99f6e4'}`,
                    color: unreadCount > 0 ? '#991b1b' : '#0f766e',
                    borderRadius: 8,
                    padding: '5px 10px',
                    fontSize: 12,
                    maxWidth: 340,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                  title={latestAlertItem.NoiDung}
                >
                  {unreadCount > 0 ? '● Thông báo mới: ' : 'Thông báo: '}
                  {latestAlertItem.NoiDung}
                </button>
              )}
            </div>
          </div>

          <div className="reader-hero-divider" />

          <div className="reader-hero-grid">
            <div className="reader-hero-intro">
              <h2>Không gian tra cứu, đặt mượn &amp; theo dõi sách dành cho độc giả</h2>
              <p>
                Tìm sách còn trống trên kệ, gửi yêu cầu mượn online trước khi lên thư viện, xác nhận
                nhận sách khi được thông báo đã sẵn sàng, gia hạn thêm thời gian đọc (tối đa 1 lần) và
                nhắn tin trực tiếp với thủ thư khi cần hỗ trợ.
              </p>
              <div className="reader-intro-actions">
                <button
                  type="button"
                  onClick={() => jumpToTab('books')}
                  className="reader-btn-primary"
                >
                  Tìm sách còn trống
                </button>
                <button
                  type="button"
                  onClick={() => jumpToTab('online')}
                  className="reader-btn-outline"
                >
                  Đặt mượn online
                </button>
              </div>
            </div>

            <div className="reader-hero-metrics">
              <button
                type="button"
                className="reader-metric-card"
                onClick={() => jumpToTab('books')}
              >
                <strong>{availableBooks.length}</strong>
                <span>Đầu sách còn trống</span>
              </button>
              <button
                type="button"
                className="reader-metric-card"
                onClick={() => jumpToTab('loans')}
              >
                <strong>{activeLoansCount}</strong>
                <span>Phiếu đang mượn</span>
              </button>
              <button
                type="button"
                className="reader-metric-card"
                onClick={() => jumpToTab('online')}
              >
                <strong>{reservations.length}</strong>
                <span>Phiếu đặt online</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* CÁC PHẦN BÊN DƯỚI NỐI TIẾP GỌN GÀNG */}
      <div className="reader-below-hero">
        {/* BẢNG VINH DANH TOP 3 ĐỘC GIẢ MƯỢN SÁCH NHIỀU NHẤT (CẬP NHẬT THỰC TẾ) */}
        <section className="reader-top3-section" aria-label="Top 3 độc giả mượn sách nhiều nhất">
          <div className="reader-top3-header">
            <div className="reader-top3-title-wrap">
              <span className="reader-top3-badge">★ VINH DANH NỔI BẬT</span>
              <h3>Top 3 độc giả mượn sách nhiều nhất</h3>
              <p>Xếp hạng tự động theo số lượng sách đã mượn thực tế — có người mượn nhiều hơn sẽ đổi hạng ngay.</p>
            </div>
            <button
              type="button"
              onClick={fetchLeaderboard}
              className="reader-btn-outline reader-top3-refresh"
            >
              Cập nhật ngay
            </button>
          </div>

          {topThreeReaders.length === 0 ? (
            <div className="reader-top3-empty">
              Chưa có dữ liệu độc giả mượn sách nổi bật để xếp hạng.
            </div>
          ) : (
            <div className="reader-top3-grid">
              {topThreeReaders.map((item) => {
                const medalText =
                  item.rank === 1 ? '🥇 Hạng 1' : item.rank === 2 ? '🥈 Hạng 2' : '🥉 Hạng 3';

                return (
                  <div
                    key={item.MaDocGia}
                    className={`reader-top3-card reader-top3-card--rank-${item.rank} ${
                      item.isCurrentUser ? 'is-current-reader' : ''
                    }`}
                  >
                    <div className="reader-top3-shine" />
                    <div className="reader-top3-card-top">
                      <span className="reader-top3-medal">{medalText}</span>
                      {item.isCurrentUser && (
                        <span className="reader-top3-you">Bạn</span>
                      )}
                    </div>

                    <div className="reader-top3-user">
                      <div className="reader-top3-avatar">
                        {(item.HoTen || item.MaDocGia).charAt(0).toUpperCase()}
                      </div>
                      <div className="reader-top3-info">
                        <strong>{item.HoTen || item.MaDocGia}</strong>
                        <span>
                          {item.MaDocGia} • {item.LoaiDocGia || 'Độc giả'}
                        </span>
                      </div>
                    </div>

                    <div className="reader-top3-count-row">
                      <span>Đã mượn</span>
                      <strong>{item.borrowedCount} cuốn</strong>
                    </div>

                    <div className="reader-top3-progress-track">
                      <div
                        className="reader-top3-progress-fill"
                        style={{ width: `${item.percent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* TOP 3 SÁCH ĐANG HOT THEO TỪNG THÁNG */}
        <section className="reader-hotbooks-section" aria-label="Top 3 sách đang hot theo từng tháng">
          <div className="reader-top3-header">
            <div className="reader-top3-title-wrap">
              <span className="reader-hotbooks-badge">🔥 SÁCH HOT THEO THÁNG</span>
              <h3>Top 3 sách đang hot — {formatMonthKeyLabel(effectiveHotMonth)}</h3>
              <p>Tự động tính theo lượt mượn thực tế trong tháng đã chọn — sách nào tăng lượt mượn nhiều hơn sẽ lên hạng ngay.</p>
            </div>

            <div className="reader-hotbooks-controls">
              <select
                aria-label="Chọn tháng xem sách hot"
                value={selectedHotMonth}
                onChange={(e) => setSelectedHotMonth(e.target.value)}
                className="reader-select reader-hotbooks-select"
              >
                <option value="CURRENT">
                  Tháng hiện tại ({formatMonthKeyLabel(availableHotMonths.currentMonthKey)})
                </option>
                {availableHotMonths.months.map((mk) => (
                  <option key={mk} value={mk}>
                    {formatMonthKeyLabel(mk)}
                  </option>
                ))}
                <option value="ALL">Tất cả các tháng</option>
              </select>
              <button
                type="button"
                onClick={fetchLeaderboard}
                className="reader-btn-outline reader-top3-refresh"
              >
                Làm mới
              </button>
            </div>
          </div>

          {topThreeHotBooks.length === 0 ? (
            <div className="reader-top3-empty">
              Chưa có lượt mượn sách nào trong {formatMonthKeyLabel(effectiveHotMonth).toLowerCase()}.
            </div>
          ) : (
            <div className="reader-top3-grid">
              {topThreeHotBooks.map((book) => {
                const rankBadge =
                  book.rank === 1 ? '🔥 Top 1 Hot' : book.rank === 2 ? '⚡ Top 2 Hot' : '✨ Top 3 Hot';
                const canBorrowNow = Number(book.SoBanHienCo || 0) > 0;

                return (
                  <div
                    key={book.MaSach}
                    className={`reader-hotbook-card reader-hotbook-card--rank-${book.rank}`}
                  >
                    <div className="reader-top3-shine" />

                    <div className="reader-top3-card-top">
                      <span className="reader-hotbook-rank">{rankBadge}</span>
                      <span className="reader-hotbook-code">{book.MaSach}</span>
                    </div>

                    <div className="reader-hotbook-body">
                      <h4 className="reader-hotbook-title">{book.TenSach}</h4>
                      <div className="reader-hotbook-sub">
                        <span>{book.TacGia || 'Chưa rõ tác giả'}</span>
                        {book.TheLoai && <span>• {book.TheLoai}</span>}
                      </div>
                    </div>

                    <div className="reader-top3-count-row">
                      <span>Lượt mượn tháng</span>
                      <strong>{book.loanCount} lượt</strong>
                    </div>

                    <div className="reader-top3-progress-track">
                      <div
                        className="reader-hotbook-progress-fill"
                        style={{ width: `${book.percent}%` }}
                      />
                    </div>

                    <div className="reader-hotbook-footer">
                      <span className="reader-hotbook-stock">
                        {canBorrowNow
                          ? `Còn ${book.SoBanHienCo} bản trên kệ`
                          : 'Tạm hết bản rỗi'}
                      </span>
                      {canBorrowNow && (
                        <button
                          type="button"
                          onClick={() => handleSelectBookToBorrow(book.MaSach)}
                          className="reader-btn-primary reader-hotbook-btn"
                        >
                          Mượn ngay
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {hasOverdue && (
          <div className="reader-alert reader-alert--warn">
            Bạn đang có sách quá hạn chưa trả. Phí phạt quá hạn là <strong>1.000đ/ngày</strong> tính
            từ ngày hạn trả gần nhất (hoặc hạn trả mới sau gia hạn). Bạn nên trả sách sớm để không bị
            hạn chế mượn thêm sách mới.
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

        <div ref={tabSectionRef} className="reader-tab-anchor">
          <nav className="reader-tabs">
            <button
              type="button"
              className={`reader-tab ${activeTab === 'profile' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('profile')}
            >
              1. Thông tin của bạn
            </button>
            <button
              type="button"
              className={`reader-tab ${activeTab === 'books' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('books')}
            >
              2. Sách còn trống ({availableBooks.length})
            </button>
            <button
              type="button"
              className={`reader-tab ${activeTab === 'loans' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('loans')}
            >
              3. Sách đang &amp; đã mượn ({loans.length})
            </button>
            <button
              type="button"
              className={`reader-tab ${activeTab === 'online' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('online')}
            >
              4. Đặt mượn online ({reservations.length})
            </button>
            <button
              type="button"
              className={`reader-tab ${activeTab === 'rules' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('rules')}
            >
              5. Hướng dẫn &amp; nội quy
            </button>
          </nav>

          {loadingData ? (
            <p className="reader-muted">Đang tải dữ liệu...</p>
          ) : (
            <section className="reader-panel">
              {activeTab === 'profile' && (
                <div>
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
                      <span className="reader-profile-label">Mã SV / GV</span>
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

                  <div
                    style={{
                      marginTop: 18,
                      paddingTop: 16,
                      borderTop: '1px solid #e2e8f0',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15, color: '#0f172a' }}>
                          Bảo mật &amp; Đổi mật khẩu
                        </div>
                        <div className="reader-muted" style={{ fontSize: 12.5 }}>
                          Nếu chưa từng đổi mật khẩu, bạn có thể nhập Mã SV/GV hoặc Mã độc giả làm mật khẩu hiện tại.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPwFormOpen((prev) => !prev)}
                        className="reader-btn-outline"
                      >
                        {pwFormOpen ? 'Đóng form' : 'Đổi mật khẩu'}
                      </button>
                    </div>

                    {pwFormOpen && (
                      <form
                        onSubmit={handleChangePassword}
                        style={{
                          marginTop: 14,
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                          gap: 12,
                          alignItems: 'end',
                        }}
                      >
                        <label className="reader-label">
                          Mật khẩu / Mã hiện tại
                          <input
                            type="password"
                            required
                            value={oldPass}
                            onChange={(e) => setOldPass(e.target.value)}
                            placeholder="Nhập mật khẩu hoặc mã hiện tại"
                            className="reader-input"
                          />
                        </label>

                        <label className="reader-label">
                          Mật khẩu mới (tối thiểu 6 ký tự)
                          <input
                            type="password"
                            required
                            value={newPass}
                            onChange={(e) => setNewPass(e.target.value)}
                            placeholder="Nhập mật khẩu mới"
                            className="reader-input"
                          />
                        </label>

                        <label className="reader-label">
                          Nhập lại mật khẩu mới
                          <input
                            type="password"
                            required
                            value={confirmPass}
                            onChange={(e) => setConfirmPass(e.target.value)}
                            placeholder="Xác nhận mật khẩu mới"
                            className="reader-input"
                          />
                        </label>

                        <div>
                          <button
                            type="submit"
                            disabled={changingPass}
                            className="reader-btn-primary"
                            style={{ width: '100%' }}
                          >
                            {changingPass ? 'Đang cập nhật...' : 'Lưu mật khẩu mới'}
                          </button>
                        </div>
                      </form>
                    )}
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
                          <th>Số bản còn</th>
                          <th>Đặt mượn</th>
                        </tr>
                      </thead>
                      <tbody>
                        {availableBooks.length === 0 ? (
                          <tr>
                            <td colSpan="6" className="reader-empty">Hiện chưa có sách còn trống phù hợp với từ khóa bạn tìm.</td>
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
                        <th>Trễ &amp; Phí phạt</th>
                        <th>Gia hạn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loans.length === 0 ? (
                        <tr>
                          <td colSpan="8" className="reader-empty">Bạn chưa có phiếu mượn nào.</td>
                        </tr>
                      ) : (
                        loans.map((l) => {
                          const canExtend =
                            l.TrangThai !== 'Đã trả' && Number(l.SoLanGiaHan || 0) < 1;
                          const { overdueDays, fineAmount, effectiveDueRaw } =
                            getLoanOverdueInfo(l);
                          const dueOrReturnDisplay =
                            l.NgayTra || effectiveDueRaw
                              ? formatDate(l.NgayTra || effectiveDueRaw)
                              : '-';

                          return (
                            <tr key={l.MaMuon}>
                              <td><strong>{l.MaMuon}</strong></td>
                              <td>{l.MaSach}</td>
                              <td>{l.TenSach}</td>
                              <td>{formatDate(l.NgayMuon)}</td>
                              <td>{dueOrReturnDisplay}</td>
                              <td>{l.TrangThai}</td>
                              <td>
                                {overdueDays > 0 ? (
                                  <div>
                                    <div style={{ color: '#dc2626', fontWeight: 700 }}>
                                      Trễ {overdueDays} ngày
                                    </div>
                                    <div style={{ fontSize: 12, color: '#991b1b', fontWeight: 600 }}>
                                      Phạt: {formatVnd(fineAmount)}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="reader-muted">-</span>
                                )}
                              </td>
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
                      placeholder="Ghi chú (VD: Chiều mai mình lên nhận sách)"
                      className="reader-input"
                    />
                    <button type="submit" disabled={submittingReq} className="reader-btn-primary">
                      {submittingReq ? 'Đang gửi...' : 'Gửi yêu cầu mượn online'}
                    </button>
                  </form>

                  {selectedBook ? (
                    <div className="reader-selected-book-card" aria-live="polite">
                      <div className="reader-selected-book-head">
                        <div>
                          <span className="reader-selected-book-badge">
                            Sách đang chọn • {selectedBook.MaSach}
                          </span>
                          <h3>{selectedBook.TenSach || 'Chưa có tên sách'}</h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReqBookCode('')}
                          className="reader-btn-outline"
                          style={{ padding: '6px 11px', fontSize: 12 }}
                        >
                          Bỏ chọn
                        </button>
                      </div>

                      <div className="reader-selected-book-meta">
                        <div>
                          <span>Tác giả</span>
                          <strong>{selectedBook.TacGia || '-'}</strong>
                        </div>
                        <div>
                          <span>Thể loại</span>
                          <strong>{selectedBook.TheLoai || '-'}</strong>
                        </div>
                        <div>
                          <span>Số bản còn</span>
                          <strong>{selectedBook.SoBanHienCo ?? 0}</strong>
                        </div>
                        {(selectedBook.NhaXuatBan || selectedBook.NXB) && (
                          <div>
                            <span>Nhà xuất bản</span>
                            <strong>{selectedBook.NhaXuatBan || selectedBook.NXB}</strong>
                          </div>
                        )}
                        {(selectedBook.NamXuatBan || selectedBook.NamXB) && (
                          <div>
                            <span>Năm xuất bản</span>
                            <strong>{selectedBook.NamXuatBan || selectedBook.NamXB}</strong>
                          </div>
                        )}
                        {(selectedBook.ViTri || selectedBook.KeSach) && (
                          <div>
                            <span>Vị trí kệ</span>
                            <strong>{selectedBook.ViTri || selectedBook.KeSach}</strong>
                          </div>
                        )}
                      </div>

                      {(selectedBook.MoTa || selectedBook.TomTat || selectedBook.GhiChu) && (
                        <p className="reader-selected-book-desc">
                          {selectedBook.MoTa || selectedBook.TomTat || selectedBook.GhiChu}
                        </p>
                      )}
                    </div>
                  ) : (
                    String(reqBookCode || '').trim() !== '' && (
                      <div className="reader-selected-book-hint">
                        Không tìm thấy thông tin chi tiết cho mã sách{' '}
                        <strong>{String(reqBookCode).trim().toUpperCase()}</strong> trong danh mục hiện có;
                        bạn vẫn có thể kiểm tra mã và gửi yêu cầu.
                      </div>
                    )
                  )}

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
                            <td colSpan="5" className="reader-empty">Bạn chưa gửi yêu cầu mượn online nào.</td>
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

              {activeTab === 'rules' && (
                <div style={{ display: 'grid', gap: 14 }}>
                  <div
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: 10,
                      padding: 16,
                      background: '#f8fafc',
                    }}
                  >
                    <h3 style={{ margin: '0 0 8px', fontSize: 16, color: '#085750' }}>
                      1. Cách mượn sách &amp; gia hạn cho bạn đọc
                    </h3>
                    <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7, color: '#1e293b' }}>
                      <li>
                        <strong>Tìm sách &amp; đặt mượn online:</strong> Xem các cuốn còn trống ở tab{' '}
                        <em>2. Sách còn trống</em> rồi bấm <strong>Mượn online</strong> (hoặc nhập mã
                        sách trực tiếp ở tab <em>4. Đặt mượn online</em>). Khi thủ thư báo{' '}
                        <strong>Sẵn sàng nhận</strong>, bạn đến lấy sách và bấm{' '}
                        <strong>Xác nhận đã nhận sách</strong>.
                      </li>
                      <li>
                        <strong>Gia hạn thêm thời gian đọc:</strong> Với phiếu đang mượn và chưa từng gia
                        hạn, bạn có thể chọn thêm 7, 14 hoặc 30 ngày ngay ở tab{' '}
                        <em>3. Sách đang &amp; đã mượn</em>.
                      </li>
                      <li>
                        <strong>Lưu ý khi có sách quá hạn:</strong> Nếu đang có sách quá hạn chưa trả,
                        hệ thống sẽ nhắc nhở và có thể tạm dừng cho bạn mượn mới cho đến khi trả xong.
                      </li>
                    </ul>
                  </div>

                  <div
                    style={{
                      border: '1px solid #fecaca',
                      borderRadius: 10,
                      padding: 16,
                      background: '#fffafa',
                    }}
                  >
                    <h3 style={{ margin: '0 0 8px', fontSize: 16, color: '#991b1b' }}>
                      2. Phí phạt khi trả sách trễ hạn
                    </h3>
                    <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7, color: '#1e293b' }}>
                      <li>
                        <strong>Mức phạt:</strong> <strong>1.000đ / ngày</strong> trễ hạn cho mỗi phiếu/bản
                        sách.
                      </li>
                      <li>
                        <strong>Tính từ ngày nào:</strong> Tính kể từ ngày hạn trả của bạn (nếu đã gia
                        hạn thì tính từ ngày hạn trả mới sau gia hạn; nếu chưa gia hạn thì tính từ hạn trả
                        ban đầu).
                      </li>
                      <li>
                        <strong>Kiểm tra nhanh:</strong> Số ngày trễ và tiền phạt tạm tính luôn hiển thị ở
                        tab <em>3. Sách đang &amp; đã mượn</em> để bạn dễ theo dõi.
                      </li>
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>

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
      </div>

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