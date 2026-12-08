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

// 12 Real-World 4-Year .NET Developer Interview Domains
const DOTNET_DOMAINS = [
  {
    id: 'csharp',
    name: 'C# Internals & Modern C#',
    focus: 'records vs classes vs structs, ref struct & Span<T>/Memory<T>, boxing/unboxing, covariance/contravariance, delegates/Func/Action/events, expression trees vs delegates, pattern matching, yield return / deferred execution, string immutability & StringBuilder, C# 11/12/13 features (primary constructors, collection expressions, required members)'
  },
  {
    id: 'clr_gc',
    name: 'CLR, GC & Memory Management',
    focus: 'GC Generations (Gen 0/1/2), Large Object Heap (LOH) & Pinned Object Heap (POH), IDisposable vs Finalizer & Dispose pattern, memory leaks in .NET (event handlers, static refs, unmanaged resources, HttpClient socket exhaustion), Workstation vs Server GC, ArrayPool<T>, WeakReference'
  },
  {
    id: 'async',
    name: 'Async, Await & Multithreading',
    focus: 'ThreadPool starvation, Task vs ValueTask, async void pitfalls, ConfigureAwait(false), CancellationToken propagation, SemaphoreSlim vs lock vs Monitor vs Interlocked, Channel<T>, Parallel.ForEachAsync, Task.WhenAll vs Task.WaitAll, SynchronizationContext & deadlocks'
  },
  {
    id: 'aspnet',
    name: 'ASP.NET Core & Web API',
    focus: 'Kestrel & request pipeline, Middleware vs Action Filters vs Exception Filters, IExceptionHandler (.NET 8), Minimal APIs vs Controllers, Model Binding & Validation, Rate Limiting, Output Caching vs Response Caching, BackgroundService/IHostedService, IHttpClientFactory, gRPC vs REST, SignalR scaling'
  },
  {
    id: 'di',
    name: 'Dependency Injection & Lifetimes',
    focus: 'Transient vs Scoped vs Singleton, Captive Dependency bug (Scoped inside Singleton), IServiceScopeFactory, Keyed Services in .NET 8, Open Generics registration, Options Pattern (IOptions vs IOptionsSnapshot vs IOptionsMonitor), multiple implementations of same interface'
  },
  {
    id: 'efcore',
    name: 'EF Core & Data Access',
    focus: 'IQueryable vs IEnumerable, N+1 query problem, Eager vs Explicit vs Lazy loading, AsNoTracking & AsNoTrackingWithIdentityResolution, Split Queries vs Single Queries, Change Tracker internals, Optimistic Concurrency (RowVersion/ConcurrencyToken), EF Core Interceptors, Compiled Queries, Dapper vs EF Core trade-offs, zero-downtime migrations'
  },
  {
    id: 'sql',
    name: 'SQL Server & Query Optimization',
    focus: 'Clustered vs Non-Clustered Index, Covering Index (INCLUDE), Execution Plan reading (Index Seek vs Scan, Key Lookup), Parameter Sniffing, Transaction Isolation Levels (Read Committed, Snapshot, Serializable), Deadlock detection & prevention, CTE vs Temp Table vs Table Variable, Pagination (Keyset vs OFFSET/FETCH)'
  },
  {
    id: 'architecture',
    name: 'SOLID, Design Patterns & Clean Architecture',
    focus: 'SOLID principles with real .NET examples, Repository + Unit of Work pros/cons with EF Core, CQRS & MediatR pipeline behaviors, Strategy, Decorator, Factory, Builder, Clean Architecture vs Vertical Slice Architecture, Domain Events, Result Pattern vs throwing exceptions for flow control'
  },
  {
    id: 'microservices',
    name: 'Microservices, Messaging & Resilience',
    focus: 'Transactional Outbox Pattern, Saga (Choreography vs Orchestration), Idempotent APIs & Consumers, RabbitMQ / Azure Service Bus / Kafka in .NET, MassTransit, Polly resilience (Retry, Circuit Breaker, Timeout, Bulkhead), Distributed Caching with Redis (Cache-Aside, Stampede prevention), API Gateway (YARP/Ocelot)'
  },
  {
    id: 'security',
    name: 'Security, Auth & API Hardening',
    focus: 'JWT internals & validation, Access Token + Refresh Token Rotation, OAuth 2.0 & OIDC flows, Role-based vs Policy-based vs Resource-based Authorization, CORS misconfigurations, SQL Injection/XSS/CSRF prevention, ASP.NET Core Data Protection API, Secret management (User Secrets, Azure Key Vault)'
  },
  {
    id: 'testing',
    name: 'Testing, Observability & Debugging',
    focus: 'xUnit/NUnit, Mocking (Moq/NSubstitute) vs Fakes, Integration testing with WebApplicationFactory & Testcontainers, Structured Logging (Serilog), OpenTelemetry (Traces, Metrics, Logs), Health Checks (Liveness vs Readiness), Debugging high CPU/memory in prod with dotnet-counters & dotnet-dump'
  },
  {
    id: 'cloud',
    name: 'Azure, Docker & CI/CD for .NET',
    focus: 'Multi-stage Dockerfiles for .NET 8 (chiseled/Alpine images), Azure App Service vs Container Apps vs AKS, Azure Functions (Isolated worker model), Managed Identity vs Connection Strings, Blue-Green & Canary deployments, Zero-downtime DB & API rollouts, Configuration & Feature Flags'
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

function pickAdaptiveDomainAndDifficulty(history, stats, requestedTopicId) {
  // 1. Pick domain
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

    // Self-learning balance: 40% drill a brand-new angle on weak area, 60% explore least-covered domains
    if (weakDomains.length > 0 && (unexplored.length === 0 || Math.random() < 0.42)) {
      chosen = weakDomains[Math.floor(Math.random() * weakDomains.length)];
      adaptiveReason = `Self-Learning: Strengthening weak area (${chosen.name} — avg ${avgMap.get(chosen.name)}%)`;
    } else if (unexplored.length > 0) {
      chosen = unexplored[Math.floor(Math.random() * unexplored.length)];
      adaptiveReason = `Self-Learning: Exploring new 4-Yr .NET domain (${chosen.name})`;
    } else {
      // Pick among the 3 least-asked domains
      const sorted = [...DOTNET_DOMAINS].sort((a, b) => (countMap.get(a.name) || 0) - (countMap.get(b.name) || 0));
      const pool = sorted.slice(0, 3);
      chosen = pool[Math.floor(Math.random() * pool.length)];
      adaptiveReason = `Self-Learning: Fresh deep-dive in ${chosen.name}`;
    }
  }

  // 2. Adaptive difficulty for 4-Year .NET Developer
  const recent5 = history.slice(0, 5);
  const recentAvg = recent5.length
    ? Math.round(recent5.reduce((s, r) => s + (Number(r.tech_score) || 0), 0) / recent5.length)
    : 75;

  let difficulty = 'senior';
  let difficultyRule = '4-Year .NET Developer (Mid-Senior): Ask a practical, production-oriented real-world question (trade-offs, debugging, internals, or how you solved it in a real .NET 8/ASP.NET Core/EF Core/SQL system). Avoid textbook beginner definitions like "What is OOP?" or "What is C#?".';

  if (recent5.length >= 3 && recentAvg >= 82) {
    difficulty = 'architect';
    difficultyRule = '4-5+ Year Senior / Lead .NET Level: Ask a challenging production scenario, performance bottleneck, concurrency bug, or system design trade-off question that tests deep .NET internals and real-world engineering judgment.';
  } else if (recent5.length >= 2 && recentAvg < 62) {
    difficulty = 'mid';
    difficultyRule = '3-4 Year .NET Developer (Core Practical): Ask a clear, practical, interview-favorite question that tests solid working knowledge of .NET with a real coding/API use-case so the candidate builds strong fundamentals.';
  }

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
    const { topicId = 'adaptive', sessionAskedQuestions = [], customFollowUp = '' } = req.body || {};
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
          hindiMeaning: 'Interviewer aapke pichle answer par cross-question puch raha hai.',
          interviewContext: 'Follow-up Cross-Question',
          hintKeywords: ['Be specific', 'Give real prod example', 'Explain trade-offs'],
          adaptiveReason: 'Interviewer cross-questioning your previous answer'
        },
        questionAudioBase64,
        stats
      });
    }

    const { domain, difficulty, difficultyRule, adaptiveReason } = pickAdaptiveDomainAndDifficulty(history, stats, topicId);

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

    async function generateCandidate(attemptNum) {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        temperature: attemptNum === 1 ? 0.92 : 1.0,
        max_tokens: 340,
        messages: [
          {
            role: 'system',
            content: `You are a Principal .NET Architect conducting a realistic technical interview for a 4-Year Experienced .NET Developer in India/Global product companies.

Selected Domain: ${domain.name}
Sub-areas to pick from (pick ONE fresh angle): ${domain.focus}
Difficulty Level: ${difficulty.toUpperCase()} — ${difficultyRule}
${recentWeakNotes ? `Candidate's past weak areas in this domain (test a related/deeper angle WITHOUT repeating old questions): ${recentWeakNotes}` : ''}

STRICT ZERO-REPEAT RULE:
NEVER repeat or paraphrase any of these already-asked subtopics: [${avoidSubtopicsText || 'none'}]
NEVER repeat or reword any of these already-asked questions:
${avoidQuestionsText || 'None yet'}
${attemptNum > 1 ? 'IMPORTANT: Your previous draft was too similar to an old question. Pick a COMPLETELY DIFFERENT concept from the domain!' : ''}

Keep the question crisp, natural, and spoken-interview style (1–3 sentences max, like a real interviewer talking on a call).

Return ONLY valid JSON:
{
  "subtopic": "short-kebab-case-unique-concept-slug (e.g. captive-dependency-scoped-in-singleton)",
  "question": "Crisp, natural spoken interview question for a 4-year .NET dev",
  "hindiMeaning": "Simple 1-line Hinglish explanation of what the interviewer is actually asking",
  "interviewContext": "Short 2-4 word tag (e.g. Production Scenario, Internals Deep-Dive, Architecture Trade-off)",
  "hintKeywords": ["3-4 technical keywords to jog candidate memory without giving away full answer"]
}`
          },
          {
            role: 'user',
            content: `Generate 1 brand-new, high-quality, non-repeating 4-year .NET interview question in "${domain.name}".`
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
        hindiMeaning: parsed.hindiMeaning || '',
        interviewContext: parsed.interviewContext || '4-Yr .NET Interview',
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
      topic = 'C# Internals & Modern C#',
      subtopic = 'general',
      difficulty = 'senior',
      question = '',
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
  "hinglishCoachNote": "Short practical Hinglish explanation of the core concept + 1 interview tip so they never forget it",
  "followUpQuestion": "1 sharp, realistic cross-question an interviewer would ask next based on their answer"
}`
        },
        {
          role: 'user',
          content: `Domain: ${topic} (${difficulty} level)\nInterview Question: "${question}"\nCandidate's Spoken Answer: "${userAnswer}"`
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
    repo.recordDotnetInterviewAttempt(req.user.id, {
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
      idealAnswer: idealSeniorAnswer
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

// 4. Optional Reset Memory (if user wants to start fresh)
router.post('/reset', (req, res) => {
  try {
    repo.clearDotnetInterviewHistory(req.user.id);
    res.json({ ok: true, stats: repo.getDotnetInterviewStats(req.user.id) });
  } catch (err) {
    res.status(500).json({ error: 'Could not reset interview memory.' });
  }
});

module.exports = router;
