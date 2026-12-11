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

export function createDotnetInterviewController({ showToast, speakText, switchView, onProgressUpdated }) {
  let selectedTopicId = 'adaptive';
  let difficultyMode = 'auto'; // auto (random basic->adv) | basic | intermediate | advanced
  let currentQuestion = null;
  let currentQuestionAudio = null;
  let lastIdealAudio = null;
  let lastFollowUpQuestion = '';
  let sessionAskedQuestions = [];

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
      summaryEl.innerHTML = `<span class="muted">Self-Learning Memory ready — har answer ke baad AI aapke weak & strong .NET areas seekhta jayega aur kabhi question repeat nahi karega.</span>`;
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

  async function loadNextQuestion({ customFollowUp = '', followUpTopic = '' } = {}) {
    if (isBusy) return;
    isBusy = true;
    stopLoudAudio();

    $('dnResultCard').classList.add('hidden');
    $('dnHintBox').classList.add('hidden');
    $('dnShowHintBtn').classList.remove('hidden');
    $('dnQuestionText').textContent = '⏳ Principal .NET Interviewer is preparing a brand-new 4-Yr question...';
    $('dnAdaptiveReason').textContent = '';
    $('dnTopicTag').textContent = '4+ YRS .NET';
    $('dnContextTag').textContent = 'Self-Learning';
    $('dnReplayQBtn').disabled = true;
    $('dnMicBtn').disabled = true;
    currentQuestionAudio = null;
    lastIdealAudio = null;
    lastFollowUpQuestion = '';

    try {
      const res = await api.getNextDotnetQuestion({
        topicId: selectedTopicId,
        difficultyMode,
        sessionAskedQuestions,
        customFollowUp,
        followUpTopic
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
      $('dnContextTag').textContent = currentQuestion.interviewContext || 'Interview';
      $('dnQuestionText').textContent = currentQuestion.question;
      $('dnAdaptiveReason').textContent = currentQuestion.adaptiveReason ? `🧠 ${currentQuestion.adaptiveReason}` : '';

      const hints = currentQuestion.hintKeywords || [];
      $('dnHintBox').innerHTML = `
        ${currentQuestion.hindiMeaning ? `<div style="margin-bottom:6px;"><strong>🇮🇳 Samajho:</strong> ${escapeHtml(currentQuestion.hindiMeaning)}</div>` : ''}
        ${hints.length ? `<div><strong>💡 Keywords:</strong> ${hints.map(w => `<span class="score-pill">${escapeHtml(w)}</span>`).join(' ')}</div>` : ''}
      `;

      $('dnReplayQBtn').disabled = false;
      $('dnMicBtn').disabled = false;

      // Auto-speak the interviewer's question aloud
      if (currentQuestionAudio) {
        playLoudBase64Mp3(currentQuestionAudio).catch(() => {});
      }
    } catch (err) {
      $('dnQuestionText').textContent = 'Tap "Next Question" to load a new .NET question.';
      showToast(err.message);
    } finally {
      isBusy = false;
    }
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
      fd.append('topic', currentQuestion.topic || 'C# Internals & Modern C#');
      fd.append('subtopic', currentQuestion.subtopic || 'general');
      fd.append('difficulty', currentQuestion.difficulty || 'senior');
      fd.append('question', currentQuestion.question || '');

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
      lastFollowUpQuestion = ev.followUpQuestion || '';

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
            <strong>⚠️ Missing 4-Yr .NET Key Points:</strong>
            <ul>${ev.missingKeyPoints.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
          </div>`
        : '';

      const followBtnHtml = lastFollowUpQuestion
        ? `<button id="dnFollowUpBtn" class="btn-outline" style="flex:1;border-color:#7c3aed;color:#7c3aed;">🔥 Cross-Question</button>`
        : '';

      $('dnResultCard').innerHTML = `
        <div class="rec-top" style="margin-bottom:10px;">
          <span class="dn-verdict-pill ${verdictClass}">${escapeHtml(ev.verdict || 'Evaluated')}</span>
          <span class="score-pill">Overall: ${ev.overallScore || 0}%</span>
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
        </div>

        ${ev.hinglishCoachNote ? `<div class="dn-feedback-block tip"><strong>🇮🇳 Hinglish Concept & Tip:</strong> ${escapeHtml(ev.hinglishCoachNote)}</div>` : ''}

        ${lastFollowUpQuestion ? `<p class="muted" style="font-size:12px;margin:8px 0 4px;"><strong>🔥 Next Cross-Question Ready:</strong> "${escapeHtml(lastFollowUpQuestion)}"</p>` : ''}

        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">
          ${followBtnHtml}
          <button id="dnNextAfterEvalBtn" class="btn-primary" style="flex:1;">Next New Question →</button>
        </div>
      `;

      $('dnResultCard').classList.remove('hidden');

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
          followUpTopic: currentQuestion?.topic || 'C# Internals & Modern C#'
        });
      });

      $('dnNextAfterEvalBtn')?.addEventListener('click', () => loadNextQuestion());

      if (onProgressUpdated) onProgressUpdated();
    } catch (err) {
      showToast(err.message);
    } finally {
      isBusy = false;
      $('dnMicBtn').disabled = false;
      $('dnMicBtn').innerHTML = '🎙️ Tap & Speak Answer in English';
    }
  }

  async function openDotnetInterview() {
    switchView('dotnet-interview');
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
