require('dotenv').config();
const http = require('http');
const express = require('express');
const path = require('path');
const { Server } = require('socket.io');

const { hasServerApiKey, hasGroqApiKey } = require('./src/services/openaiClient');
const { startHourlyScheduler } = require('./src/services/notificationService');
const { attachSocketServer } = require('./src/services/socketService');
const { db, restoreFromCloud, backupToCloudNow } = require('./src/db/database');

const authRoutes = require('./src/routes/authRoutes');
const chatRoutes = require('./src/routes/chatRoutes');
const sessionRoutes = require('./src/routes/sessionRoutes');
const realtimeRoutes = require('./src/routes/realtimeRoutes');
const notificationRoutes = require('./src/routes/notificationRoutes');
const progressRoutes = require('./src/routes/progressRoutes');
const lessonRoutes = require('./src/routes/lessonRoutes');
const beginnerRoutes = require('./src/routes/beginnerRoutes');
const translateDrillRoutes = require('./src/routes/translateDrillRoutes');
const dotnetInterviewRoutes = require('./src/routes/dotnetInterviewRoutes');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 5e6,
  pingInterval: 20000,
  pingTimeout: 25000
});

app.set('io', io);
attachSocketServer(io);

const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '12mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Health & Config status
app.get('/api/health', (req, res) => {
  const groqActive = hasGroqApiKey();
  res.json({
    ok: true,
    hasServerKey: hasServerApiKey(),
    aiProvider: groqActive ? 'Groq Free' : 'OpenAI',
    ttsProvider: 'Edge Neural (Free)',
    timestamp: new Date().toISOString()
  });
});

// Auth & Verified Members Chat Routes
app.use('/api/auth', authRoutes);
app.use('/api/chat', chatRoutes);

// AI Voice Coach Routes
app.use('/api/sessions', sessionRoutes);
app.use('/api/realtime', realtimeRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/progress', progressRoutes);
app.use('/api/lessons', lessonRoutes);
app.use('/api/beginner', beginnerRoutes);
app.use('/api/translate-drill', translateDrillRoutes);
app.use('/api/dotnet-interview', dotnetInterviewRoutes);

// Boot: Restore permanent cloud state from Firebase before accepting traffic
async function boot() {
  await restoreFromCloud(db);
  await startHourlyScheduler();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SpeakUp AI (Voice Coach + Verified Chat + P2P Calls + Cloud Sync) running on port ${PORT}`);
  });
}

// Graceful shutdown flush so Render sleep/redeploy never loses a single message
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    console.log(`[CloudSync] Received ${sig}, flushing final backup to Firebase...`);
    await backupToCloudNow(db);
    process.exit(0);
  });
}

boot();
