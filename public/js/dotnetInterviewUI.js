import { api } from './api.js';
import { playLoudBase64Mp3, stopLoudAudio } from './loudAudio.js';

const $ = id => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getSupportedMimeType() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const t of types) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

// Structured 10-Question Mock Interview Plan (Basic -> Mid -> Code Bug -> Advanced)
const MOCK_PLAN = [
  { difficulty: 'basic', style: 'conceptual', label: 'Round 1: Basic Fundamentals' },
  { difficulty: 'basic', style: 'conceptual', label: 'Round 2: Core .NET / MVC' },
  { difficulty: 'intermediate', style: 'conceptual', label: 'Round 3: MVC Pipeline & DI' },
  { difficulty: 'intermediate', style: 'conceptual', label: 'Round 4: Web API / EF Core' },
  { difficulty: 'intermediate', style: 'conceptual', label: 'Round 5: Practical Scenario' },
  { difficulty: 'intermediate', style: 'code_snippet', label: 'Round 6: Code Bug / Output' },
  { difficulty: 'advanced', style: 'code_snippet', label: 'Round 7: Senior Code Review' },
  { difficulty: 'advanced', style: 'conceptual', label: 'Round 8: Performance & Internals' },
  { difficulty: 'advanced', style: 'conceptual', label: 'Round 9: Production Architecture' },
  { difficulty: 'advanced', style: 'conceptual', label: 'Round 10: Final Senior Challenge' }
];

export function createDotnetInterviewController({ showToast, speakText, switchView, onProgressUpdated }) {
  let activeTab = 'interview'; // interview | revision
  let revFilter = 'all'; // all | weak | bookmarked

  let selectedTopicId = 'adaptive';
  let difficultyMode = 'auto'; // auto | basic | intermediate | advanced
  let questionStyle = 'auto'; // auto | conceptual | code_snippet

  let currentQuestion = null;
  let currentQuestionAudio = null;
  let lastIdealAudio = null;
  let lastFollowUpQuestion = '';
  let sessionAskedQuestions = [];

  // Full 10-Q Mock Interview State
  let mockActive = false;
  let mockIndex = 0; // 0..9
  let mockRounds = [];

  let recorder = null;
  let chunks = [];
  let isRecording = false;
  let isBusy = false;

  function renderStats(stats) {
    if (!stats) return;
    $('dnTotalBadge').textContent = `🧠 ${stats.totalAsked || 0} Qs`;
    $('dnAvgBadge').textContent = `⚡ ${stats.avgTech || 0}%`;

    const summaryEl = $('dnSkillSummary');
    if (!summaryEl) return;

    const weak = stats.weakTopics || [];
    const strong = stats.strongTopics || [];
    if (!stats.totalAsked) {
      summaryEl.innerHTML = `<span class="muted">Self-Learning Memory ready — har answer ke baad AI aapke weak & strong .NET Core / MVC areas seekhta jayega aur kabhi question repeat nahi karega.</span>`;
      return;
    }

    let html = `<div class="dn-skill-row">
      <span><strong>Tech Avg:</strong> ${stats.avgTech}%</span>
      <span><strong>English Avg:</strong> ${stats.avgComm}%</span>
      <span><strong>Unique Qs:</strong> ${stats.totalAsked}</span>
    </div>`;

    if (weak.length) {
      html += `<div class="dn-chips-line"><span class="muted">🎯 Focus Areas:</span> ${weak.slice(0, 3).map(t => `<span class="dn-chip weak">${escapeHtml(t)}</span>`).join('')}</div>`;
    }
    if (strong.length) {
      html += `<div class="dn-chips-line"><span class="muted">💪 Strong:</span> ${strong.slice(0, 3).map(t => `<span class="dn-chip strong">${escapeHtml(t)}</span>`).join('')}</div>`;
    }
    summaryEl.innerHTML = html;
  }

  function updateMockUiBar() {
    $('dnMockIdleRow').classList.toggle('hidden', mockActive);
    $('dnMockActiveRow').classList.toggle('hidden', !mockActive);
    $('dnPracticeControls').classList.toggle('hidden', mockActive);

    if (mockActive) {
      const stepNum = Math.min(MOCK_PLAN.length, mockIndex + 1);
      const stepPlan = MOCK_PLAN[Math.min(mockIndex, MOCK_PLAN.length - 1)];
      $('dnMockProgressLabel').textContent = `🎯 Mock Q ${stepNum} / ${MOCK_PLAN.length} • ${stepPlan.label}`;
      $('dnMockProgressFill').style.width = `${Math.round((stepNum / MOCK_PLAN.length) * 100)}%`;
    }
  }

  async function loadStatsAndDomains() {
    try {
      const res = await api.getDotnetInterviewStats();
      renderStats(res.stats);
      const select = $('dnTopicSelect');
      if (select && select.options.length <= 1 && Array.isArray(res.domains)) {
        for (const d of res.domains) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.name;
          select.appendChild(opt);
        }
      }
    } catch {}
  }

  function renderCodeSnippetBox(snippet) {
    const codeBox = $('dnCodeBox');
    const codeContent = $('dnCodeContent');
    if (snippet && snippet.trim()) {
      codeContent.textContent = snippet.trim();
      codeBox.classList.remove('hidden');
    } else {
      codeContent.textContent = '';
      codeBox.classList.add('hidden');
    }
  }

  async function loadNextQuestion({ customFollowUp = '', followUpTopic = '', customCodeSnippet = '' } = {}) {
    if (isBusy) return;
    isBusy = true;
    stopLoudAudio();

    $('dnResultCard').classList.add('hidden');
    $('dnMockReportCard').classList.add('hidden');
    $('dnHintBox').classList.add('hidden');
    $('dnShowHintBtn').classList.remove('hidden');
    $('dnQuestionText').textContent = mockActive
      ? `⏳ Preparing Mock Interview Q ${mockIndex + 1} / ${MOCK_PLAN.length}...`
      : '⏳ .NET Core & MVC Interviewer is preparing a brand-new question...';
    renderCodeSnippetBox('');
    $('dnAdaptiveReason').textContent = '';
    $('dnTopicTag').textContent = '.NET CORE & MVC';
    $('dnContextTag').textContent = 'Self-Learning';
    $('dnReplayQBtn').disabled = true;
    $('dnMicBtn').disabled = true;
    currentQuestionAudio = null;
    lastIdealAudio = null;
    lastFollowUpQuestion = '';

    const effectiveDifficulty = mockActive
      ? MOCK_PLAN[Math.min(mockIndex, MOCK_PLAN.length - 1)].difficulty
      : difficultyMode;
    const effectiveStyle = mockActive
      ? MOCK_PLAN[Math.min(mockIndex, MOCK_PLAN.length - 1)].style
      : questionStyle;
    const effectiveTopic = mockActive ? 'adaptive' : selectedTopicId;

    try {
      const res = await api.getNextDotnetQuestion({
        topicId: effectiveTopic,
        difficultyMode: effectiveDifficulty,
        questionStyle: effectiveStyle,
        sessionAskedQuestions,
        customFollowUp,
        followUpTopic,
        customCodeSnippet
      });

      currentQuestion = res.questionData;
      currentQuestionAudio = res.questionAudioBase64 || null;
      if (res.stats) renderStats(res.stats);

      if (currentQuestion?.question) {
        sessionAskedQuestions.push(currentQuestion.question);
        if (sessionAskedQuestions.length > 40) sessionAskedQuestions.shift();
      }

      const diffLabel = currentQuestion.difficulty === 'advanced'
        ? '🔴 ADVANCED'
        : currentQuestion.difficulty === 'basic'
          ? '🟢 BASIC'
          : '🟡 INTERMEDIATE';

      $('dnTopicTag').textContent = `${diffLabel} • ${currentQuestion.topic}`;
      $('dnContextTag').textContent = currentQuestion.codeSnippet
        ? '📝 Code Bug/Output'
        : (currentQuestion.interviewContext || 'Interview');
      $('dnQuestionText').textContent = currentQuestion.question;
      renderCodeSnippetBox(currentQuestion.codeSnippet || '');
      $('dnAdaptiveReason').textContent = currentQuestion.adaptiveReason ? `🧠 ${currentQuestion.adaptiveReason}` : '';

      const hints = currentQuestion.hintKeywords || [];
      $('dnHintBox').innerHTML = `
        ${currentQuestion.hindiMeaning ? `<div style="margin-bottom:6px;"><strong>🇮🇳 Samajho:</strong> ${escapeHtml(currentQuestion.hindiMeaning)}</div>` : ''}
        ${hints.length ? `<div><strong>💡 Keywords:</strong> ${hints.map(w => `<span class="score-pill">${escapeHtml(w)}</span>`).join(' ')}</div>` : ''}
      `;

      $('dnReplayQBtn').disabled = false;
      $('dnMicBtn').disabled = false;

      if (currentQuestionAudio) {
        playLoudBase64Mp3(currentQuestionAudio).catch(() => {});
      }
    } catch (err) {
      $('dnQuestionText').textContent = 'Tap "Next" to load a new .NET Core / MVC question.';
      showToast(err.message);
    } finally {
      isBusy = false;
    }
  }

  async function finishMockAndShowReport() {
    mockActive = false;
    updateMockUiBar();

    if (!mockRounds.length) {
      showToast('Mock interview ended before any answers were submitted.');
      return;
    }

    const reportEl = $('dnMockReportCard');
    reportEl.classList.remove('hidden');
    reportEl.innerHTML = `<p class="muted" style="text-align:center;">⏳ Hiring Panel is compiling your Final Selection Report Card...</p>`;
    $('dnResultCard').classList.add('hidden');

    try {
      const res = await api.getDotnetMockSummary(mockRounds);
      const r = res.report || {};
      const decisionLower = String(r.hiringDecision || '').toLowerCase();
      const bannerCls = decisionLower.includes('selected') ? 'selected' : decisionLower.includes('hold') ? 'hold' : 'prep';

      if (bannerCls === 'selected' && typeof window.celebrateConfetti === 'function') {
        window.celebrateConfetti();
      }

      reportEl.innerHTML = `
        <div class="dn-hiring-banner ${bannerCls}">
          🏆 ${escapeHtml(r.hiringDecision || 'MOCK COMPLETE')}
        </div>
        <div class="dn-score-grid">
          <div class="dn-score-box">
            <span class="muted">Tech Avg (.NET)</span>
            <strong>${r.avgTech || 0}%</strong>
          </div>
          <div class="dn-score-box">
            <span class="muted">English Clarity</span>
            <strong>${r.avgComm || 0}%</strong>
          </div>
        </div>
        <p style="font-size:13.5px;line-height:1.5;margin:6px 0;"><strong>Panel Verdict (${r.totalQuestions} Qs):</strong> ${escapeHtml(r.panelVerdict || '')}</p>

        ${(r.topStrengths || []).length ? `
          <div class="dn-feedback-block ok">
            <strong>✅ Top Strengths:</strong>
            <ul>${r.topStrengths.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
          </div>` : ''}

        ${(r.priorityTopicsToRevise || []).length ? `
          <div class="dn-feedback-block warn">
            <strong>🎯 Priority Topics to Revise:</strong>
            <ul>${r.priorityTopicsToRevise.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
          </div>` : ''}

        ${r.hinglishActionPlan ? `
          <div class="dn-feedback-block tip">
            <strong>🇮🇳 Next Step Coach Plan:</strong> ${escapeHtml(r.hinglishActionPlan)}
          </div>` : ''}

        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">
          <button id="dnReportOpenRevBtn" class="btn-outline" style="flex:1;">📖 Open Revision Bank</button>
          <button id="dnReportNewMockBtn" class="btn-primary" style="flex:1;">🎯 New 10-Q Mock</button>
        </div>
      `;

      $('dnReportOpenRevBtn')?.addEventListener('click', () => switchSubTab('revision'));
      $('dnReportNewMockBtn')?.addEventListener('click', startMockInterview);
      reportEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      reportEl.innerHTML = `<p class="muted">Could not generate report: ${escapeHtml(err.message)}</p>`;
    }
  }

  function startMockInterview() {
    mockActive = true;
    mockIndex = 0;
    mockRounds = [];
    updateMockUiBar();
    showToast('🎯 10-Question .NET Core & MVC Mock Interview started!');
    loadNextQuestion();
  }

  async function toggleMicRecording() {
    if (isBusy || !currentQuestion) return;

    if (isRecording && recorder) {
      recorder.stop();
      return;
    }

    stopLoudAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getSupportedMimeType();
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunks = [];

      recorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        isRecording = false;
        stream.getTracks().forEach(t => t.stop());
        $('dnMicBtn').classList.remove('recording');
        $('dnMicBtn').innerHTML = '⏳ Evaluating your .NET answer...';
        $('dnMicBtn').disabled = true;

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        await submitAnswer({ audioBlob: blob });
      };

      recorder.start();
      isRecording = true;
      $('dnMicBtn').classList.add('recording');
      $('dnMicBtn').innerHTML = '⏹️ Stop & Submit Answer';
    } catch {
      showToast('Mic permission required — ya neeche type karke answer de sakte ho!');
    }
  }

  async function submitAnswer({ audioBlob = null, typedText = '' }) {
    if (!currentQuestion) return;
    isBusy = true;
    $('dnMicBtn').disabled = true;

    try {
      const fd = new FormData();
      fd.append('topic', currentQuestion.topic || 'ASP.NET Core MVC');
      fd.append('subtopic', currentQuestion.subtopic || 'general');
      fd.append('difficulty', currentQuestion.difficulty || 'intermediate');
      fd.append('question', currentQuestion.question || '');
      fd.append('codeSnippet', currentQuestion.codeSnippet || '');

      if (audioBlob && audioBlob.size >= 400) {
        fd.append('audio', audioBlob, 'dotnet_answer.webm');
      } else if (typedText) {
        fd.append('text', typedText);
      } else {
        throw new Error('Kuch bol kar ya type karke answer submit karo!');
      }

      const res = await api.evaluateDotnetAnswer(fd);
      if (res.stats) renderStats(res.stats);
      lastIdealAudio = res.idealAudioBase64 || null;

      const ev = res.evaluation || {};
      const attemptId = res.attemptId || '';
      lastFollowUpQuestion = ev.followUpQuestion || '';

      if (mockActive) {
        mockRounds.push({
          topic: currentQuestion.topic,
          difficulty: currentQuestion.difficulty,
          question: currentQuestion.question,
          technicalScore: ev.technicalScore || 0,
          communicationScore: ev.communicationScore || 0,
          overallScore: ev.overallScore || 0,
          verdict: ev.verdict || '',
          missingKeyPoints: ev.missingKeyPoints || []
        });
      }

      if (ev.overallScore >= 78 && typeof window.celebrateConfetti === 'function') {
        window.celebrateConfetti();
      }

      const verdictClass = ev.verdict === 'Strong Hire'
        ? 'strong-hire'
        : ev.verdict === 'Hire'
          ? 'hire'
          : ev.verdict === 'Borderline'
            ? 'borderline'
            : 'needs-prep';

      const rightHtml = (ev.whatYouGotRight || []).length
        ? `<div class="dn-feedback-block ok">
            <strong>✅ What You Got Right:</strong>
            <ul>${ev.whatYouGotRight.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
          </div>`
        : '';

      const missingHtml = (ev.missingKeyPoints || []).length
        ? `<div class="dn-feedback-block warn">
            <strong>⚠️ Missing Key Points:</strong>
            <ul>${ev.missingKeyPoints.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
          </div>`
        : '';

      const fixedCodeHtml = ev.fixedCode
        ? `<div style="margin-top:8px;">
            <strong style="font-size:12.5px;">✅ Corrected Code:</strong>
            <pre class="dn-code-box" style="margin-top:4px;"><code>${escapeHtml(ev.fixedCode)}</code></pre>
          </div>`
        : '';

      const isLastMockQ = mockActive && mockIndex >= MOCK_PLAN.length - 1;
      const nextBtnLabel = isLastMockQ
        ? '🏆 View Final Report Card'
        : mockActive
          ? `Next Mock Q (${mockIndex + 2}/${MOCK_PLAN.length}) →`
          : 'Next New Question →';

      const followBtnHtml = !mockActive && lastFollowUpQuestion
        ? `<button id="dnFollowUpBtn" class="btn-outline" style="flex:1;border-color:#7c3aed;color:#7c3aed;">🔥 Cross-Question</button>`
        : '';

      $('dnResultCard').innerHTML = `
        <div class="rec-top" style="margin-bottom:10px;gap:6px;">
          <span class="dn-verdict-pill ${verdictClass}">${escapeHtml(ev.verdict || 'Evaluated')}</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="score-pill">Overall: ${ev.overallScore || 0}%</span>
            ${attemptId ? `<button id="dnBookmarkResultBtn" class="dn-bookmark-btn" data-id="${escapeHtml(attemptId)}">☆ Save</button>` : ''}
          </div>
        </div>

        <div class="dn-score-grid">
          <div class="dn-score-box">
            <span class="muted">Technical (.NET)</span>
            <strong>${ev.technicalScore || 0}%</strong>
          </div>
          <div class="dn-score-box">
            <span class="muted">English Clarity</span>
            <strong>${ev.communicationScore || 0}%</strong>
          </div>
        </div>

        <p style="font-size:13px;margin:8px 0;"><strong>You answered:</strong> "${escapeHtml(res.userAnswer)}"</p>

        ${rightHtml}
        ${missingHtml}

        ${ev.englishCorrection ? `<div class="dn-feedback-block info"><strong>🗣️ Interview English Polish:</strong> ${escapeHtml(ev.englishCorrection)}</div>` : ''}

        <div class="dn-ideal-box">
          <div class="rec-top" style="margin-bottom:6px;">
            <strong>🌟 Ideal 4-Yr Senior Answer</strong>
            <button id="dnPlayIdealBtn" class="btn-xs" style="background:#4f46e5;">🔊 Listen</button>
          </div>
          <p style="font-size:13.5px;line-height:1.55;margin:0;">${escapeHtml(ev.idealSeniorAnswer)}</p>
          ${fixedCodeHtml}
        </div>

        ${ev.hinglishCoachNote ? `<div class="dn-feedback-block tip"><strong>🇮🇳 Hinglish Concept &amp; Tip:</strong> ${escapeHtml(ev.hinglishCoachNote)}</div>` : ''}

        ${!mockActive && lastFollowUpQuestion ? `<p class="muted" style="font-size:12px;margin:8px 0 4px;"><strong>🔥 Next Cross-Question Ready:</strong> "${escapeHtml(lastFollowUpQuestion)}"</p>` : ''}

        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">
          ${followBtnHtml}
          <button id="dnNextAfterEvalBtn" class="btn-primary" style="flex:1;">${nextBtnLabel}</button>
        </div>
      `;

      $('dnResultCard').classList.remove('hidden');

      $('dnBookmarkResultBtn')?.addEventListener('click', async e => {
        const btn = e.currentTarget;
        try {
          const bk = await api.toggleDotnetBookmark(attemptId);
          btn.classList.toggle('saved', bk.isBookmarked);
          btn.textContent = bk.isBookmarked ? '⭐ Saved' : '☆ Save';
          showToast(bk.isBookmarked ? '⭐ Saved to Revision Bank!' : 'Removed from Bookmarks');
        } catch (err) {
          showToast(err.message);
        }
      });

      $('dnPlayIdealBtn')?.addEventListener('click', () => {
        if (lastIdealAudio) {
          playLoudBase64Mp3(lastIdealAudio).catch(() => speakText(ev.idealSeniorAnswer));
        } else {
          speakText(ev.idealSeniorAnswer);
        }
      });

      $('dnFollowUpBtn')?.addEventListener('click', () => {
        loadNextQuestion({
          customFollowUp: lastFollowUpQuestion,
          followUpTopic: currentQuestion?.topic || 'ASP.NET Core MVC'
        });
      });

      $('dnNextAfterEvalBtn')?.addEventListener('click', () => {
        if (mockActive) {
          if (mockIndex >= MOCK_PLAN.length - 1) {
            finishMockAndShowReport();
          } else {
            mockIndex += 1;
            updateMockUiBar();
            loadNextQuestion();
          }
        } else {
          loadNextQuestion();
        }
      });

      if (onProgressUpdated) onProgressUpdated();
    } catch (err) {
      showToast(err.message);
    } finally {
      isBusy = false;
      $('dnMicBtn').disabled = false;
      $('dnMicBtn').innerHTML = '🎙️ Tap & Speak Answer in English';
    }
  }

  // --- Revision Bank Tab ---
  async function loadRevisionBank() {
    const listEl = $('dnRevisionList');
    if (!listEl) return;
    listEl.innerHTML = `<p class="muted" style="text-align:center;">Loading your saved .NET Q&A Revision Bank...</p>`;

    try {
      const res = await api.getDotnetRevisionBank(revFilter);
      const items = res.items || [];
      if (!items.length) {
        const emptyMsg = revFilter === 'bookmarked'
          ? 'Abhi koi question ⭐ Bookmark nahi kiya. Answer evaluate hone ke baad "☆ Save" tap karo!'
          : revFilter === 'weak'
            ? 'Badhiya! Koi weak question (<75%) pending nahi hai.'
            : 'Abhi tak koi interview question attempt nahi kiya — Interview tab mein pehla answer do!';
        listEl.innerHTML = `<div class="panel" style="text-align:center;padding:20px;"><p class="muted">${emptyMsg}</p></div>`;
        return;
      }

      listEl.innerHTML = items.map(item => `
        <article class="dn-rev-card" data-rev-id="${escapeHtml(item.id)}">
          <div class="rec-top" style="gap:6px;">
            <span class="rec-badge" style="background:#5b21b6;font-size:10.5px;">${escapeHtml(item.topic)}</span>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="score-pill" style="${item.techScore < 75 ? 'background:#fef3c7;color:#b45309;' : ''}">Tech ${item.techScore}%</span>
              <button class="dn-bookmark-btn ${item.isBookmarked ? 'saved' : ''}" data-bk-id="${escapeHtml(item.id)}">${item.isBookmarked ? '⭐ Saved' : '☆ Save'}</button>
            </div>
          </div>

          <div class="dn-rev-q">${escapeHtml(item.question)}</div>
          ${item.codeSnippet ? `<pre class="dn-code-box" style="font-size:11.5px;padding:10px;"><code>${escapeHtml(item.codeSnippet)}</code></pre>` : ''}

          <div class="dn-ideal-box" style="margin:8px 0;padding:10px;">
            <div class="rec-top" style="margin-bottom:4px;">
              <strong style="font-size:12.5px;">🌟 Ideal Answer</strong>
              <button class="btn-xs dn-rev-listen" style="background:#4f46e5;" data-text="${escapeHtml(item.idealAnswer)}">🔊 Listen</button>
            </div>
            <p style="font-size:13px;line-height:1.5;margin:0;">${escapeHtml(item.idealAnswer)}</p>
          </div>

          ${(item.missingConcepts || []).length ? `
            <div style="font-size:12px;color:#b45309;margin-bottom:8px;">
              <strong>⚠️ Remember:</strong> ${item.missingConcepts.map(m => escapeHtml(m)).join(' • ')}
            </div>` : ''}

          <button class="btn-outline full-w dn-rev-repractice" style="font-size:12.5px;padding:7px;"
            data-q="${escapeHtml(item.question)}"
            data-topic="${escapeHtml(item.topic)}"
            data-code="${escapeHtml(item.codeSnippet || '')}">
            🔁 Re-Practice This Question by Voice
          </button>
        </article>
      `).join('');

      listEl.querySelectorAll('.dn-bookmark-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const bk = await api.toggleDotnetBookmark(btn.dataset.bkId);
            btn.classList.toggle('saved', bk.isBookmarked);
            btn.textContent = bk.isBookmarked ? '⭐ Saved' : '☆ Save';
            if (revFilter === 'bookmarked' && !bk.isBookmarked) loadRevisionBank();
          } catch (err) {
            showToast(err.message);
          }
        });
      });

      listEl.querySelectorAll('.dn-rev-listen').forEach(btn => {
        btn.addEventListener('click', () => {
          stopLoudAudio();
          speakText(btn.dataset.text || '');
        });
      });

      listEl.querySelectorAll('.dn-rev-repractice').forEach(btn => {
        btn.addEventListener('click', () => {
          mockActive = false;
          updateMockUiBar();
          switchSubTab('interview');
          loadNextQuestion({
            customFollowUp: btn.dataset.q || '',
            followUpTopic: btn.dataset.topic || 'ASP.NET Core MVC',
            customCodeSnippet: btn.dataset.code || ''
          });
        });
      });
    } catch (err) {
      listEl.innerHTML = `<p class="muted" style="text-align:center;">${escapeHtml(err.message)}</p>`;
    }
  }

  function switchSubTab(tab) {
    activeTab = tab;
    document.querySelectorAll('#dnMainTabSeg .seg').forEach(b => {
      b.classList.toggle('active', b.dataset.dnTab === tab);
    });
    $('dnTabInterview').classList.toggle('hidden', tab !== 'interview');
    $('dnTabRevision').classList.toggle('hidden', tab !== 'revision');
    if (tab === 'revision') loadRevisionBank();
  }

  async function openDotnetInterview() {
    switchView('dotnet-interview');
    updateMockUiBar();
    await loadStatsAndDomains();
    if (!currentQuestion) {
      await loadNextQuestion();
    }
  }

  function bindEvents() {
    $('openDotnetInterviewBtn')?.addEventListener('click', openDotnetInterview);

    $('dnBackBtn')?.addEventListener('click', () => {
      stopLoudAudio();
      if (isRecording && recorder) {
        try { recorder.stop(); } catch {}
      }
      switchView('home');
    });

    document.querySelectorAll('#dnMainTabSeg .seg').forEach(btn => {
      btn.addEventListener('click', () => switchSubTab(btn.dataset.dnTab || 'interview'));
    });

    document.querySelectorAll('#dnRevFilterSeg .seg').forEach(btn => {
      btn.addEventListener('click', () => {
        revFilter = btn.dataset.revFilter || 'all';
        document.querySelectorAll('#dnRevFilterSeg .seg').forEach(b => {
          b.classList.toggle('active', b.dataset.revFilter === revFilter);
        });
        loadRevisionBank();
      });
    });

    $('dnStartMockBtn')?.addEventListener('click', startMockInterview);
    $('dnEndMockBtn')?.addEventListener('click', finishMockAndShowReport);

    $('dnTopicSelect')?.addEventListener('change', e => {
      selectedTopicId = e.target.value || 'adaptive';
      loadNextQuestion();
    });

    document.querySelectorAll('#dnLevelSeg .seg').forEach(btn => {
      btn.addEventListener('click', () => {
        difficultyMode = btn.dataset.dnLevel || 'auto';
        document.querySelectorAll('#dnLevelSeg .seg').forEach(b => {
          b.classList.toggle('active', b.dataset.dnLevel === difficultyMode);
        });
        loadNextQuestion();
      });
    });

    document.querySelectorAll('#dnStyleSeg .seg').forEach(btn => {
      btn.addEventListener('click', () => {
        questionStyle = btn.dataset.dnStyle || 'auto';
        document.querySelectorAll('#dnStyleSeg .seg').forEach(b => {
          b.classList.toggle('active', b.dataset.dnStyle === questionStyle);
        });
        loadNextQuestion();
      });
    });

    $('dnReplayQBtn')?.addEventListener('click', () => {
      if (!currentQuestion) return;
      if (currentQuestionAudio) {
        playLoudBase64Mp3(currentQuestionAudio).catch(() => speakText(currentQuestion.question));
      } else {
        speakText(currentQuestion.question);
      }
    });

    $('dnShowHintBtn')?.addEventListener('click', () => {
      $('dnHintBox').classList.remove('hidden');
      $('dnShowHintBtn').classList.add('hidden');
    });

    $('dnSkipBtn')?.addEventListener('click', () => loadNextQuestion());
    $('dnMicBtn')?.addEventListener('click', toggleMicRecording);

    $('dnTypeSendBtn')?.addEventListener('click', () => {
      const inp = $('dnTypeInput');
      const val = inp.value.trim();
      if (!val || isBusy) return;
      inp.value = '';
      submitAnswer({ typedText: val });
    });

    $('dnTypeInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') $('dnTypeSendBtn').click();
    });
  }

  return { bindEvents, openDotnetInterview };
}
