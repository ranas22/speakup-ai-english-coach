const express = require('express');
const multer = require('multer');
const { repo } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');
const { getOpenAIClient } = require('../services/openaiClient');
const {
  getStarterForSession,
  transcribeAudio,
  synthesizeSpeech,
  generateCoachReply,
  evaluateShadowingTurn
} = require('../services/voiceService');
const { analyzeUserUtterance, extractFillerWords, calculateWpm } = require('../services/grammarService');
const { generatePostSessionReport } = require('../services/reportService');

const router = express.Router();
router.use(requireVerifiedAuth);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }
});

// 1. Start a new voice practice session
router.post('/start', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const {
      mode = 'free_talk',
      scenario = 'daily',
      level = 'beginner',
      accent = 'US',
      voiceId = null,
      speed = 1.0
    } = req.body || {};

    repo.updateUser(req.user.id, {
      english_level: level,
      preferred_accent: accent,
      speaking_speed: Number(speed) || 1.0
    });

    const session = repo.createSession({ userId: req.user.id, mode, scenario });
    const starter = getStarterForSession(mode, scenario);

    const coachTranscript = repo.addTranscript({
      sessionId: session.id,
      role: 'assistant',
      content: starter.reply
    });

    const audioBase64 = await synthesizeSpeech(openai, {
      text: starter.reply,
      accent,
      voiceId,
      speed
    });

    res.json({
      session,
      transcriptId: coachTranscript.id,
      reply: starter.reply,
      hints: starter.hints,
      targetSentence: starter.targetSentence || null,
      audioBase64
    });
  } catch (err) {
    console.error('POST /api/sessions/start error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not start session.' });
  }
});

// 2. Low-Latency Voice Turn (STT -> Conversational Reply + TTS). Grammar runs asynchronously via /analyze-turn!
router.post('/:sessionId/voice-turn', upload.single('audio'), async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { sessionId } = req.params;
    const session = repo.getSession(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found.' });

    if (!req.file || !req.file.buffer || req.file.buffer.length < 400) {
      return res.status(400).json({ error: 'Audio was too short or empty. Please try speaking again.' });
    }

    const {
      level = 'beginner',
      accent = 'US',
      voiceId = null,
      speed = 1.0,
      audioDurationSec = null,
      targetSentence = ''
    } = req.body;

    const userText = await transcribeAudio(openai, req.file.buffer, req.file.mimetype || 'audio/webm');
    if (!userText) {
      return res.status(400).json({ error: 'Could not detect clear speech. Please check your mic and try again.' });
    }

    const durSec = audioDurationSec ? Number(audioDurationSec) : null;
    const wpm = calculateWpm(userText, durSec);
    const fillerWords = extractFillerWords(userText);

    const userTranscript = repo.addTranscript({
      sessionId,
      role: 'user',
      content: userText,
      audioDurationSec: durSec,
      wpm,
      fillerWords
    });

    // Shadowing Mode branch
    if (session.mode === 'shadowing' && targetSentence) {
      const shadowResult = await evaluateShadowingTurn(openai, {
        targetSentence,
        userSpoken: userText,
        accent,
        voiceId,
        speed
      });
      repo.addTranscript({
        sessionId,
        role: 'assistant',
        content: shadowResult.reply
      });
      return res.json({
        userTranscriptId: userTranscript.id,
        userText,
        wpm,
        fillerWords,
        shadowing: shadowResult,
        reply: shadowResult.reply,
        hints: shadowResult.hints,
        targetSentence: shadowResult.nextSentence,
        audioBase64: shadowResult.audioBase64
      });
    }

    // Standard Conversational Modes (Free Talk, Roleplay, Guided 5-Min Lesson)
    const history = repo.getSessionTranscripts(sessionId).slice(0, -1); // exclude just-added user msg
    const weaknesses = repo.getWeaknessSummary(req.user.id);

    const coachTurn = await generateCoachReply(openai, {
      userText,
      history,
      mode: session.mode,
      scenario: session.scenario,
      level,
      accent,
      voiceId,
      speed,
      weaknesses
    });

    const coachTranscript = repo.addTranscript({
      sessionId,
      role: 'assistant',
      content: coachTurn.reply
    });

    res.json({
      userTranscriptId: userTranscript.id,
      coachTranscriptId: coachTranscript.id,
      userText,
      wpm,
      fillerWords,
      reply: coachTurn.reply,
      hints: coachTurn.hints,
      audioBase64: coachTurn.audioBase64
    });
  } catch (err) {
    console.error('POST /voice-turn error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Voice processing failed.' });
  }
});

// 3. Text Turn (for Hint tap or typing fallback)
router.post('/:sessionId/text-turn', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { sessionId } = req.params;
    const session = repo.getSession(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found.' });

    const { text, level = 'beginner', accent = 'US', voiceId = null, speed = 1.0 } = req.body || {};
    const userText = String(text || '').trim();
    if (!userText) return res.status(400).json({ error: 'Please say or type a message.' });

    const fillerWords = extractFillerWords(userText);
    const userTranscript = repo.addTranscript({
      sessionId,
      role: 'user',
      content: userText,
      fillerWords
    });

    const history = repo.getSessionTranscripts(sessionId).slice(0, -1);
    const weaknesses = repo.getWeaknessSummary(req.user.id);

    const coachTurn = await generateCoachReply(openai, {
      userText,
      history,
      mode: session.mode,
      scenario: session.scenario,
      level,
      accent,
      voiceId,
      speed,
      weaknesses
    });

    const coachTranscript = repo.addTranscript({
      sessionId,
      role: 'assistant',
      content: coachTurn.reply
    });

    res.json({
      userTranscriptId: userTranscript.id,
      coachTranscriptId: coachTranscript.id,
      userText,
      wpm: null,
      fillerWords,
      reply: coachTurn.reply,
      hints: coachTurn.hints,
      audioBase64: coachTurn.audioBase64
    });
  } catch (err) {
    console.error('POST /text-turn error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not process reply.' });
  }
});

// 4. Async Inline Grammar & Fluency Analyzer (called in parallel right after voice-turn returns)
router.post('/:sessionId/analyze-turn', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { sessionId } = req.params;
    const session = repo.getSession(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found.' });

    const { transcriptId, userText, previousCoachText = '', audioDurationSec = null, level = 'beginner' } = req.body || {};
    if (!userText) return res.status(400).json({ error: 'userText required' });

    const analysis = await analyzeUserUtterance(openai, {
      userId: req.user.id,
      sessionId,
      transcriptId,
      userText,
      previousCoachText,
      audioDurationSec,
      level,
      mode: session.mode,
      scenario: session.scenario
    });

    res.json({ transcriptId, analysis });
  } catch (err) {
    console.error('POST /analyze-turn error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Grammar analysis failed.' });
  }
});

// 5. End Call & Generate Post-Session Scorecard Report
router.post('/:sessionId/end', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { sessionId } = req.params;
    const { durationSeconds = 60 } = req.body || {};

    const result = await generatePostSessionReport(openai, {
      sessionId,
      durationSeconds,
      userId: req.user.id
    });

    res.json(result);
  } catch (err) {
    console.error('POST /end error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not generate session report.' });
  }
});

// 6. Standalone TTS (Listen to corrected sentence, better alternative, or hint)
router.post('/tts', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { text, accent = 'US', voiceId = null, speed = 1.0 } = req.body || {};
    if (!text) return res.status(400).json({ error: 'Text required.' });

    const audioBase64 = await synthesizeSpeech(openai, { text, accent, voiceId, speed });
    res.json({ audioBase64 });
  } catch (err) {
    console.error('POST /tts error:', err);
    res.status(err.status || 500).json({ error: err.message || 'TTS failed.' });
  }
});

module.exports = router;
