const { repo } = require('../db/database');
const { buildSessionReportPrompt } = require('./prompts');

async function generatePostSessionReport(openai, { sessionId, durationSeconds = 60, userId = repo.DEFAULT_USER_ID }) {
  const session = repo.getSession(sessionId);
  if (!session) {
    const err = new Error('Session not found.');
    err.status = 404;
    throw err;
  }

  const user = repo.getUser(userId);
  const transcripts = repo.getSessionTranscripts(sessionId);
  const userTurns = transcripts.filter(t => t.role === 'user');

  // Compute aggregate WPM & filler words
  const wpms = userTurns.map(t => t.wpm).filter(Boolean);
  const avgWpm = wpms.length ? Math.round(wpms.reduce((a, b) => a + b, 0) / wpms.length) : null;
  const totalFillerWords = userTurns.reduce((sum, t) => sum + (t.fillerWords?.length || 0), 0);

  if (userTurns.length === 0) {
    const emptyReport = {
      grammarAccuracyScore: 0,
      fluencyConfidenceScore: 0,
      top3RecurringMistakes: [],
      newVocabularyLearned: [],
      coachPraise: 'Session ended early—jump back in whenever you are ready to speak!',
      nextFocus: 'Try speaking at least 3–5 turns in your next session.'
    };
    const updated = repo.completeSession(sessionId, {
      durationSeconds,
      grammarScore: 0,
      fluencyScore: 0,
      avgWpm,
      totalFillerWords,
      summary: emptyReport
    });
    return { session: updated, report: emptyReport };
  }

  const transcriptText = transcripts
    .map(t => {
      let line = `${t.role === 'user' ? 'USER' : 'COACH'}: ${t.content}`;
      if (t.role === 'user' && t.correction && !t.correction.isNaturalAndCorrect && t.correction.correctedSentence) {
        line += ` [Correction: "${t.correction.correctedSentence}" | Category: ${t.correction.mistakeCategory}]`;
      }
      return line;
    })
    .join('\n');

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.4,
    messages: [
      {
        role: 'system',
        content: buildSessionReportPrompt({
          mode: session.mode,
          scenario: session.scenario,
          level: user?.english_level || 'beginner'
        })
      },
      {
        role: 'user',
        content: `Duration: ${durationSeconds}s | Avg WPM: ${avgWpm || 'N/A'} | Total Filler Words: ${totalFillerWords}\n\nTRANSCRIPT:\n${transcriptText}`
      }
    ]
  });

  let report = {};
  try {
    report = JSON.parse(completion.choices[0]?.message?.content || '{}');
  } catch {
    report = {
      grammarAccuracyScore: 75,
      fluencyConfidenceScore: 78,
      top3RecurringMistakes: [],
      newVocabularyLearned: [],
      coachPraise: 'Great job practicing today! Consistency is the key to fluency.',
      nextFocus: 'Keep speaking in full sentences and pause instead of using filler words.'
    };
  }

  const grammarScore = Math.min(100, Math.max(0, Math.round(Number(report.grammarAccuracyScore) || 75)));
  const fluencyScore = Math.min(100, Math.max(0, Math.round(Number(report.fluencyConfidenceScore) || 78)));

  // Save new vocabulary learned into VocabularyBank
  if (Array.isArray(report.newVocabularyLearned)) {
    for (const item of report.newVocabularyLearned) {
      if (item.wordOrPhrase && item.meaning) {
        repo.addVocabulary({
          userId,
          sessionId,
          wordOrPhrase: item.wordOrPhrase,
          meaning: item.meaning,
          exampleSentence: item.exampleSentence || '',
          source: 'session'
        });
      }
    }
  }

  const updatedSession = repo.completeSession(sessionId, {
    durationSeconds,
    grammarScore,
    fluencyScore,
    avgWpm,
    totalFillerWords,
    summary: report
  });

  return {
    session: updatedSession,
    report: {
      ...report,
      grammarAccuracyScore: grammarScore,
      fluencyConfidenceScore: fluencyScore,
      avgWpm,
      totalFillerWords,
      durationSeconds,
      turnsSpoken: userTurns.length
    }
  };
}

module.exports = { generatePostSessionReport };
