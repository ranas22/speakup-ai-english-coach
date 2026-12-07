const { transcribeAudio, synthesizeSpeech } = require('./voiceService');

/**
 * Gentle, Zero-Jargon Voice Check for Word-Blocks, Survival Words, Sentence Frames & Syllables
 */
async function evaluateBeginnerSpeech(openai, { targetText, activityType, audioBuffer, mimeType }) {
  const spoken = await transcribeAudio(openai, audioBuffer, mimeType);
  if (!spoken) {
    return {
      spoken: '',
      score: 0,
      passed: false,
      feedbackHinglish: 'Awaaz thodi dheemi thi — mic ke paas aakar aaram se dobara bolo! 😊'
    };
  }

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.35,
    max_tokens: 160,
    messages: [
      {
        role: 'system',
        content: `You are a super kind, patient English speaking coach for a ZERO-LEVEL beginner from India.
Activity: ${activityType}
Compare TARGET phrase/word vs USER SPOKEN transcript.
NEVER use scary grammar terminology (no "past participle", "syntax", "auxiliary verb").
Give warm, encouraging 1-line feedback in simple Hinglish!
Return ONLY valid JSON:
{
  "score": 90,
  "passed": true,
  "feedbackHinglish": "Bahut badhiya! Aapne bilkul saaf aur confident bola! 🌟"
}`
      },
      { role: 'user', content: `TARGET: "${targetText}"\nUSER SPOKEN: "${spoken}"` }
    ]
  });

  let parsed = { score: 88, passed: true, feedbackHinglish: 'Shabaash! Bahut accha bola aapne! 🌟' };
  try {
    parsed = { ...parsed, ...JSON.parse(completion.choices[0]?.message?.content || '{}') };
  } catch {}

  return {
    spoken,
    score: Math.min(100, Math.max(0, Math.round(Number(parsed.score) || 85))),
    passed: Boolean(parsed.passed),
    feedbackHinglish: parsed.feedbackHinglish
  };
}

/**
 * Native-Language (Hindi/Hinglish) Guided AI Companion
 * Explains in simple Hindi/Hinglish and prompts the user to speak ONE short English phrase at a time,
 * gradually increasing English as confidenceStep grows (1..5+).
 */
async function runNativeCompanionTurn(openai, {
  confidenceStep = 1,
  history = [],
  userText = '',
  audioBuffer = null,
  mimeType = 'audio/webm',
  accent = 'US'
}) {
  const spoken = audioBuffer ? await transcribeAudio(openai, audioBuffer, mimeType) : String(userText || '').trim();
  const ratioGuide =
    confidenceStep <= 2
      ? 'Use 80% simple warm Hinglish + 20% very easy 2–4 word English phrase for the user to repeat.'
      : confidenceStep <= 4
      ? 'Use 55% simple Hinglish + 45% short everyday English sentences (4–6 words).'
      : 'Use 30% reassuring Hinglish + 70% simple friendly English as the learner is gaining confidence!';

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.65,
    max_tokens: 260,
    messages: [
      {
        role: 'system',
        content: `You are "Dost", a super warm, zero-pressure Native-Language Guided AI English Companion for someone who knows ZERO English.
Confidence Step: ${confidenceStep}
Language Balance Rule: ${ratioGuide}

Strict Rules:
1. NEVER use heavy grammar jargon. Never make the learner feel judged.
2. Praise every single attempt warmly in Hinglish (e.g., "Wah, bahut achha try!").
3. Prompt the user to speak ONLY ONE short, practical English phrase (2–6 words) next.
4. Keep "hinglishGuide" to 1–2 short friendly sentences.

Return ONLY valid JSON:
{
  "hinglishGuide": "Warm 1-2 sentence Hinglish explanation/praise + introducing the next tiny English phrase",
  "targetEnglishPhrase": "The ONE short English phrase the user should speak aloud now (e.g. 'Good morning, how are you?')",
  "phraseMeaning": "Simple Hindi/Hinglish meaning of that target phrase",
  "milestonePraise": "Optional short milestone celebration if confidenceStep is 3 or 5 (else null)"
}`
      },
      ...history.slice(-8).map(m => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || '')
      })),
      { role: 'user', content: spoken || 'Start my very first zero-level English speaking step!' }
    ]
  });

  let parsed = {};
  try {
    parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
  } catch {}

  const hinglishGuide = parsed.hinglishGuide || 'Namaste! Chalo aaj bilkul aasaan English se shuru karte hain. Mere saath ye chhota sa phrase bolo:';
  const targetEnglishPhrase = parsed.targetEnglishPhrase || 'Hello, my name is ...';
  const phraseMeaning = parsed.phraseMeaning || 'Namaste, mera naam ... hai';

  // Synthesize the target English phrase slowly (0.75x) so zero-level learners hear every syllable clearly
  const audioBase64 = await synthesizeSpeech(openai, {
    text: targetEnglishPhrase,
    accent,
    speed: 0.75
  });

  return {
    spoken,
    hinglishGuide,
    targetEnglishPhrase,
    phraseMeaning,
    milestonePraise: parsed.milestonePraise || null,
    nextConfidenceStep: confidenceStep + 1,
    audioBase64
  };
}

module.exports = {
  evaluateBeginnerSpeech,
  runNativeCompanionTurn
};
