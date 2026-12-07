require('dotenv').config();
const express = require('express');
const cors = require('cors');

const bookRoutes = require('./routes/bookRoutes');
const readerRoutes = require('./routes/readerRoutes');
const loanRoutes = require('./routes/loanRoutes');
const authRoutes = require('./routes/authRoutes');
const chatRoutes = require('./routes/chatRoutes');
const overdueRoutes = require('./routes/overdueRoutes');
const reservationRoutes = require('./routes/reservationRoutes');
const stocktakingRoutes = require('./routes/stocktakingRoutes');
const procurementRoutes = require('./routes/procurementRoutes');
const readerPortalRoutes = require('./routes/readerPortalRoutes');//độc giả portal

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api/sach', bookRoutes);
app.use('/api/doc-gia', readerRoutes);
app.use('/api/muon-tra', loanRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/qua-han', overdueRoutes);
app.use('/api/dat-truoc', reservationRoutes);
app.use('/api/kiem-ke', stocktakingRoutes);
app.use('/api/dot-nhap', procurementRoutes);
app.use('/api/reader-portal', readerPortalRoutes);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Library API running on port ${PORT}`));