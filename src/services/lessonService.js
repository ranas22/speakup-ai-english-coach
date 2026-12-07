const { transcribeAudio, synthesizeSpeech } = require('./voiceService');

/**
 * Stage 2: Listen & Repeat Warm-Up Evaluation
 */
async function evaluateRepeatTurn(openai, { targetSentence, audioBuffer, mimeType }) {
  const spoken = await transcribeAudio(openai, audioBuffer, mimeType);
  if (!spoken) {
    return {
      spoken: '',
      score: 0,
      passed: false,
      tip: 'Awaaz clear nahi aayi—mic ke paas bol kar dobara try karo!'
    };
  }

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.3,
    max_tokens: 180,
    messages: [
      {
        role: 'system',
        content: `You are a warm pronunciation warm-up coach for Indian English learners.
Compare TARGET sentence vs USER SPOKEN transcript.
Return ONLY valid JSON:
{
  "score": 88,
  "passed": true,
  "tip": "1 short encouraging sentence (can include friendly Hinglish) noting clarity or 1 word to stress better."
}
Set passed=true if score >= 65.`
      },
      { role: 'user', content: `TARGET: "${targetSentence}"\nUSER SPOKEN: "${spoken}"` }
    ]
  });

  let parsed = { score: 85, passed: true, tip: 'Clear and smooth! Great warm-up.' };
  try {
    parsed = { ...parsed, ...JSON.parse(completion.choices[0]?.message?.content || '{}') };
  } catch {}

  return {
    spoken,
    score: Math.min(100, Math.max(0, Math.round(Number(parsed.score) || 80))),
    passed: Boolean(parsed.passed),
    tip: parsed.tip
  };
}

/**
 * Stage 3: Complete & Speak (Guided Prompt Evaluation)
 */
async function evaluateGuidedPrompt(openai, { starter, userText, audioBuffer, mimeType }) {
  const spoken = audioBuffer ? await transcribeAudio(openai, audioBuffer, mimeType) : String(userText || '').trim();
  if (!spoken) {
    return {
      spoken: '',
      score: 0,
      corrected: null,
      tip: 'Mic daba kar apna sentence poora bolo!'
    };
  }

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.35,
    max_tokens: 220,
    messages: [
      {
        role: 'system',
        content: `You are a supportive English speaking tutor evaluating a guided sentence-completion response.
The user was given a fill-in-the-blank starter and spoke their personal answer aloud.
Return ONLY valid JSON:
{
  "score": 86,
  "isNatural": true,
  "corrected": "Grammatically smooth version of what they said (or null if already natural)",
  "tip": "1 crisp encouraging sentence in simple English/Hinglish praising them or explaining 1 quick fix."
}`
      },
      { role: 'user', content: `PROMPT STARTER: "${starter}"\nUSER SPOKE: "${spoken}"` }
    ]
  });

  let parsed = { score: 85, isNatural: true, corrected: null, tip: 'Great personal sentence!' };
  try {
    parsed = { ...parsed, ...JSON.parse(completion.choices[0]?.message?.content || '{}') };
  } catch {}

  return {
    spoken,
    score: Math.min(100, Math.max(0, Math.round(Number(parsed.score) || 82))),
    isNatural: Boolean(parsed.isNatural),
    corrected: parsed.isNatural ? null : parsed.corrected,
    tip: parsed.tip
  };
}

/**
 * Stage 4: Adaptive Interactive Mini-Conversation Turn
 */
async function handleMiniConversationTurn(openai, {
  lessonTitle,
  keyPhrases = [],
  nextGuidedQuestion = null,
  turnIndex = 0,
  totalTurns = 3,
  history = [],
  userText = '',
  audioBuffer = null,
  mimeType = 'audio/webm',
  accent = 'US',
  speed = 1.0
}) {
  const spoken = audioBuffer ? await transcribeAudio(openai, audioBuffer, mimeType) : String(userText || '').trim();
  if (!spoken) {
    const err = new Error('Could not hear clear speech. Please try again or tap a Hint Reply Card.');
    err.status = 400;
    throw err;
  }

  const isFinalTurn = turnIndex + 1 >= totalTurns;
  const phrasesList = keyPhrases.map(p => p.phrase).join(' | ');

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.65,
    max_tokens: 260,
    messages: [
      {
        role: 'system',
        content: `You are an encouraging AI English Coach running Stage 4 (Interactive Mini-Conversation) of the lesson "${lessonTitle}".
Target key phrases: ${phrasesList}

Rules:
- Keep your spoken reply warm and concise (2 short sentences max).
- If the learner struggled or used Hinglish, gently model the smooth English phrasing without lecturing, then encourage them.
- ${isFinalTurn
    ? 'This is the FINAL turn! Praise their effort warmly and tell them they are ready to view their Lesson Summary.'
    : `Smoothly ask this next topic question (or adapt it naturally): "${nextGuidedQuestion || 'Tell me a little more about that!'}"`
  }

Return ONLY valid JSON:
{
  "reply": "Your 2-sentence warm spoken response",
  "inlineTip": "1 short encouraging tip or quick phrasing upgrade for what the user just said",
  "turnScore": 85,
  "hints": ["Natural hint reply 1", "Natural hint reply 2", "Natural hint reply 3"]
}`
      },
      ...history.slice(-8).map(m => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || '')
      })),
      { role: 'user', content: spoken }
    ]
  });

  let parsed = {};
  try {
    parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
  } catch {}

  const reply = parsed.reply || (isFinalTurn
    ? "Fantastic job completing this mini-conversation! You sounded much more confident—let's check your lesson summary!"
    : nextGuidedQuestion || "That's great! Could you tell me a little more?");
  const hints = isFinalTurn ? [] : (Array.isArray(parsed.hints) && parsed.hints.length ? parsed.hints.slice(0, 3) : [
    'Yes, I really enjoy practicing this topic.',
    'That is a good question—in my view...',
    'Sure, let me share a quick example.'
  ]);

  const audioBase64 = await synthesizeSpeech(openai, { text: reply, accent, speed });

  return {
    spoken,
    reply,
    inlineTip: parsed.inlineTip || 'Nice effort! Keep speaking smoothly.',
    turnScore: Math.min(100, Math.max(0, Math.round(Number(parsed.turnScore) || 85))),
    hints,
    isFinalTurn,
    audioBase64
  };
}

/**
 * Lesson Completion Instant Summary
 */
async function buildLessonSummary(openai, { lesson, phrases = [], turnScores = [], userUtterances = [] }) {
  const avgScore = turnScores.length
    ? Math.round(turnScores.reduce((a, b) => a + b, 0) / turnScores.length)
    : 86;

  if (!userUtterances.length) {
    return {
      score: avgScore,
      clarityHighlight: 'You completed all 4 guided stages smoothly!',
      grammarHighlight: 'Great job practicing structured sentence patterns aloud.',
      actionableTips: [
        'Use at least one key phrase from this lesson in real life today.',
        'Repeat Stage 2 tomorrow morning for 2 minutes to lock in pronunciation.'
      ],
      badgeTitle: avgScore >= 85 ? '🌟 Fluent Finisher' : '🎯 Lesson Completed'
    };
  }

  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      temperature: 0.4,
      max_tokens: 240,
      messages: [
        {
          role: 'system',
          content: `Generate a concise, encouraging Instant Lesson Summary for the lesson "${lesson.title}".
Return ONLY valid JSON:
{
  "clarityHighlight": "1 short sentence praising their clarity/speaking effort",
  "grammarHighlight": "1 short sentence noting a grammar or phrasing win/improvement",
  "actionableTips": ["Actionable tip 1", "Actionable tip 2"],
  "badgeTitle": "Short celebratory badge with 1 emoji (e.g. '🌟 Smooth Speaker')"
}`
        },
        {
          role: 'user',
          content: `Lesson phrases: ${phrases.map(p => p.phrase).join('; ')}\nUser spoken utterances during lesson:\n${userUtterances.join('\n')}`
        }
      ]
    });
    const parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
    return {
      score: avgScore,
      clarityHighlight: parsed.clarityHighlight || 'Clear, steady voice delivery throughout the lesson!',
      grammarHighlight: parsed.grammarHighlight || 'Good structure and natural phrasing.',
      actionableTips: Array.isArray(parsed.actionableTips) && parsed.actionableTips.length
        ? parsed.actionableTips.slice(0, 2)
        : ['Use these phrases in a real conversation today!', 'Pause gently instead of rushing.'],
      badgeTitle: parsed.badgeTitle || '🌟 Lesson Mastered'
    };
  } catch {
    return {
      score: avgScore,
      clarityHighlight: 'Strong speaking completion across all 4 stages!',
      grammarHighlight: 'You practiced natural sentence templates effectively.',
      actionableTips: ['Try using 2 of these phrases today.', 'Keep your daily streak going!'],
      badgeTitle: '🎯 Lesson Completed'
    };
  }
}

module.exports = {
  evaluateRepeatTurn,
  evaluateGuidedPrompt,
  handleMiniConversationTurn,
  buildLessonSummary
};
