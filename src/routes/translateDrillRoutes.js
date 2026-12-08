const express = require('express');
const multer = require('multer');
const { repo } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');
const { getOpenAIClient } = require('../services/openaiClient');
const { transcribeAudio, synthesizeSpeech } = require('../services/voiceService');

const router = express.Router();
router.use(requireVerifiedAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

const LEVEL_RULES = {
  easy: 'EASY level (A1-A2): Short, super practical 3–6 word everyday Indian daily-life sentence (water, home, food, greetings, simple present/future).',
  medium: 'MEDIUM level (B1): Natural 7–12 word everyday/office/travel/past-tense sentence with polite requests, reasons ("because"), or plans.',
  hard: 'HARD level (B2-C1): Polished 11–18 word workplace, interview, conditional ("if..."), diplomatic disagreement, or idiomatic real-life sentence.'
};

const TOPIC_POOLS = [
  'daily routine & home life',
  'office meeting & work updates',
  'talking with friends & family',
  'ordering food & restaurants',
  'travel, cab, train & airport',
  'job interview & career',
  'health, doctor & feelings',
  'shopping, money & phone calls',
  'weather, weekend plans & movies',
  'polite requests, apologies & favors'
];

// 1. Generate an UNLIMITED random Hindi -> English speaking challenge
router.post('/next', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { difficulty = 'easy', recentPrompts = [] } = req.body || {};
    const levelKey = ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'easy';
    const randomTopic = TOPIC_POOLS[Math.floor(Math.random() * TOPIC_POOLS.length)];
    const avoidList = Array.isArray(recentPrompts) ? recentPrompts.slice(-12).join(' | ') : '';

    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      temperature: 0.95,
      max_tokens: 240,
      messages: [
        {
          role: 'system',
          content: `You generate fresh, natural, realistic Hindi speaking translation challenges for Indian learners practicing spoken English.
Difficulty: ${LEVEL_RULES[levelKey]}
Topic focus: ${randomTopic}
Avoid repeating any of these recent sentences: ${avoidList || 'none'}

Return ONLY valid JSON:
{
  "hindi": "Natural everyday Hindi sentence in Devanagari script (e.g. मुझे थोड़ा पानी चाहिए।)",
  "hinglish": "Exact same sentence written in simple Hinglish/Roman Hindi (e.g. Mujhe thoda paani chahiye.)",
  "idealEnglish": "Most natural, fluent spoken English translation",
  "hintWords": ["2-3 helpful English keywords"],
  "topicTag": "Short 1-2 word topic label (e.g. Daily Life, Office, Travel)"
}`
        },
        { role: 'user', content: `Generate 1 brand-new ${levelKey.toUpperCase()} Hindi sentence on "${randomTopic}".` }
      ]
    });

    const parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
    if (!parsed.hinglish || !parsed.idealEnglish) {
      throw new Error('Could not generate sentence, please tap Next.');
    }

    res.json({
      ok: true,
      difficulty: levelKey,
      prompt: {
        hindi: parsed.hindi || parsed.hinglish,
        hinglish: parsed.hinglish,
        idealEnglish: parsed.idealEnglish,
        hintWords: Array.isArray(parsed.hintWords) ? parsed.hintWords.slice(0, 4) : [],
        topicTag: parsed.topicTag || 'Daily Life'
      }
    });
  } catch (err) {
    console.error('POST /api/translate-drill/next error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not generate next sentence.' });
  }
});

// 2. Evaluate user's spoken (or typed) English translation
router.post('/check', upload.single('audio'), async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { hindi = '', hinglish = '', idealEnglish = '', difficulty = 'easy', text = '' } = req.body || {};

    let spoken = String(text || '').trim();
    if (req.file && req.file.buffer && req.file.buffer.length >= 400) {
      spoken = await transcribeAudio(openai, req.file.buffer, req.file.mimetype || 'audio/webm');
    }

    if (!spoken) {
      return res.status(400).json({ error: 'Awaaz clear nahi aayi—mic daba kar English mein bolo!' });
    }

    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      temperature: 0.3,
      max_tokens: 260,
      messages: [
        {
          role: 'system',
          content: `You are an encouraging English speaking evaluator for Indian learners doing a Hindi-to-English speaking translation drill.
Compare the HINDI meaning vs what the USER SPOKE in English.
Accept ANY natural, accurate English phrasing (it does NOT need to match idealEnglish word-for-word!).

Return ONLY valid JSON:
{
  "score": 88,
  "isCorrect": true,
  "bestEnglish": "The cleanest, most natural spoken English translation",
  "betterAlternative": "Optional even smoother native way to say it (or null)",
  "hinglishTip": "Short warm 1-sentence feedback in simple Hinglish praising them or explaining 1 quick grammar/word fix."
}
Rules:
- score: integer 0-100.
- isCorrect: true if score >= 70.`
        },
        {
          role: 'user',
          content: `HINDI: "${hindi}" (${hinglish})\nREFERENCE ENGLISH: "${idealEnglish}"\nUSER SPOKE IN ENGLISH: "${spoken}"`
        }
      ]
    });

    let parsed = {
      score: 80,
      isCorrect: true,
      bestEnglish: idealEnglish,
      betterAlternative: null,
      hinglishTip: 'Bahut badhiya try! Natural aur clear laga.'
    };
    try {
      parsed = { ...parsed, ...JSON.parse(completion.choices[0]?.message?.content || '{}') };
    } catch {}

    const score = Math.min(100, Math.max(0, Math.round(Number(parsed.score) || 80)));
    const isCorrect = score >= 70;
    const bestEnglish = parsed.bestEnglish || idealEnglish;

    // Synthesize the best English version with Free Edge Neural TTS so user can hear & shadow!
    const audioBase64 = await synthesizeSpeech(openai, {
      text: bestEnglish,
      accent: req.user.preferred_accent || 'US',
      voiceId: req.user.voice_id || 'nova',
      speed: req.user.speaking_speed || 1.0
    }).catch(() => null);

    // Record daily speaking activity & weakness if score < 75
    repo.recordDailyActivity(req.user.id, { speakingSeconds: 20, microPromptsCompleted: 1 });
    if (!isCorrect && bestEnglish) {
      repo.logMistake({
        userId: req.user.id,
        category: 'translation',
        originalText: spoken,
        correctedText: bestEnglish,
        betterAlternative: parsed.betterAlternative,
        quickTip: parsed.hinglishTip
      });
    }

    res.json({
      ok: true,
      spoken,
      score,
      isCorrect,
      bestEnglish,
      betterAlternative: parsed.betterAlternative || null,
      hinglishTip: parsed.hinglishTip,
      difficulty,
      audioBase64
    });
  } catch (err) {
    console.error('POST /api/translate-drill/check error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not evaluate translation.' });
  }
});

module.exports = router;
