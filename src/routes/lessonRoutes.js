const express = require('express');
const multer = require('multer');
const { repo } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');
const { getOpenAIClient } = require('../services/openaiClient');
const { synthesizeSpeech } = require('../services/voiceService');
const {
  evaluateRepeatTurn,
  evaluateGuidedPrompt,
  handleMiniConversationTurn,
  buildLessonSummary
} = require('../services/lessonService');

const router = express.Router();
router.use(requireVerifiedAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

// 1. List all 5 Modules + Lessons + Per-User Progress & Recommended Next Lesson
router.get('/modules', (req, res) => {
  const data = repo.listModulesWithProgress(req.user.id);
  res.json(data);
});

// 2. Get full 4-stage Lesson detail + user's saved stage progress
router.get('/:lessonId', (req, res) => {
  const detail = repo.getLessonDetail(req.params.lessonId, req.user.id);
  if (!detail) return res.status(404).json({ error: 'Lesson not found.' });
  res.json(detail);
});

// 3. Save stage progress so learner can resume seamlessly
router.post('/:lessonId/progress', (req, res) => {
  const { currentStage = 1 } = req.body || {};
  repo.saveLessonStageProgress(req.user.id, req.params.lessonId, currentStage);
  res.json({ ok: true });
});

// 4. Stage 2: Evaluate Listen & Repeat voice warm-up
router.post('/:lessonId/evaluate-repeat', upload.single('audio'), async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const targetSentence = req.body.targetSentence || '';
    if (!req.file || !req.file.buffer || req.file.buffer.length < 400) {
      return res.status(400).json({ error: 'Recording too short—please repeat the sentence clearly.' });
    }
    const result = await evaluateRepeatTurn(openai, {
      targetSentence,
      audioBuffer: req.file.buffer,
      mimeType: req.file.mimetype || 'audio/webm'
    });
    res.json(result);
  } catch (err) {
    console.error('evaluate-repeat error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not evaluate pronunciation.' });
  }
});

// 5. Stage 3: Evaluate Complete & Speak guided prompt
router.post('/:lessonId/evaluate-prompt', upload.single('audio'), async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const starter = req.body.starter || '';
    const userText = req.body.text || '';
    const result = await evaluateGuidedPrompt(openai, {
      starter,
      userText,
      audioBuffer: req.file?.buffer || null,
      mimeType: req.file?.mimetype || 'audio/webm'
    });
    res.json(result);
  } catch (err) {
    console.error('evaluate-prompt error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not evaluate your answer.' });
  }
});

// 6. Stage 4: Start Mini-Conversation (synthesizes opening question TTS)
router.post('/:lessonId/start-conversation', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const detail = repo.getLessonDetail(req.params.lessonId, req.user.id);
    if (!detail) return res.status(404).json({ error: 'Lesson not found.' });

    const stage4 = detail.steps.find(s => s.stage_number === 4);
    const mc = stage4?.content || {};
    const opening = mc.openingQuestion || "Let's practice! Ready for your first question?";
    const audioBase64 = await synthesizeSpeech(openai, {
      text: opening,
      accent: req.user.preferred_accent || 'US',
      voiceId: req.user.voice_id || 'nova',
      speed: req.user.speaking_speed || 1.0
    });

    res.json({
      reply: opening,
      hints: mc.hints || [],
      totalTurns: (mc.questions?.length || 3) + 1,
      audioBase64
    });
  } catch (err) {
    console.error('start-conversation error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not start mini-conversation.' });
  }
});

// 7. Stage 4: Mini-Conversation Turn (Voice or Hint Tap)
router.post('/:lessonId/conversation-turn', upload.single('audio'), async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const detail = repo.getLessonDetail(req.params.lessonId, req.user.id);
    if (!detail) return res.status(404).json({ error: 'Lesson not found.' });

    const stage1 = detail.steps.find(s => s.stage_number === 1);
    const stage4 = detail.steps.find(s => s.stage_number === 4);
    const questions = stage4?.content?.questions || [];
    const turnIndex = Number(req.body.turnIndex) || 0;
    const totalTurns = Math.min(4, Math.max(3, questions.length + 1));

    let history = [];
    try {
      history = JSON.parse(req.body.history || '[]');
    } catch {}

    const result = await handleMiniConversationTurn(openai, {
      lessonTitle: detail.lesson.title,
      keyPhrases: stage1?.content?.phrases || [],
      nextGuidedQuestion: questions[turnIndex] || null,
      turnIndex,
      totalTurns,
      history,
      userText: req.body.text || '',
      audioBuffer: req.file?.buffer || null,
      mimeType: req.file?.mimetype || 'audio/webm',
      accent: req.user.preferred_accent || 'US',
      speed: req.user.speaking_speed || 1.0
    });

    res.json(result);
  } catch (err) {
    console.error('conversation-turn error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not process conversation turn.' });
  }
});

// 8. Complete Lesson & Generate Instant Summary + XP + Next Lesson
router.post('/:lessonId/complete', async (req, res) => {
  try {
    const detail = repo.getLessonDetail(req.params.lessonId, req.user.id);
    if (!detail) return res.status(404).json({ error: 'Lesson not found.' });

    const { turnScores = [], userUtterances = [] } = req.body || {};
    const stage1 = detail.steps.find(s => s.stage_number === 1);
    const phrases = stage1?.content?.phrases || [];

    let openai = null;
    try {
      openai = getOpenAIClient(req);
    } catch {}

    const summary = openai
      ? await buildLessonSummary(openai, { lesson: detail.lesson, phrases, turnScores, userUtterances })
      : {
          score: 88,
          clarityHighlight: 'Great speaking completion across all 4 stages!',
          grammarHighlight: 'You practiced all key phrases smoothly.',
          actionableTips: ['Use 1–2 phrases from this lesson in real life today.'],
          badgeTitle: '🌟 Lesson Completed'
        };

    const saved = repo.completeLessonProgress(req.user.id, detail.lesson.id, {
      score: summary.score,
      feedback: summary
    });

    res.json({
      ok: true,
      xpEarned: saved.xpEarned,
      score: saved.score,
      phrasesPracticed: phrases.map(p => p.phrase),
      summary,
      nextLesson: detail.nextLesson
    });
  } catch (err) {
    console.error('complete lesson error:', err);
    res.status(500).json({ error: err.message || 'Could not complete lesson.' });
  }
});

module.exports = router;
