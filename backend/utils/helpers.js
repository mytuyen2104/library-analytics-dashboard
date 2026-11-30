const fs = require('fs');
const path = require('path');

const HISTORY_FILE = path.join(__dirname, '..', 'inventory-history.json');

// Đọc lịch sử nhập kho từ file JSON
function readInventoryHistory() {
  try {
    if (!fs.existsSync(HISTORY_FILE)) return [];
    return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {
    return [];
  }
}

// Ghi thêm 1 dòng lịch sử nhập kho
function appendInventoryHistory(entry) {
  const history = readInventoryHistory();
  history.unshift(entry);
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');
}

// Ghi đè toàn bộ lịch sử nhập kho
function writeInventoryHistory(history) {
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');
}

// Sinh mã tự động VARCHAR(10) tiếp theo (VD: M0802, S0121, DG0081)
async function generateNextId(pool, tableName, idColumn, prefix) {
  const prefixLen = prefix.length;
  const result = await pool.request().query(`
    SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(LTRIM(RTRIM(${idColumn})), ${prefixLen + 1}, 20) AS INT)), 0) AS maxNum
    FROM dbo.${tableName}
    WHERE LTRIM(RTRIM(${idColumn})) LIKE '${prefix}[0-9]%'
      AND TRY_CAST(SUBSTRING(LTRIM(RTRIM(${idColumn})), ${prefixLen + 1}, 20) AS INT) IS NOT NULL
  `);
  const nextNum = (result.recordset[0]?.maxNum || 0) + 1;
  return `${prefix}${String(nextNum).padStart(4, '0')}`;
}

// Đồng bộ các phiếu chưa trả quá 60 ngày thành 'Quá hạn' và điền hạn trả dự kiến nếu còn NULL
async function syncOverdueLoans(pool) {
  await pool.request().query(`
    UPDATE dbo.MuonTra
    SET NgayTra = DATEADD(DAY, 60, NgayMuon)
    WHERE TrangThai <> N'Đã trả' AND NgayTra IS NULL;

    UPDATE dbo.MuonTra
    SET TrangThai = N'Quá hạn'
    WHERE TrangThai IN (N'Chưa trả', N'Đang mượn')
      AND ISNULL(NgayTra, DATEADD(DAY, 60, NgayMuon)) < CAST(GETDATE() AS DATE);
  `);
}

module.exports = {
  readInventoryHistory,
  appendInventoryHistory,
  writeInventoryHistory,
  generateNextId,
  syncOverdueLoans,
};