const express = require('express');
const multer = require('multer');
const { repo } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');
const { getOpenAIClient } = require('../services/openaiClient');
const { synthesizeSpeech } = require('../services/voiceService');
const { evaluateBeginnerSpeech, runNativeCompanionTurn } = require('../services/beginnerService');

const router = express.Router();
router.use(requireVerifiedAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

// 1. Get all Zero-Level Beginner activities + user's completion progress
router.get('/overview', (req, res) => {
  const overview = repo.getBeginnerOverview(req.user.id);
  res.json(overview);
});

// 2. Slow or Normal Audio Playback (supports 0.6x for syllable breakdown!)
router.post('/speak', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { text, speed = 0.7 } = req.body || {};
    if (!text) return res.status(400).json({ error: 'Text required.' });
    const audioBase64 = await synthesizeSpeech(openai, {
      text: String(text).slice(0, 300),
      accent: req.user.preferred_accent || 'US',
      voiceId: req.user.voice_id || 'nova',
      speed: Number(speed) || 0.7
    });
    res.json({ audioBase64 });
  } catch (err) {
    console.error('POST /api/beginner/speak error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Audio error.' });
  }
});

// 3. Gentle Voice Repeat Check for Word-Blocks, Survival Words, Sentence Frames & Syllables
router.post('/check-speech', upload.single('audio'), async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { targetText = '', activityType = 'word_blocks', itemId = '' } = req.body || {};
    if (!req.file || !req.file.buffer || req.file.buffer.length < 400) {
      return res.status(400).json({ error: 'Thoda aur clearly boliye—recording bahut chhoti thi.' });
    }
    const result = await evaluateBeginnerSpeech(openai, {
      targetText,
      activityType,
      audioBuffer: req.file.buffer,
      mimeType: req.file.mimetype || 'audio/webm'
    });
    if (itemId && result.score >= 50) {
      repo.recordBeginnerProgress(req.user.id, { activityType, itemId, score: result.score });
    }
    res.json(result);
  } catch (err) {
    console.error('POST /api/beginner/check-speech error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Speech check failed.' });
  }
});

// 4. Mark an activity item completed directly (e.g. after practicing)
router.post('/progress', (req, res) => {
  const { activityType, itemId, score = 90 } = req.body || {};
  if (!activityType || !itemId) return res.status(400).json({ error: 'activityType and itemId required' });
  repo.recordBeginnerProgress(req.user.id, { activityType, itemId, score });
  res.json({ ok: true });
});

// 5. Native-Language (Hindi/Hinglish) Guided AI Companion Turn
router.post('/companion-turn', upload.single('audio'), async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const confidenceStep = Math.max(1, Number(req.body.confidenceStep) || 1);
    let history = [];
    try {
      history = JSON.parse(req.body.history || '[]');
    } catch {}

    const result = await runNativeCompanionTurn(openai, {
      confidenceStep,
      history,
      userText: req.body.text || '',
      audioBuffer: req.file?.buffer || null,
      mimeType: req.file?.mimetype || 'audio/webm',
      accent: req.user.preferred_accent || 'US'
    });

    if (result.spoken) {
      repo.recordBeginnerProgress(req.user.id, {
        activityType: 'ai_companion',
        itemId: `step-${confidenceStep}`,
        score: 92
      });
    }

    res.json(result);
  } catch (err) {
    console.error('POST /api/beginner/companion-turn error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Companion error.' });
  }
});

module.exports = router;
