const express = require('express');
const multer = require('multer');
const { repo } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');
const { getOpenAIClient } = require('../services/openaiClient');
const { transcribeAudio, synthesizeSpeech } = require('../services/voiceService');

const router = express.Router();
router.use(requireVerifiedAuth);
router.use((req, res, next) => {
  if (!repo.isOwnerUser(req.user)) {
    return res.status(403).json({ error: 'This module is private.' });
  }
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

// 9 Focused .NET Core & MVC Interview Domains (NO testing questions — heavily weighted toward .NET Core & MVC)
const DOTNET_DOMAINS = [
  {
    id: 'mvc',
    name: 'ASP.NET Core MVC',
    weight: 3,
    focus: 'MVC request lifecycle, Controllers & Action Results (IActionResult vs ActionResult<T>), Routing (Conventional vs Attribute routing, Route constraints), Model Binding ([FromBody], [FromQuery], [FromRoute], [FromForm]), Model Validation (Data Annotations, ModelState, FluentValidation), Action Filters vs Authorization/Resource/Exception/Result Filters, ViewData vs ViewBag vs TempData, Partial Views vs View Components, Tag Helpers, Areas, Anti-Forgery Token (CSRF protection), Session & Cookie state management, Layout & _ViewStart/_ViewImports'
  },
  {
    id: 'dotnet_core',
    name: '.NET Core & Middleware Pipeline',
    weight: 3,
    focus: 'Program.cs & Minimal Hosting model, Kestrel vs IIS/Reverse Proxy, Middleware pipeline execution order (Use, Run, Map, MapWhen), writing Custom Middleware (IMiddleware vs Convention-based), Middleware vs Filters, Configuration system (appsettings.json, Environment Variables, User Secrets, IConfiguration), Options Pattern (IOptions vs IOptionsSnapshot vs IOptionsMonitor), Environments (Development/Staging/Production), Built-in ILogger, .NET Core vs .NET Framework, Cross-platform & Deployment models (FDD vs SCD)'
  },
  {
    id: 'di',
    name: 'Dependency Injection & Lifetimes',
    weight: 2,
    focus: 'IoC & Dependency Injection in .NET Core, Transient vs Scoped vs Singleton lifetimes, Captive Dependency bug (Scoped inside Singleton), IServiceScopeFactory, Constructor vs Method ([FromServices]) injection, Keyed Services (.NET 8), Registering multiple implementations of same interface, TryAdd vs Add, Service Locator anti-pattern'
  },
  {
    id: 'webapi',
    name: 'ASP.NET Core Web API',
    weight: 2,
    focus: 'RESTful API design & HTTP status codes, [ApiController] behavior, Content Negotiation & JSON serialization (System.Text.Json), Minimal APIs vs Controller-based APIs, Global Exception Handling (Middleware & IExceptionHandler in .NET 8), Response Caching vs Output Caching, Rate Limiting, CORS configuration, IHttpClientFactory & socket exhaustion, API Versioning, BackgroundService & IHostedService, Swagger/OpenAPI'
  },
  {
    id: 'efcore',
    name: 'EF Core & Data Access',
    weight: 2,
    focus: 'Code-First vs Database-First, DbContext lifetime & pooling, IQueryable vs IEnumerable, Eager (Include) vs Explicit vs Lazy Loading, N+1 query problem, AsNoTracking & AsNoTrackingWithIdentityResolution, Split Queries vs Single Queries, Change Tracker & Entity States, Optimistic Concurrency (ConcurrencyToken/RowVersion), Migrations best practices, Raw SQL & FromSqlInterpolated, EF Core Interceptors, Global Query Filters, Dapper vs EF Core'
  },
  {
    id: 'csharp',
    name: 'C# (Basic to Advanced)',
    weight: 1,
    focus: 'Value types vs Reference types, Stack vs Heap, Boxing & Unboxing, ref vs out vs in, abstract class vs interface, sealed/static/readonly/const, String vs StringBuilder, Delegates, Events, Func/Action/Predicate, LINQ deferred vs immediate execution, First/FirstOrDefault/Single/SingleOrDefault, Generics, Records vs Classes vs Structs, Extension Methods, Pattern Matching, IDisposable & GC Generations (Gen 0/1/2, LOH)'
  },
  {
    id: 'async',
    name: 'Async, Await & Threading',
    weight: 1,
    focus: 'How async/await works under the hood, Task vs ValueTask, async void pitfalls, Task.WhenAll vs Task.WaitAll, CancellationToken propagation in ASP.NET Core, ConfigureAwait(false), ThreadPool starvation, lock vs SemaphoreSlim vs Interlocked, deadlocks in .NET'
  },
  {
    id: 'sql',
    name: 'SQL Server & Query Optimization',
    weight: 1,
    focus: 'Clustered vs Non-Clustered Index, Covering Index, Inner/Left/Right/Cross Joins, Stored Procedures vs Views vs Functions, Execution Plans (Index Seek vs Scan), Normalization, Transactions & Isolation Levels, Deadlocks, CTE vs Temp Table vs Table Variable, Pagination (OFFSET/FETCH vs Keyset)'
  },
  {
    id: 'security_arch',
    name: 'Auth, Security & Clean Architecture',
    weight: 1,
    focus: 'JWT Authentication & Refresh Tokens, Cookie Authentication in ASP.NET Core MVC, ASP.NET Core Identity, Role-based vs Claims-based vs Policy-based Authorization, Preventing SQL Injection/XSS/CSRF, SOLID principles in .NET Core, Repository & Unit of Work with EF Core, Clean Architecture & CQRS/MediatR'
  }
];

function tokenize(str) {
  return new Set(
    String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9#+. ]+/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2)
  );
}

function jaccardSimilarity(a, b) {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union ? inter / union : 0;
}

function isTooSimilarToPast(candidateQuestion, candidateSubtopic, pastQuestions, pastSubtopics) {
  const normSub = String(candidateSubtopic || '').toLowerCase().trim();
  if (normSub && pastSubtopics.has(normSub)) return true;
  for (const q of pastQuestions) {
    if (jaccardSimilarity(candidateQuestion, q) >= 0.58) return true;
  }
  return false;
}

function pickWeighted(domains) {
  const totalWeight = domains.reduce((sum, d) => sum + (d.weight || 1), 0);
  let r = Math.random() * totalWeight;
  for (const d of domains) {
    r -= (d.weight || 1);
    if (r <= 0) return d;
  }
  return domains[0];
}

const DIFFICULTY_RULES = {
  basic: 'BASIC level (Core Fundamentals): Ask a clear, must-know foundational .NET Core / ASP.NET Core MVC interview question (e.g., Middleware basics, DI lifetimes, ViewBag vs ViewData vs TempData, Routing, Model Binding, IActionResult, appsettings.json, EF Core DbContext, Value vs Reference types) that every 4-year .NET developer must answer crisply.',
  intermediate: 'INTERMEDIATE level (Practical 2–4 Yr): Ask a practical, real-project .NET Core / MVC / Web API / EF Core interview question involving pipeline order, Filters vs Middleware, Custom Middleware, N+1 queries, AsNoTracking, Options Pattern, Async/Await, JWT/Cookie Auth, or SQL indexing.',
  advanced: 'ADVANCED level (4+ Yr Senior / Production): Ask a deep production scenario, internals, performance, or architecture question in .NET Core / MVC / EF Core / SQL (e.g., Captive Dependency bug, ThreadPool starvation, Split vs Single queries, Optimistic Concurrency, Custom Model Binder/Filter pipeline, Output Caching, High-throughput API bottlenecks).'
};

function pickAdaptiveDomainAndDifficulty(history, stats, requestedTopicId, requestedDifficulty = 'auto') {
  // 1. Pick domain (heavily weighted toward .NET Core & ASP.NET Core MVC)
  let chosen = null;
  let adaptiveReason = '';

  if (requestedTopicId && requestedTopicId !== 'adaptive') {
    chosen = DOTNET_DOMAINS.find(d => d.id === requestedTopicId || d.name === requestedTopicId) || null;
    if (chosen) adaptiveReason = `Focused practice: ${chosen.name}`;
  }

  if (!chosen) {
    const countMap = new Map();
    const avgMap = new Map();
    for (const tb of stats.topicBreakdown || []) {
      countMap.set(tb.topic, tb.count);
      avgMap.set(tb.topic, tb.avgTech);
    }

    const unexplored = DOTNET_DOMAINS.filter(d => !countMap.has(d.name));
    const weakDomains = DOTNET_DOMAINS.filter(d => countMap.has(d.name) && (avgMap.get(d.name) || 0) < 72);

    // Self-learning + weighted toward .NET Core & MVC
    if (weakDomains.length > 0 && (unexplored.length === 0 || Math.random() < 0.38)) {
      chosen = pickWeighted(weakDomains);
      adaptiveReason = `Self-Learning: Strengthening weak area (${chosen.name} — avg ${avgMap.get(chosen.name)}%)`;
    } else if (unexplored.length > 0 && Math.random() < 0.65) {
      chosen = pickWeighted(unexplored);
      adaptiveReason = `Self-Learning: Exploring ${chosen.name}`;
    } else {
      // Weighted random favoring .NET Core, ASP.NET Core MVC, DI, Web API, EF Core
      chosen = pickWeighted(DOTNET_DOMAINS);
      adaptiveReason = `Self-Learning: Random ${chosen.name} question`;
    }
  }

  // 2. Basic -> Intermediate -> Advanced random mix (or user-selected level)
  let difficulty = ['basic', 'intermediate', 'advanced'].includes(requestedDifficulty)
    ? requestedDifficulty
    : null;

  if (!difficulty) {
    const total = history.length;
    const roll = Math.random();
    if (total < 3) {
      // Warm up with mostly Basic & Intermediate, occasional Advanced
      difficulty = roll < 0.55 ? 'basic' : roll < 0.9 ? 'intermediate' : 'advanced';
    } else {
      // True Basic -> Intermediate -> Advanced random mix across all levels
      difficulty = roll < 0.32 ? 'basic' : roll < 0.68 ? 'intermediate' : 'advanced';
    }
  }

  const difficultyRule = DIFFICULTY_RULES[difficulty] || DIFFICULTY_RULES.intermediate;
  return { domain: chosen, difficulty, difficultyRule, adaptiveReason };
}

// 1. Get Interview Stats & Domain List
router.get('/stats', (req, res) => {
  try {
    const stats = repo.getDotnetInterviewStats(req.user.id);
    res.json({
      ok: true,
      stats,
      domains: DOTNET_DOMAINS.map(d => ({ id: d.id, name: d.name }))
    });
  } catch (err) {
    console.error('GET /api/dotnet-interview/stats error:', err);
    res.status(500).json({ error: 'Could not load interview stats.' });
  }
});

// 2. Generate a ZERO-REPEAT, Self-Learning 4-Year .NET Interview Question
router.post('/next', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const {
      topicId = 'adaptive',
      difficultyMode = 'auto',
      questionStyle = 'auto', // auto | conceptual | code_snippet
      sessionAskedQuestions = [],
      customFollowUp = '',
      customCodeSnippet = ''
    } = req.body || {};
    const user = repo.getUser(req.user.id);
    const history = repo.getDotnetInterviewHistory(req.user.id, 120);
    const stats = repo.getDotnetInterviewStats(req.user.id);

    // If user clicked "Answer Follow-up Cross-Question" from previous turn, speak it directly!
    if (customFollowUp && String(customFollowUp).trim().length > 10) {
      const qText = String(customFollowUp).trim();
      const followTopic = String(req.body.followUpTopic || 'C# Internals & Modern C#');
      let questionAudioBase64 = null;
      try {
        const audioBuf = await synthesizeSpeech(openai, qText, {
          voice: user?.voice_gender || 'echo',
          accent: user?.accent || 'US',
          speed: user?.speech_speed || 1.0
        });
        questionAudioBase64 = audioBuf.toString('base64');
      } catch {}

      return res.json({
        ok: true,
        questionData: {
          topic: followTopic,
          subtopic: `followup-${Date.now()}`,
          difficulty: 'senior',
          question: qText,
          codeSnippet: String(customCodeSnippet || ''),
          hindiMeaning: 'Interviewer aapke pichle answer par cross-question puch raha hai.',
          interviewContext: 'Follow-up Cross-Question',
          hintKeywords: ['Be specific', 'Give real prod example', 'Explain trade-offs'],
          adaptiveReason: 'Interviewer cross-questioning your previous answer'
        },
        questionAudioBase64,
        stats
      });
    }

    const { domain, difficulty, difficultyRule, adaptiveReason } = pickAdaptiveDomainAndDifficulty(history, stats, topicId, difficultyMode);

    const pastSubtopics = new Set(history.map(h => String(h.subtopic || '').toLowerCase().trim()).filter(Boolean));
    const pastQuestions = [
      ...history.map(h => h.question).filter(Boolean),
      ...(Array.isArray(sessionAskedQuestions) ? sessionAskedQuestions : [])
    ];

    // Recent weak concepts from user's history to feed self-learning context
    const recentWeakNotes = history
      .filter(h => h.topic === domain.name && Number(h.tech_score) < 75)
      .slice(0, 4)
      .map(h => {
        try {
          const missed = JSON.parse(h.missing_concepts_json || '[]');
          return missed.length ? `Previously missed in ${h.subtopic}: ${missed.join(', ')}` : '';
        } catch {
          return '';
        }
      })
      .filter(Boolean)
      .join(' | ');

    const avoidQuestionsText = pastQuestions.slice(0, 45).map((q, i) => `${i + 1}. ${q}`).join('\n');
    const avoidSubtopicsText = Array.from(pastSubtopics).slice(0, 60).join(', ');

    const isCodeQuestion = questionStyle === 'code_snippet' || (questionStyle === 'auto' && Math.random() < 0.28);

    async function generateCandidate(attemptNum) {
      const codeInstruction = isCodeQuestion
        ? `QUESTION FORMAT: CODE SNIPPET / BUG-FINDING / OUTPUT QUESTION!
Provide a clean, realistic 4–10 line C# / ASP.NET Core MVC / Middleware / DI / EF Core / LINQ / Async code snippet in "codeSnippet" (plain text with \\n newlines, NO markdown backticks).
The snippet should have a real-world bug, performance issue (e.g., N+1, captive dependency, middleware order bug, async void, deferred execution trap, missing AsNoTracking, ModelState bug), OR tricky runtime behavior/output.
Then ask a crisp spoken question like: "Look at this code snippet — what bug or issue do you see here, and how would you fix it?" or "What will happen when this ASP.NET Core code runs?"`
        : `QUESTION FORMAT: SPOKEN CONCEPTUAL / SCENARIO INTERVIEW QUESTION. Set "codeSnippet" to "" (empty string).`;

      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        temperature: attemptNum === 1 ? 0.92 : 1.0,
        max_tokens: isCodeQuestion ? 520 : 340,
        messages: [
          {
            role: 'system',
            content: `You are a Senior .NET Core & ASP.NET Core MVC Technical Interviewer conducting a realistic spoken interview for a 4-Year Experienced .NET Developer.

Selected Domain: ${domain.name}
Sub-areas to pick from (pick ONE fresh angle): ${domain.focus}
Difficulty Level: ${difficulty.toUpperCase()} — ${difficultyRule}
${codeInstruction}
${recentWeakNotes ? `Candidate's past weak areas in this domain (test a related/deeper angle WITHOUT repeating old questions): ${recentWeakNotes}` : ''}

STRICT CONTENT RULES:
- DO NOT ask ANY testing-related questions (NO unit testing, xUnit, NUnit, MSTest, Moq, NSubstitute, mocking, TDD, integration testing, or Testcontainers).
- Focus purely on .NET Core, ASP.NET Core MVC, Web API, DI, Middleware, EF Core, C#, SQL, Async, and Security/Architecture.

STRICT ZERO-REPEAT RULE:
NEVER repeat or paraphrase any of these already-asked subtopics: [${avoidSubtopicsText || 'none'}]
NEVER repeat or reword any of these already-asked questions:
${avoidQuestionsText || 'None yet'}
${attemptNum > 1 ? 'IMPORTANT: Your previous draft was too similar to an old question. Pick a COMPLETELY DIFFERENT concept from the domain!' : ''}

Keep the question crisp, natural, and spoken-interview style (1–3 sentences max, like a real interviewer talking on a call).

Return ONLY valid JSON:
{
  "subtopic": "short-kebab-case-unique-concept-slug (e.g. mvc-action-filter-vs-middleware)",
  "question": "Crisp, natural spoken interview question for a .NET Core / MVC developer",
  "codeSnippet": "4-10 line C#/.NET Core/MVC code snippet with \\n newlines if code question, otherwise empty string",
  "hindiMeaning": "Simple 1-line Hinglish explanation of what the interviewer is actually asking",
  "interviewContext": "Short 2-4 word tag (e.g. Code Bug Hunt, MVC Lifecycle, .NET Core Pipeline, EF Core Query)",
  "hintKeywords": ["3-4 technical keywords to jog candidate memory without giving away full answer"]
}`
          },
          {
            role: 'user',
            content: isCodeQuestion
              ? `Generate 1 brand-new, non-repeating ${difficulty.toUpperCase()} C# / .NET Core / MVC CODE SNIPPET bug-finding or output question in "${domain.name}".`
              : `Generate 1 brand-new, high-quality, non-repeating ${difficulty.toUpperCase()} .NET interview question in "${domain.name}".`
          }
        ]
      });

      return JSON.parse(completion.choices[0]?.message?.content || '{}');
    }

    let parsed = await generateCandidate(1);
    if (!parsed.question || isTooSimilarToPast(parsed.question, parsed.subtopic, pastQuestions, pastSubtopics)) {
      parsed = await generateCandidate(2);
    }

    if (!parsed.question) {
      throw new Error('Could not generate a new .NET question. Please tap Next.');
    }

    let questionAudioBase64 = null;
    try {
      const audioBuf = await synthesizeSpeech(openai, parsed.question, {
        voice: user?.voice_gender || 'echo',
        accent: user?.accent || 'US',
        speed: user?.speech_speed || 1.0
      });
      questionAudioBase64 = audioBuf.toString('base64');
    } catch (ttsErr) {
      console.warn('Dotnet interview question TTS warning:', ttsErr.message);
    }

    res.json({
      ok: true,
      questionData: {
        topic: domain.name,
        subtopic: String(parsed.subtopic || `${domain.id}-${Date.now()}`).toLowerCase().slice(0, 80),
        difficulty,
        question: parsed.question,
        codeSnippet: String(parsed.codeSnippet || '').replace(/^```[a-zA-Z]*\n?|```$/g, '').trim(),
        hindiMeaning: parsed.hindiMeaning || '',
        interviewContext: parsed.interviewContext || (isCodeQuestion ? 'Code Bug Hunt' : '.NET Core & MVC'),
        hintKeywords: Array.isArray(parsed.hintKeywords) ? parsed.hintKeywords.slice(0, 4) : [],
        adaptiveReason
      },
      questionAudioBase64,
      stats
    });
  } catch (err) {
    console.error('POST /api/dotnet-interview/next error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not generate .NET interview question.' });
  }
});

// 3. Evaluate Candidate's Spoken (or Typed) Answer + Self-Learn Update
router.post('/evaluate', upload.single('audio'), async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const {
      topic = 'ASP.NET Core MVC',
      subtopic = 'general',
      difficulty = 'intermediate',
      question = '',
      codeSnippet = '',
      text = ''
    } = req.body || {};

    let userAnswer = String(text || '').trim();
    if (req.file && req.file.buffer && req.file.buffer.length >= 400) {
      userAnswer = await transcribeAudio(openai, req.file.buffer, req.file.mimetype || 'audio/webm');
    }

    if (!userAnswer) {
      return res.status(400).json({ error: 'Awaaz clear nahi aayi — mic daba kar apna answer English mein bolo!' });
    }

    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      temperature: 0.3,
      max_tokens: 650,
      messages: [
        {
          role: 'system',
          content: `You are a Principal .NET Architect & Interview Coach evaluating a 4-Year Experienced .NET Developer's SPOKEN interview answer.
Note: The answer was transcribed from speech (Whisper STT), so forgive minor technical spelling quirks (e.g., "I enumerable" = IEnumerable, "EF core" = EF Core, "sync" = async) and judge their true technical understanding + spoken English clarity.

Be honest, constructive, and specific to 4-year .NET expectations.

Return ONLY valid JSON:
{
  "technicalScore": 0-100,
  "communicationScore": 0-100,
  "overallScore": 0-100,
  "verdict": "Strong Hire" | "Hire" | "Borderline" | "Needs Prep",
  "whatYouGotRight": ["1-3 specific technical or communication strengths from their answer"],
  "missingKeyPoints": ["2-4 concrete 4-year .NET points/edge-cases they missed or got wrong"],
  "englishCorrection": "How to phrase their answer more confidently and professionally in an interview (1-2 sentences)",
  "idealSeniorAnswer": "A crisp, natural 3-5 sentence spoken-style ideal answer that a strong 4-year .NET developer would say in an interview (no bullet symbols, ready for TTS playback)",
  "fixedCode": "If a code snippet was given, provide the short corrected C#/.NET code snippet (plain text with \\n, no backticks); otherwise empty string",
  "hinglishCoachNote": "Short practical Hinglish explanation of the core concept + 1 interview tip so they never forget it",
  "followUpQuestion": "1 sharp, realistic .NET Core / MVC cross-question an interviewer would ask next based on their answer (NEVER ask unit testing or mocking questions)"
}`
        },
        {
          role: 'user',
          content: `Domain: ${topic} (${difficulty} level)\nInterview Question: "${question}"${codeSnippet ? `\nCode Snippet Shown:\n${codeSnippet}` : ''}\nCandidate's Spoken Answer: "${userAnswer}"`
        }
      ]
    });

    const evalData = JSON.parse(completion.choices[0]?.message?.content || '{}');
    const techScore = Math.min(100, Math.max(0, Math.round(Number(evalData.technicalScore) || 0)));
    const commScore = Math.min(100, Math.max(0, Math.round(Number(evalData.communicationScore) || 0)));
    const overallScore = Math.min(100, Math.max(0, Math.round(Number(evalData.overallScore) || Math.round(techScore * 0.7 + commScore * 0.3))));
    const verdict = evalData.verdict || (overallScore >= 85 ? 'Strong Hire' : overallScore >= 70 ? 'Hire' : overallScore >= 50 ? 'Borderline' : 'Needs Prep');
    const idealSeniorAnswer = evalData.idealSeniorAnswer || 'Please review the missing key points and try explaining with a real production example.';
    const missingKeyPoints = Array.isArray(evalData.missingKeyPoints) ? evalData.missingKeyPoints.slice(0, 4) : [];
    const whatYouGotRight = Array.isArray(evalData.whatYouGotRight) ? evalData.whatYouGotRight.slice(0, 3) : [];

    // Persist into self-learning memory (SQLite + Firebase Cloud Sync)
    const attemptId = repo.recordDotnetInterviewAttempt(req.user.id, {
      topic,
      subtopic,
      difficulty,
      question,
      userAnswer,
      techScore,
      commScore,
      overallScore,
      verdict,
      missingConcepts: missingKeyPoints,
      idealAnswer: idealSeniorAnswer,
      codeSnippet: String(codeSnippet || '')
    });

    // Generate Free Edge Neural TTS audio for the Ideal Senior Answer
    const user = repo.getUser(req.user.id);
    let idealAudioBase64 = null;
    try {
      const audioBuf = await synthesizeSpeech(openai, idealSeniorAnswer, {
        voice: user?.voice_gender || 'nova',
        accent: user?.accent || 'US',
        speed: user?.speech_speed || 1.0
      });
      idealAudioBase64 = audioBuf.toString('base64');
    } catch (ttsErr) {
      console.warn('Dotnet ideal answer TTS warning:', ttsErr.message);
    }

    const stats = repo.getDotnetInterviewStats(req.user.id);

    res.json({
      ok: true,
      attemptId,
      userAnswer,
      evaluation: {
        technicalScore: techScore,
        communicationScore: commScore,
        overallScore,
        verdict,
        whatYouGotRight,
        missingKeyPoints,
        englishCorrection: evalData.englishCorrection || '',
        idealSeniorAnswer,
        fixedCode: String(evalData.fixedCode || '').replace(/^```[a-zA-Z]*\n?|```$/g, '').trim(),
        hinglishCoachNote: evalData.hinglishCoachNote || '',
        followUpQuestion: evalData.followUpQuestion || ''
      },
      idealAudioBase64,
      stats
    });
  } catch (err) {
    console.error('POST /api/dotnet-interview/evaluate error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Could not evaluate your interview answer.' });
  }
});

// 4. Saved Q&A Revision Bank (All / Weak / Bookmarked)
router.get('/history', (req, res) => {
  try {
    const filter = ['all', 'weak', 'bookmarked'].includes(req.query.filter) ? req.query.filter : 'all';
    const items = repo.getDotnetRevisionBank(req.user.id, filter, 80);
    res.json({ ok: true, filter, items });
  } catch (err) {
    console.error('GET /api/dotnet-interview/history error:', err);
    res.status(500).json({ error: 'Could not load revision bank.' });
  }
});

// 5. Toggle Bookmark on a Saved Q&A
router.post('/bookmark/:id', (req, res) => {
  try {
    const result = repo.toggleDotnetInterviewBookmark(req.user.id, req.params.id);
    if (!result) return res.status(404).json({ error: 'Question not found in history.' });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: 'Could not update bookmark.' });
  }
});

// 6. Generate Full 10-Q Mock Interview Final Selection Report Card
router.post('/mock-summary', async (req, res) => {
  try {
    const openai = getOpenAIClient(req);
    const { rounds = [] } = req.body || {};
    if (!Array.isArray(rounds) || rounds.length === 0) {
      return res.status(400).json({ error: 'No mock interview answers to summarize.' });
    }

    const total = rounds.length;
    const avgTech = Math.round(rounds.reduce((s, r) => s + (Number(r.technicalScore) || 0), 0) / total);
    const avgComm = Math.round(rounds.reduce((s, r) => s + (Number(r.communicationScore) || 0), 0) / total);
    const avgOverall = Math.round(rounds.reduce((s, r) => s + (Number(r.overallScore) || 0), 0) / total);

    const compactRounds = rounds.map((r, i) =>
      `Q${i + 1} [${r.topic} - ${r.difficulty}]: Tech ${r.technicalScore}%, Eng ${r.communicationScore}%, Verdict: ${r.verdict}. Missed: ${(r.missingKeyPoints || []).slice(0, 2).join('; ')}`
    ).join('\n');

    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      temperature: 0.35,
      max_tokens: 450,
      messages: [
        {
          role: 'system',
          content: `You are a Senior .NET Hiring Panel writing a crisp, motivating Final Selection Report Card for a 4-Year .NET Core & MVC Developer who just completed a mock interview.
Return ONLY valid JSON:
{
  "hiringDecision": "SELECTED (Strong Hire)" | "SELECTED (Hire)" | "ON HOLD (Borderline)" | "NEEDS MORE PREP",
  "panelVerdict": "2-sentence professional hiring panel summary",
  "topStrengths": ["2-3 clear strengths shown in this mock interview"],
  "priorityTopicsToRevise": ["2-4 specific .NET Core / MVC topics to revise before real interview"],
  "hinglishActionPlan": "Crisp 2-3 sentence Hinglish coaching advice on what to focus on next to crack a 4-yr .NET Core & MVC interview"
}`
        },
        {
          role: 'user',
          content: `Completed ${total} questions. Avg Tech: ${avgTech}%, Avg English: ${avgComm}%, Overall: ${avgOverall}%.\n\nRound breakdown:\n${compactRounds}`
        }
      ]
    });

    const parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
    const fallbackDecision = avgOverall >= 82
      ? 'SELECTED (Strong Hire)'
      : avgOverall >= 70
        ? 'SELECTED (Hire)'
        : avgOverall >= 55
          ? 'ON HOLD (Borderline)'
          : 'NEEDS MORE PREP';

    res.json({
      ok: true,
      report: {
        totalQuestions: total,
        avgTech,
        avgComm,
        avgOverall,
        hiringDecision: parsed.hiringDecision || fallbackDecision,
        panelVerdict: parsed.panelVerdict || 'Good effort! Review the highlighted weak areas to strengthen your 4-year .NET Core & MVC interview readiness.',
        topStrengths: Array.isArray(parsed.topStrengths) ? parsed.topStrengths.slice(0, 3) : [],
        priorityTopicsToRevise: Array.isArray(parsed.priorityTopicsToRevise) ? parsed.priorityTopicsToRevise.slice(0, 4) : [],
        hinglishActionPlan: parsed.hinglishActionPlan || ''
      }
    });
  } catch (err) {
    console.error('POST /api/dotnet-interview/mock-summary error:', err);
    res.status(500).json({ error: 'Could not generate mock interview report.' });
  }
});

// 7. Optional Reset Memory (if user wants to start fresh)
router.post('/reset', (req, res) => {
  try {
    repo.clearDotnetInterviewHistory(req.user.id);
    res.json({ ok: true, stats: repo.getDotnetInterviewStats(req.user.id) });
  } catch (err) {
    res.status(500).json({ error: 'Could not reset interview memory.' });
  }
});

module.exports = router;
