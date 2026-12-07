const { repo } = require('../db/database');
const { buildAsyncGrammarAnalyzerPrompt } = require('./prompts');

const FILLER_REGEX = /\b(um+|uh+|ah+|er+|hmm+|like|basically|actually|you know|i mean|kind of|sort of)\b/gi;

function extractFillerWords(text) {
  const matches = String(text || '').match(FILLER_REGEX);
  if (!matches) return [];
  return matches.map(w => w.toLowerCase());
}

function calculateWpm(text, durationSec) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  if (!durationSec || durationSec < 0.8 || words === 0) return null;
  return Math.min(260, Math.max(25, Math.round((words / durationSec) * 60)));
}

/**
 * Runs asynchronously after the voice reply is already streaming/playing,
 * so grammar analysis never blocks conversational latency.
 */
async function analyzeUserUtterance(openai, {
  userId = repo.DEFAULT_USER_ID,
  sessionId,
  transcriptId,
  userText,
  previousCoachText = '',
  audioDurationSec = null,
  level = 'beginner',
  mode = 'free_talk',
  scenario = 'daily'
}) {
  const fillerWords = extractFillerWords(userText);
  const wpm = calculateWpm(userText, audioDurationSec);

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.3,
    max_tokens: 320,
    messages: [
      { role: 'system', content: buildAsyncGrammarAnalyzerPrompt({ level, mode, scenario }) },
      {
        role: 'user',
        content: `Coach asked: "${previousCoachText || '(session start)'}"\nUser said: "${userText}"`
      }
    ]
  });

  let parsed = {};
  try {
    parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
  } catch {
    parsed = {
      isNaturalAndCorrect: true,
      correctedSentence: null,
      betterAlternative: null,
      quickTip: 'Clear and easy to understand!',
      mistakeCategory: 'none',
      grammarScore: 85,
      fluencyScore: 85
    };
  }

  const analysis = {
    isNaturalAndCorrect: Boolean(parsed.isNaturalAndCorrect),
    correctedSentence: parsed.isNaturalAndCorrect ? null : (parsed.correctedSentence || null),
    betterAlternative: parsed.betterAlternative || null,
    quickTip: parsed.quickTip || 'Good job keeping the conversation flowing!',
    mistakeCategory: parsed.mistakeCategory || 'none',
    grammarScore: Number.isFinite(parsed.grammarScore) ? parsed.grammarScore : 80,
    fluencyScore: Number.isFinite(parsed.fluencyScore) ? parsed.fluencyScore : 80,
    wpm,
    fillerWords,
    fillerCount: fillerWords.length
  };

  // Persist to Transcripts row
  if (transcriptId) {
    repo.updateTranscriptCorrection(transcriptId, {
      wpm,
      fillerWords,
      correction: analysis
    });
  }

  // Persist mistake to Personalized Weakness Memory (MistakeLogs)
  if (!analysis.isNaturalAndCorrect && analysis.correctedSentence) {
    repo.logMistake({
      userId,
      sessionId,
      category: analysis.mistakeCategory !== 'none' ? analysis.mistakeCategory : 'grammar',
      originalText: userText,
      correctedText: analysis.correctedSentence,
      betterAlternative: analysis.betterAlternative,
      quickTip: analysis.quickTip
    });
  }

  // Persist upgraded vocabulary if provided
  const v = parsed.vocabularyItem;
  if (v && v.wordOrPhrase && v.meaning) {
    repo.addVocabulary({
      userId,
      sessionId,
      wordOrPhrase: v.wordOrPhrase,
      meaning: v.meaning,
      exampleSentence: v.exampleSentence || analysis.betterAlternative || '',
      source: mode === 'guided_lesson' ? 'lesson' : 'session'
    });
  }

  return analysis;
}

module.exports = {
  extractFillerWords,
  calculateWpm,
  analyzeUserUtterance
};
