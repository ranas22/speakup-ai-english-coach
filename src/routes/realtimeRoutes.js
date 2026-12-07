const express = require('express');
const { repo } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');
const { resolveApiKey } = require('../services/openaiClient');
const { createRealtimeSessionToken } = require('../services/voiceService');

const router = express.Router();
router.use(requireVerifiedAuth);

// Ephemeral WebRTC token for OpenAI Realtime API (optional ultra-low-latency direct Speech-to-Speech)
router.post('/session', async (req, res) => {
  try {
    const apiKey = resolveApiKey(req);
    const { mode = 'free_talk', scenario = 'daily', level = 'beginner', accent = 'US', voiceId = null } = req.body || {};
    const weaknesses = repo.getWeaknessSummary(req.user.id);
    const tokenData = await createRealtimeSessionToken(apiKey, {
      mode,
      scenario,
      level,
      accent,
      voiceId,
      weaknesses
    });
    res.json(tokenData);
  } catch (err) {
    console.error('POST /api/realtime/session error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not initialize Realtime WebRTC session.' });
  }
});

module.exports = router;
