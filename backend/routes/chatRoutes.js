const express = require('express');
const router = express.Router();
const { GoogleGenAI } = require('@google/genai');
const { sql, getPool } = require('../config/db');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
let cachedWorkingModel = null;

const STANDARD_CATEGORIES = [
  'Công nghệ (Khoa học ứng dụng)',
  'Địa lý và lịch sử',
  'Khoa học tự nhiên và toán học',
  'Khoa học xã hội',
  'Nghệ thuật, mỹ thuật và trang trí',
  'Ngôn ngữ',
  'Triết học và tâm lý học',
  'Văn học và tu từ văn học',
];

async function getAvailableGeminiModel() {
  if (cachedWorkingModel) return cachedWorkingModel;

  const pager = await ai.models.list();
  const availableModels = [];
  for await (const m of pager) {
    const name = m.name.replace(/^models\//, '');
    if (
      name.includes('gemini') &&
      !name.includes('embedding') &&
      !name.includes('imagen') &&
      !name.includes('image') &&
      !name.includes('2.5') &&
      !name.includes('2.0')
    ) {
      availableModels.push(name);
    }
  }

  const preferred =
    availableModels.find((n) => n === 'gemini-3.5-flash-lite') ||
    availableModels.find((n) => n.includes('flash-lite')) ||
    availableModels.find((n) => n === 'gemini-3.5-flash') ||
    availableModels.find((n) => n.includes('flash')) ||
    availableModels[0];

  cachedWorkingModel = preferred;
  console.log('✅ Đã chọn model siêu tốc:', cachedWorkingModel);
  return cachedWorkingModel;
}

async function callGeminiSafe(promptText, temperature = 0.1) {
  const modelName = await getAvailableGeminiModel();

  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`Timeout sau 25s với ${modelName}`)), 25000)
  );

  const apiPromise = ai.models.generateContent({
    model: modelName,
    contents: promptText,
    config: { temperature },
  });

  const response = await Promise.race([apiPromise, timeoutPromise]);
  return response.text;
}

function isSafeSelectSql(sqlText) {
  if (!sqlText) return false;
  const upper = sqlText.trim().toUpperCase();
  if (!upper.startsWith('SELECT') && !upper.startsWith('WITH')) return false;
  if (/\b(DROP|DELETE|UPDATE|INSERT|ALTER|TRUNCATE|EXEC|EXECUTE|MERGE|CREATE|GRANT|REVOKE)\b/.test(upper)) {
    return false;
  }
  return true;
}

function extractFallbackKeywords(message) {
  const stopWords = new Set([
    'các', 'cac', 'sách', 'sach', 'cuốn', 'cuon', 'quyển', 'quyen', 'đầu', 'dau',
    'liên', 'lien', 'quan', 'đến', 'den', 'tới', 'toi', 'ngành', 'nganh', 'môn', 'mon',
    'thể', 'the', 'loại', 'loai', 'chủ', 'chu', 'đề', 'de', 'hiện', 'hien', 'có', 'co',
    'mấy', 'may', 'bao', 'nhiêu', 'nhieu', 'tổng', 'tong', 'số', 'so', 'lượng', 'luong',
    'cho', 'tôi', 'toi', 'mình', 'minh', 'hỏi', 'hoi', 'tìm', 'tim', 'xem', 'về', 've',
    'và', 'hay', 'hoặc', 'hoac', 'của', 'cua', 'trong', 'thư', 'thu', 'viện', 'vien',
    'tập', 'tap', 'phần', 'phan', 'những', 'nhung', 'nào', 'nao', 'gì', 'gi', 'đang', 'ở', 'mức',
  ]);

  const rawTokens = message
    .replace(/[^\p{L}\p{N}\s+#.-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const important = rawTokens.filter((t) => {
    const lower = t.toLowerCase();
    if (['c', 'c++', 'c#', '.net', 'mfc', 'ai', 'it', 'sql', 'web', '3g'].includes(lower)) {
      return true;
    }
    return !stopWords.has(lower);
  });

  return [...new Set(important)].slice(0, 4);
}

function detectMatchedCategory(lowerMsg) {
  if (/công nghệ|cong nghe|tin học|tin hoc|lập trình|lap trinh|phần mềm|phan mem|mạng|mang|dữ liệu|du lieu|mfc|visual|c\+\+|c#|\.net|excel|windows|internet/.test(lowerMsg)) {
    return 'Công nghệ (Khoa học ứng dụng)';
  }
  if (/địa lý|dia ly|lịch sử|lich su|biển đảo|hoàng sa|trường sa/.test(lowerMsg)) {
    return 'Địa lý và lịch sử';
  }
  if (/khoa học tự nhiên|toán|vật lý|hóa học|sinh học/.test(lowerMsg)) {
    return 'Khoa học tự nhiên và toán học';
  }
  if (/khoa học xã hội|xã hội|kinh tế|luật|quản trị|chính trị/.test(lowerMsg)) {
    return 'Khoa học xã hội';
  }
  if (/nghệ thuật|mỹ thuật|trang trí|hội họa|âm nhạc|điện ảnh/.test(lowerMsg)) {
    return 'Nghệ thuật, mỹ thuật và trang trí';
  }
  if (/ngôn ngữ|ngoại ngữ|tiếng anh|tiếng việt|ngữ pháp|từ vựng/.test(lowerMsg)) {
    return 'Ngôn ngữ';
  }
  if (/triết học|triết|tâm lý học|tâm lý|mác|lênin/.test(lowerMsg)) {
    return 'Triết học và tâm lý học';
  }
  if (/văn học|tu từ|thơ|tiểu thuyết|truyện/.test(lowerMsg)) {
    return 'Văn học và tu từ văn học';
  }
  return null;
}

router.post('/', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ reply: 'Vui lòng nhập câu hỏi của bạn.' });
    }

    const cleanMessage = message.trim();
    const lowerMsg = cleanMessage.toLowerCase();
    console.log('📩 Nhận câu hỏi:', cleanMessage);

    const categoryListText = STANDARD_CATEGORIES.map((c) => `N'${c}'`).join(', ');

    const schemaAndRules = `
Bạn là Trợ lý Dữ liệu & Nghiệp vụ thông minh của Thư viện Trường ĐH Giao thông vận tải TP.HCM (UTH).
CSDL SQL Server (LibraryAnalyticsDB) gồm 4 bảng:
1. dbo.Sach (MaSach, TenSach, TacGia, TheLoai, SoBanHienCo, NamXuatBan)
   - 8 thể loại chuẩn (TheLoai): ${categoryListText}.
2. dbo.DocGia (MaDocGia, HoTen, MaSV_NV, Email, SoDienThoai, LoaiDocGia, NgayDangKy)
3. dbo.MuonTra (MaMuon, MaSach, MaDocGia, NgayMuon, NgayTra, TrangThai)
   - TrangThai gồm: N'Đã trả', N'Chưa trả', N'Quá hạn', N'Đang mượn'. (Hạn mượn mặc định 60 ngày kể từ NgayMuon).
4. dbo.TruyCapDienTu (MaTruyCap, NgayTruyCap, TenCSDL, SoLuot)
   - TenCSDL gồm: 'SpringerLink', 'ProQuest', 'EBSCO', 'ScienceDirect', 'ACM Digital Library', 'IEEE Xplore'.

QUY TẮC QUAN TRỌNG — KHÔNG BAO GIỜ TỪ CHỐI CÂU HỎI PHÂN TÍCH HAY ĐÁNH GIÁ:
- Bất kỳ câu hỏi nào liên quan đến sách, kho, nhập bổ sung, mượn trả, độc giả, CSDL điện tử, xu hướng, đề xuất, thống kê, so sánh đều PHẢI sinh câu lệnh T-SQL SELECT để lấy số liệu thực tế từ DB.
- Chỉ trả lời "CHAT: ..." khi người dùng thuần túy chào hỏi ("xin chào", "bạn là ai"), hỏi phép toán ngoài lề ("1+1"), hoặc hỏi kiến thức chung không dính tới thư viện.
- Quy ước ánh xạ nghiệp vụ sang SQL:
  1. "cực kỳ cấp thiết cần bổ sung" / "cần nhập gấp" / "thiếu trầm trọng" / "hết hàng":
     -> Lấy các sách có SoBanHienCo <= 3 (đặc biệt SoBanHienCo = 0 là hết hàng), kết hợp LEFT JOIN dbo.MuonTra để đếm tổng lượt mượn (COUNT(m.MaMuon) AS LuotMuon), sắp xếp theo SoBanHienCo ASC, LuotMuon DESC.
  2. "sắp hết" / "tồn kho thấp" / "dưới định mức":
     -> WHERE SoBanHienCo < 10 ORDER BY SoBanHienCo ASC.
  3. "mượn nhiều nhất" / "phổ biến" / "hot" / "được quan tâm":
     -> JOIN dbo.MuonTra với dbo.Sach, GROUP BY thông tin sách, ORDER BY COUNT(m.MaMuon) DESC.
  4. "quá hạn" / "trễ hạn" / "chưa trả":
     -> Lọc dbo.MuonTra WHERE TrangThai <> N'Đã trả' (quá hạn khi ISNULL(NgayTra, DATEADD(DAY, 60, NgayMuon)) < CAST(GETDATE() AS DATE) hoặc TrangThai = N'Quá hạn').
  5. "cổng CSDL điện tử" / "tài nguyên số" / "truy cập điện tử":
     -> Truy vấn bảng dbo.TruyCapDienTu (SUM(SoLuot), GROUP BY TenCSDL hoặc theo tháng/năm).
  6. "công nghệ thông tin" / "tin học" / "lập trình" / "phần mềm" / "mạng":
     -> Lọc TheLoai = N'Công nghệ (Khoa học ứng dụng)' hoặc từ khóa chuyên ngành liên quan.
- Quy tắc cú pháp T-SQL:
  - Chỉ trả về DUY NHẤT 1 câu lệnh SELECT (hoặc CTE WITH ... SELECT) hợp lệ trong SQL Server.
  - Luôn dùng TOP (ví dụ TOP 20 hoặc TOP 35), luôn có tiền tố N trước chuỗi tiếng Việt có dấu, KHÔNG bọc \`\`\`sql, KHÔNG giải thích thêm.`;

    const decisionPrompt = `${schemaAndRules}

Câu hỏi người dùng: "${cleanMessage}"
Phản hồi:`;

    const rawOutput = await callGeminiSafe(decisionPrompt, 0.1);
    let activeSql = rawOutput.replace(/```sql|```/gi, '').trim();
    console.log('🤖 AI phản hồi lượt 1:', activeSql);

    if (activeSql.toUpperCase().startsWith('CHAT:')) {
      return res.json({
        reply: activeSql.replace(/^CHAT:\s*/i, '').trim(),
      });
    }

    if (!isSafeSelectSql(activeSql)) {
      return res.json({
        reply: 'Xin lỗi, tôi chỉ hỗ trợ tra cứu dữ liệu đọc (SELECT) hoặc giải đáp thông tin chung của thư viện.',
      });
    }

    const pool = await getPool();
    let rows = [];
    let usedFallback = false;

    // Thực thi SQL lượt 1, nếu lỗi cú pháp thì nhờ AI tự sửa lại 1 lần
    try {
      const dbResult = await pool.request().query(activeSql);
      rows = dbResult.recordset || [];
    } catch (sqlErr) {
      console.warn('⚠️ SQL lượt 1 lỗi, đang tự sửa SQL:', sqlErr.message);
      const fixPrompt = `${schemaAndRules}

Câu SQL trước đó bị lỗi SQL Server: "${sqlErr.message}"
Câu SQL lỗi: ${activeSql}
Hãy viết lại DUY NHẤT 1 câu lệnh T-SQL SELECT đúng cú pháp SQL Server cho câu hỏi: "${cleanMessage}"`;
      const fixedRaw = await callGeminiSafe(fixPrompt, 0.05);
      const fixedSql = fixedRaw.replace(/```sql|```/gi, '').trim();
      if (isSafeSelectSql(fixedSql)) {
        const retryRes = await pool.request().query(fixedSql);
        rows = retryRes.recordset || [];
        activeSql = fixedSql;
        usedFallback = true;
      }
    }

    console.log(`📊 SQL lượt 1 trả về ${rows.length} dòng`);

    const matchedCategory = detectMatchedCategory(lowerMsg);
    const isBroadTopicQuery =
      Boolean(matchedCategory) ||
      /các sách|cac sach|những sách|nhung sach|liên quan|lien quan|ngành|nganh|lĩnh vực|linh vuc/.test(
        lowerMsg
      );

    // Mở rộng theo TheLoai nếu hỏi theo lĩnh vực rộng mà kết quả ít hoặc chưa lọc TheLoai
    if (
      matchedCategory &&
      (rows.length === 0 || (isBroadTopicQuery && rows.length < 6 && !/THELOAI/i.test(activeSql)))
    ) {
      const catReq = pool.request().input('TheLoai', sql.NVarChar(100), matchedCategory);
      const catSql = `
        SELECT TOP 35 MaSach, TenSach, TacGia, TheLoai, NamXuatBan, SoBanHienCo
        FROM dbo.Sach
        WHERE TheLoai = @TheLoai
        ORDER BY MaSach DESC
      `;
      const catRes = await catReq.query(catSql);
      if (catRes.recordset && catRes.recordset.length > rows.length) {
        rows = catRes.recordset;
        activeSql = catSql.trim();
        usedFallback = true;
      }
    }

    // Fallback nếu vẫn 0 dòng
    if (rows.length === 0) {
      const keywords = extractFallbackKeywords(cleanMessage);
      if (keywords.length > 0) {
        const conditions = [];
        const fallbackReq = pool.request();

        keywords.forEach((kw, idx) => {
          const paramName = `kw${idx}`;
          fallbackReq.input(paramName, sql.NVarChar, `%${kw}%`);
          conditions.push(
            `(TenSach LIKE @${paramName} OR TacGia LIKE @${paramName} OR TheLoai LIKE @${paramName})`
          );
        });

        const fallbackSql = `
          SELECT TOP 25 MaSach, TenSach, TacGia, TheLoai, NamXuatBan, SoBanHienCo
          FROM dbo.Sach
          WHERE ${conditions.join(' OR ')}
          ORDER BY MaSach DESC
        `;
        const fallbackRes = await fallbackReq.query(fallbackSql);
        if (fallbackRes.recordset && fallbackRes.recordset.length > 0) {
          rows = fallbackRes.recordset;
          activeSql = fallbackSql.trim();
          usedFallback = true;
        }
      }
    }

    const finalReply = await callGeminiSafe(
      `Bạn là Trợ lý Dữ liệu & Tư vấn Nghiệp vụ Thư viện ĐH Giao thông vận tải TP.HCM (UTH).
Người dùng hỏi: "${cleanMessage}"
Kết quả dữ liệu thực tế truy xuất từ CSDL (${rows.length} dòng): ${JSON.stringify(rows.slice(0, 40))}

Hướng dẫn trả lời:
- Luôn trả lời trực diện, tự nhiên, chuyên nghiệp bằng tiếng Việt (dùng gạch đầu dòng rõ ràng).
- Nếu câu hỏi mang tính đánh giá/đề xuất (như "cấp thiết cần bổ sung", "nên nhập thêm sách gì", "tình hình mượn trả thế nào"): hãy phân tích trực tiếp dựa trên số liệu thực tế vừa truy xuất (ví dụ chỉ rõ sách nào đã hết 0 quyển, sách nào còn dưới 3 quyển nhưng lượt mượn cao) và đưa ra khuyến nghị nhập bổ sung cụ thể cho thủ thư.
- Nếu câu hỏi liệt kê sách theo ngành/thể loại nhiều đầu sách (> 15 cuốn), hãy liệt kê đa dạng các đầu sách tiêu biểu (bao gồm cả sách lập trình/kỹ thuật và sách ứng dụng) kèm tổng số đầu sách & tổng số bản hiện có.
- Nếu câu hỏi hỏi số lượng ("mấy cuốn", "bao nhiêu"), nêu rõ từng đầu sách kèm số bản hiện có và cộng tổng chính xác.
- Không bao giờ nói "CSDL không có tiêu chí..." nếu đã có dữ liệu tồn kho/mượn trả liên quan, và không nhắc đến JSON hay câu lệnh SQL.`,
      0.2
    );

    res.json({
      reply: finalReply,
      sqlDebug: activeSql,
      usedFallback,
    });
  } catch (error) {
    console.error('❌ Lỗi Chat AI:', error);
    res.status(500).json({
      reply: `Lỗi kết nối AI: ${error.message}. Vui lòng kiểm tra lại GEMINI_API_KEY trong file .env hoặc đường truyền mạng!`,
    });
  }
});

module.exports = router;