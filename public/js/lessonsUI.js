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

export function createLessonsController({ showToast, speakText, switchView, onProgressUpdated }) {
  let activeDetail = null;
  let currentStage = 1;
  let stage2Idx = 0;
  let stage3Idx = 0;
  let stage4History = [];
  let stage4TurnIndex = 0;
  let stage4TotalTurns = 4;
  let stage4Finished = false;
  let turnScores = [];
  let userUtterances = [];

  // Voice recording helper for lesson stages 2, 3, 4
  let activeRecorder = null;
  let activeChunks = [];
  let isRecording = false;
  let activeAudio = null;

  function playBase64(b64) {
    if (!b64) return;
    playLoudBase64Mp3(b64, { gainLevel: 1.8 });
  }

  async function toggleLessonRecording(btnEl, onBlobReady) {
    if (isRecording && activeRecorder) {
      isRecording = false;
      btnEl.classList.remove('recording');
      if (activeRecorder.state !== 'inactive') activeRecorder.stop();
      return;
    }
    try {
      if (activeAudio) activeAudio.pause();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getSupportedMimeType();
      activeRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      activeChunks = [];
      activeRecorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) activeChunks.push(e.data);
      };
      activeRecorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(activeChunks, { type: activeRecorder.mimeType || 'audio/webm' });
        if (blob.size < 450) {
          showToast('Recording too short—please speak clearly.');
          return;
        }
        onBlobReady(blob);
      };
      activeRecorder.start();
      isRecording = true;
      btnEl.classList.add('recording');
      btnEl.textContent = '⏹️ Stop & Check';
    } catch {
      showToast('Please allow microphone permission to practice speaking.');
    }
  }

  let cachedModulesData = null;

  // ==========================================================================
  // 1. COMPACT "START LESSONS" ENTRY CARD ON HOME + DEDICATED LESSONS HUB
  // ==========================================================================
  async function loadModulesList() {
    const container = $('lessonsModulesContainer');
    if (!container) return;
    try {
      const data = await api.getLessonModules();
      cachedModulesData = data;
      const { totalXp, completedLessons, totalLessons, recommendedLesson } = data;
      const pct = totalLessons ? Math.round((completedLessons / totalLessons) * 100) : 0;

      container.innerHTML = `
        <div class="start-lessons-card" id="openLessonsHubBtn">
          <div class="rec-top">
            <span class="rec-badge">📚 START LESSONS</span>
            <span class="xp-pill">⭐ ${totalXp} XP</span>
          </div>
          <h3>Structured Speaking Path (5 Modules)</h3>
          <p>${recommendedLesson ? `Next up: <strong>${escapeHtml(recommendedLesson.title)}</strong> (${recommendedLesson.duration_minutes}m)` : 'All 15 bite-sized guided lessons unlocked!'}</p>
          <div class="sl-bar-row">
            <div class="mod-bar"><div class="mod-bar-fill" style="width:${pct}%;background:var(--primary);"></div></div>
            <span>${completedLessons}/${totalLessons}</span>
          </div>
          <div class="sl-cta">Open All 5 Modules & Lessons →</div>
        </div>
      `;
      $('openLessonsHubBtn').onclick = () => openLessonsHub();
    } catch (err) {
      console.warn('loadModulesList error:', err);
    }
  }

  async function openLessonsHub() {
    try {
      cachedModulesData = await api.getLessonModules();
    } catch {}
    if (!cachedModulesData) return;

    const { totalXp, completedLessons, totalLessons, recommendedLesson, modules } = cachedModulesData;
    $('lhXpPill').textContent = `⭐ ${totalXp} XP`;
    $('lhSubTitle').textContent = `${completedLessons}/${totalLessons} Lessons Completed`;

    let html = '';
    if (recommendedLesson) {
      html += `
        <div class="lh-hero">
          <div class="lh-hero-top">
            <span class="hero-badge">✨ RECOMMENDED NEXT</span>
            <span style="font-size:12px;font-weight:700;">⏱️ ${recommendedLesson.duration_minutes}m • +${recommendedLesson.xp_reward} XP</span>
          </div>
          <h2>${escapeHtml(recommendedLesson.moduleIcon)} ${escapeHtml(recommendedLesson.title)}</h2>
          <p>${escapeHtml(recommendedLesson.description)}</p>
          <button class="btn-white" data-open-lesson="${recommendedLesson.id}">
            ${recommendedLesson.status === 'in_progress' ? `▶ Resume Stage ${recommendedLesson.currentStage}/4` : '🎙️ Start 4-Stage Lesson'}
          </button>
        </div>
      `;
    }

    modules.forEach((mod, mIdx) => {
      const pct = mod.totalCount ? Math.round((mod.completedCount / mod.totalCount) * 100) : 0;
      html += `
        <details class="module-accordion" style="border-left:4px solid ${mod.color};" ${mIdx === 0 ? 'open' : ''}>
          <summary class="module-header">
            <div class="mod-icon" style="background:${mod.color}1a;color:${mod.color};">${mod.icon}</div>
            <div class="mod-info">
              <span class="mod-num-pill" style="background:${mod.color}18;color:${mod.color};">MODULE 0${mod.order_index}</span>
              <strong>${escapeHtml(mod.title.replace(/^Module \d+:\s*/i, ''))}</strong>
              <small>${escapeHtml(mod.subtitle)}</small>
              <div class="mod-bar-wrap">
                <div class="mod-bar"><div class="mod-bar-fill" style="width:${pct}%;background:${mod.color};"></div></div>
                <span>${mod.completedCount}/${mod.totalCount}</span>
              </div>
            </div>
          </summary>
          <div class="module-lessons-list">
            ${mod.lessons
              .map(l => {
                const statusIcon = l.status === 'completed' ? '✅' : !l.unlocked ? '🔒' : l.status === 'in_progress' ? '▶️' : '🎙️';
                const actionPill =
                  l.status === 'completed'
                    ? `<span class="les-done-pill">✓ Done</span>`
                    : !l.unlocked
                    ? `<span class="les-lock-pill">Locked</span>`
                    : `<span class="les-start-pill">Start →</span>`;
                return `
                  <button class="lesson-row ${!l.unlocked ? 'locked' : ''} ${l.isRecommended ? 'recommended' : ''}" data-open-lesson="${l.id}" ${!l.unlocked ? 'data-locked="1"' : ''}>
                    <span class="les-status-ico">${statusIcon}</span>
                    <div class="les-body">
                      <strong>${escapeHtml(l.title)}</strong>
                      <div class="les-meta">
                        <span class="level-badge">${escapeHtml(l.difficulty)}</span>
                        <span>⏱️ ${l.duration_minutes}m</span>
                        <span>+${l.xp_reward} XP</span>
                        ${l.bestScore > 0 ? `<span class="les-score">${l.bestScore}%</span>` : ''}
                      </div>
                    </div>
                    ${actionPill}
                  </button>
                `;
              })
              .join('')}
          </div>
        </details>
      `;
    });

    const body = $('lhBody');
    body.innerHTML = html;
    body.querySelectorAll('[data-open-lesson]').forEach(el => {
      el.onclick = () => {
        if (el.dataset.locked === '1') {
          showToast('Complete the previous lesson in this module to unlock! 🔒');
          return;
        }
        openLessonPlayer(el.dataset.openLesson);
      };
    });

    switchView('lessons-hub');
  }

  // ==========================================================================
  // 2. FULL-SCREEN 4-STAGE LESSON PLAYER
  // ==========================================================================
  async function openLessonPlayer(lessonId, forceStage = null) {
    try {
      const detail = await api.getLessonDetail(lessonId);
      activeDetail = detail;
      currentStage = forceStage || (detail.progress?.status === 'completed' ? 1 : detail.progress?.current_stage || 1);
      stage2Idx = 0;
      stage3Idx = 0;
      stage4History = [];
      stage4TurnIndex = 0;
      stage4Finished = false;
      turnScores = [];
      userUtterances = [];

      $('lpLessonTitle').textContent = detail.lesson.title;
      $('lpModuleSub').textContent = `${detail.module.icon} ${detail.module.title} • ${detail.lesson.duration_minutes}m`;

      switchView('lesson-player');
      renderCurrentStage();
    } catch (err) {
      showToast(err.message);
    }
  }

  function updateStepper() {
    document.querySelectorAll('#lpStepper .lp-step').forEach(el => {
      const num = Number(el.dataset.stage);
      el.classList.toggle('active', num === currentStage);
      el.classList.toggle('done', num < currentStage);
    });
    const pct = Math.min(100, (currentStage / 4) * 100);
    $('lpProgressFill').style.width = `${pct}%`;
  }

  function goToStage(stageNum) {
    currentStage = stageNum;
    api.saveLessonProgress(activeDetail.lesson.id, currentStage).catch(() => {});
    renderCurrentStage();
  }

  function renderCurrentStage() {
    updateStepper();
    const step = activeDetail.steps.find(s => s.stage_number === currentStage);
    const body = $('lpStageBody');
    body.innerHTML = '';

    if (currentStage === 1) renderStage1Phrases(body, step?.content?.phrases || []);
    else if (currentStage === 2) renderStage2Repeat(body, step?.content?.sentences || []);
    else if (currentStage === 3) renderStage3GuidedPrompts(body, step?.content?.prompts || []);
    else if (currentStage === 4) renderStage4MiniConversation(body);
  }

  // --- STAGE 1: LEARN KEY PHRASES ---
  function renderStage1Phrases(body, phrases) {
    body.innerHTML = `
      <div class="lp-stage-intro">
        <span class="rec-badge">STAGE 1 OF 4 • LEARN KEY PHRASES</span>
        <h3>Tap 🔊 to hear each phrase & practice aloud</h3>
      </div>
      <div class="stack-list">
        ${phrases
          .map(
            (p, idx) => `
          <div class="phrase-card">
            <div class="phrase-top">
              <strong>${idx + 1}. ${escapeHtml(p.phrase)}</strong>
              <button class="audio-chip" data-speak="${escapeHtml(p.example || p.phrase)}">🔊 Listen</button>
            </div>
            <div class="phrase-ex">"${escapeHtml(p.example)}"</div>
            ${p.hinglish ? `<div class="hinglish-tip">💡 ${escapeHtml(p.hinglish)}</div>` : ''}
          </div>
        `
          )
          .join('')}
      </div>
      <button id="lpNextToStage2" class="btn-primary full-w" style="margin-top:16px;">Continue to Listen & Repeat →</button>
    `;

    body.querySelectorAll('[data-speak]').forEach(btn => {
      btn.onclick = () => speakText(btn.dataset.speak, btn);
    });
    $('lpNextToStage2').onclick = () => goToStage(2);
  }

  // --- STAGE 2: LISTEN & REPEAT (WARM-UP) ---
  function renderStage2Repeat(body, sentences) {
    const sentence = sentences[stage2Idx] || sentences[0] || '';
    body.innerHTML = `
      <div class="lp-stage-intro">
        <span class="rec-badge">STAGE 2 OF 4 • LISTEN & REPEAT (${stage2Idx + 1}/${sentences.length})</span>
        <h3>Listen to the coach, then repeat clearly</h3>
      </div>
      <div class="panel repeat-box">
        <p class="repeat-target">"${escapeHtml(sentence)}"</p>
        <div class="repeat-actions">
          <button id="lpHearTargetBtn" class="btn-outline">🔊 Hear Coach</button>
          <button id="lpRecordRepeatBtn" class="btn-primary">🎙️ Tap to Repeat</button>
        </div>
      </div>
      <div id="lpRepeatFeedback" class="hidden"></div>
      <div class="lp-nav-row">
        <button id="lpSkipRepeatBtn" class="btn-outline">${stage2Idx + 1 < sentences.length ? 'Next Sentence →' : 'Continue to Stage 3 →'}</button>
      </div>
    `;

    $('lpHearTargetBtn').onclick = () => speakText(sentence, $('lpHearTargetBtn'));
    $('lpSkipRepeatBtn').onclick = () => {
      if (stage2Idx + 1 < sentences.length) {
        stage2Idx += 1;
        renderStage2Repeat(body, sentences);
      } else {
        goToStage(3);
      }
    };

    const recBtn = $('lpRecordRepeatBtn');
    recBtn.onclick = () => {
      toggleLessonRecording(recBtn, async blob => {
        recBtn.disabled = true;
        recBtn.textContent = '⏳ Checking...';
        try {
          const form = new FormData();
          form.append('audio', blob, 'repeat.webm');
          form.append('targetSentence', sentence);
          const res = await api.evaluateLessonRepeat(activeDetail.lesson.id, form);
          if (res.score) turnScores.push(res.score);
          if (res.spoken) userUtterances.push(res.spoken);

          const fb = $('lpRepeatFeedback');
          fb.classList.remove('hidden');
          fb.innerHTML = `
            <div class="correction-card" style="width:100%;">
              <div class="score-row">
                <span class="natural-badge">🎯 Clarity Score: ${res.score}%</span>
              </div>
              <div><strong>You said:</strong> "${escapeHtml(res.spoken)}"</div>
              <div class="hinglish-tip">💡 ${escapeHtml(res.tip)}</div>
            </div>
          `;
        } catch (err) {
          showToast(err.message);
        } finally {
          recBtn.disabled = false;
          recBtn.textContent = '🎙️ Try Again';
        }
      });
    };
  }

  // --- STAGE 3: COMPLETE & SPEAK (GUIDED PROMPTS) ---
  function renderStage3GuidedPrompts(body, prompts) {
    const item = prompts[stage3Idx] || prompts[0] || { starter: '', hint: '' };
    body.innerHTML = `
      <div class="lp-stage-intro">
        <span class="rec-badge">STAGE 3 OF 4 • COMPLETE & SPEAK (${stage3Idx + 1}/${prompts.length})</span>
        <h3>Fill in the blanks with your own real answer aloud!</h3>
      </div>
      <div class="panel repeat-box">
        <p class="repeat-target">${escapeHtml(item.starter)}</p>
        <p class="muted" style="margin-bottom:14px;">💡 ${escapeHtml(item.hint)}</p>
        <button id="lpRecordPromptBtn" class="btn-primary full-w">🎙️ Tap & Speak Your Full Sentence</button>
        <form id="lpTypePromptForm" class="inline-text-bar" style="margin-top:10px;">
          <input type="text" id="lpTypePromptInput" placeholder="Or type your completed sentence..." autocomplete="off" />
          <button type="submit" class="send-circle">➤</button>
        </form>
      </div>
      <div id="lpPromptFeedback" class="hidden"></div>
      <div class="lp-nav-row">
        <button id="lpNextPromptBtn" class="btn-outline">${stage3Idx + 1 < prompts.length ? 'Next Prompt →' : 'Start Mini-Conversation →'}</button>
      </div>
    `;

    const handleEval = async (blob = null, text = '') => {
      const btn = $('lpRecordPromptBtn');
      btn.disabled = true;
      btn.textContent = '⏳ Evaluating...';
      try {
        const form = new FormData();
        form.append('starter', item.starter);
        if (blob) form.append('audio', blob, 'prompt.webm');
        if (text) form.append('text', text);
        const res = await api.evaluateLessonPrompt(activeDetail.lesson.id, form);
        if (res.score) turnScores.push(res.score);
        if (res.spoken) userUtterances.push(res.spoken);

        const fb = $('lpPromptFeedback');
        fb.classList.remove('hidden');
        fb.innerHTML = `
          <div class="correction-card" style="width:100%;">
            <div class="score-row">
              <span class="natural-badge">${res.isNatural ? '✓ Natural & Clear' : `Score: ${res.score}%`}</span>
            </div>
            <div><strong>You said:</strong> "${escapeHtml(res.spoken)}"</div>
            ${res.corrected ? `<div class="corr-row"><div><div class="correction-label">Smoother Version</div><div>${escapeHtml(res.corrected)}</div></div><button class="audio-chip" id="lpListenCorr">🔊</button></div>` : ''}
            <div class="hinglish-tip">💡 ${escapeHtml(res.tip)}</div>
          </div>
        `;
        const listenBtn = $('lpListenCorr');
        if (listenBtn && res.corrected) listenBtn.onclick = () => speakText(res.corrected, listenBtn);
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = '🎙️ Speak Again';
      }
    };

    $('lpRecordPromptBtn').onclick = () => toggleLessonRecording($('lpRecordPromptBtn'), blob => handleEval(blob, ''));
    $('lpTypePromptForm').onsubmit = e => {
      e.preventDefault();
      const val = $('lpTypePromptInput').value.trim();
      if (!val) return;
      $('lpTypePromptInput').value = '';
      handleEval(null, val);
    };
    $('lpNextPromptBtn').onclick = () => {
      if (stage3Idx + 1 < prompts.length) {
        stage3Idx += 1;
        renderStage3GuidedPrompts(body, prompts);
      } else {
        goToStage(4);
      }
    };
  }

  // --- STAGE 4: INTERACTIVE MINI-CONVERSATION WITH HINT REPLY CARDS ---
  async function renderStage4MiniConversation(body) {
    body.innerHTML = `
      <div class="lp-stage-intro">
        <span class="rec-badge">STAGE 4 OF 4 • INTERACTIVE MINI-CONVERSATION</span>
        <h3>Answer 3–4 quick questions! Tap a Hint Card anytime if stuck.</h3>
      </div>
      <div id="lpConvFeed" class="lp-conv-feed"></div>
      <div id="lpHintCardsWrap" class="lp-hints-box hidden">
        <div class="muted" style="margin-bottom:6px;font-weight:700;">💡 Hint Reply Cards (tap 🔊 to hear, or tap card to use):</div>
        <div id="lpHintCardsList" class="hints-list"></div>
      </div>
      <div id="lpConvControls" class="lp-conv-controls">
        <button id="lpConvMicBtn" class="btn-primary full-w">🎙️ Tap to Speak Reply</button>
        <button id="lpFinishLessonBtn" class="btn-primary full-w hidden" style="background:linear-gradient(135deg,#059669,#10b981);">🎉 Finish & View Lesson Summary</button>
      </div>
    `;

    const feed = $('lpConvFeed');
    const appendBubble = (role, text, tip = null, audioB64 = null) => {
      const div = document.createElement('div');
      div.className = `bubble ${role === 'assistant' ? 'tutor' : 'user'}`;
      div.innerHTML = `<div>${escapeHtml(text)}</div>`;
      if (role === 'assistant') {
        const meta = document.createElement('div');
        meta.className = 'bubble-meta';
        const btn = document.createElement('button');
        btn.className = 'audio-chip';
        btn.textContent = '🔊 Replay';
        btn.onclick = () => (audioB64 ? playBase64(audioB64) : speakText(text, btn));
        meta.appendChild(btn);
        div.appendChild(meta);
      }
      feed.appendChild(div);
      if (tip) {
        const tipDiv = document.createElement('div');
        tipDiv.className = 'hinglish-tip';
        tipDiv.style.alignSelf = 'flex-end';
        tipDiv.textContent = `💡 ${tip}`;
        feed.appendChild(tipDiv);
      }
      feed.scrollTop = feed.scrollHeight;
    };

    const renderHints = hints => {
      const wrap = $('lpHintCardsWrap');
      const list = $('lpHintCardsList');
      if (!hints || !hints.length || stage4Finished) {
        wrap.classList.add('hidden');
        return;
      }
      list.innerHTML = '';
      hints.forEach(h => {
        const row = document.createElement('div');
        row.className = 'hint-item';
        row.innerHTML = `<span>${escapeHtml(h)}</span><button class="audio-chip">🔊</button>`;
        row.querySelector('button').onclick = e => {
          e.stopPropagation();
          speakText(h, e.target);
        };
        row.onclick = () => sendStage4Turn(null, h);
        list.appendChild(row);
      });
      wrap.classList.remove('hidden');
    };

    const sendStage4Turn = async (blob = null, text = '') => {
      const micBtn = $('lpConvMicBtn');
      micBtn.disabled = true;
      micBtn.textContent = '⏳ Coach replying...';
      try {
        const form = new FormData();
        form.append('turnIndex', String(stage4TurnIndex));
        form.append('history', JSON.stringify(stage4History));
        if (blob) form.append('audio', blob, 'conv.webm');
        if (text) form.append('text', text);

        const res = await api.sendLessonConversationTurn(activeDetail.lesson.id, form);
        stage4History.push({ role: 'user', content: res.spoken });
        stage4History.push({ role: 'assistant', content: res.reply });
        stage4TurnIndex += 1;
        if (res.turnScore) turnScores.push(res.turnScore);
        if (res.spoken) userUtterances.push(res.spoken);

        appendBubble('user', res.spoken, res.inlineTip);
        appendBubble('assistant', res.reply, null, res.audioBase64);
        playBase64(res.audioBase64);

        if (res.isFinalTurn || stage4TurnIndex >= stage4TotalTurns) {
          stage4Finished = true;
          micBtn.classList.add('hidden');
          $('lpHintCardsWrap').classList.add('hidden');
          $('lpFinishLessonBtn').classList.remove('hidden');
        } else {
          renderHints(res.hints);
        }
      } catch (err) {
        showToast(err.message);
      } finally {
        micBtn.disabled = false;
        micBtn.textContent = '🎙️ Tap to Speak Reply';
      }
    };

    // Start Stage 4 with AI opening question
    try {
      const start = await api.startLessonConversation(activeDetail.lesson.id);
      stage4TotalTurns = start.totalTurns || 4;
      stage4History = [{ role: 'assistant', content: start.reply }];
      appendBubble('assistant', start.reply, null, start.audioBase64);
      playBase64(start.audioBase64);
      renderHints(start.hints);
    } catch (err) {
      showToast(err.message);
    }

    $('lpConvMicBtn').onclick = () => toggleLessonRecording($('lpConvMicBtn'), blob => sendStage4Turn(blob, ''));
    $('lpFinishLessonBtn').onclick = () => completeAndShowSummary();
  }

  // --- INSTANT LESSON SUMMARY SCREEN ---
  async function completeAndShowSummary() {
    const body = $('lpStageBody');
    body.innerHTML = `<div class="panel" style="text-align:center;padding:28px;"><p class="muted">⏳ Generating your Instant Lesson Summary & XP badge...</p></div>`;

    try {
      const res = await api.completeLesson(activeDetail.lesson.id, { turnScores, userUtterances });
      window.celebrateConfetti?.();
      const s = res.summary || {};

      body.innerHTML = `
        <div class="lesson-complete-hero">
          <div class="lc-badge">${escapeHtml(s.badgeTitle || '🌟 Lesson Completed')}</div>
          <h2>Awesome Work!</h2>
          <div class="lc-stats">
            <div class="stat-tile"><strong>${res.score}%</strong><span>Score</span></div>
            <div class="stat-tile"><strong style="color:var(--emerald);">+${res.xpEarned} XP</strong><span>Earned</span></div>
          </div>
        </div>

        <div class="panel">
          <h4>✨ Speaking Highlights</h4>
          <p style="font-size:13.5px;margin-top:6px;">🎯 <strong>Clarity:</strong> ${escapeHtml(s.clarityHighlight || '')}</p>
          <p style="font-size:13.5px;margin-top:6px;">🛠️ <strong>Phrasing:</strong> ${escapeHtml(s.grammarHighlight || '')}</p>
        </div>

        <div class="panel">
          <h4>💡 1–2 Actionable Tips</h4>
          <ul class="lp-tips-list">
            ${(s.actionableTips || []).map(t => `<li>${escapeHtml(t)}</li>`).join('')}
          </ul>
        </div>

        <div class="panel">
          <h4>✅ Key Phrases Practiced</h4>
          <div class="stack-list" style="margin-top:8px;">
            ${(res.phrasesPracticed || []).map(p => `<div class="micro-card" style="cursor:default;">✓ ${escapeHtml(p)}</div>`).join('')}
          </div>
        </div>

        <div class="lp-summary-actions">
          <button id="lpRetryBtn" class="btn-outline">↻ Retry Lesson</button>
          ${res.nextLesson
            ? `<button id="lpNextLessonBtn" class="btn-primary">Next Lesson →</button>`
            : `<button id="lpBackHomeBtn" class="btn-primary">Back to Modules</button>`
          }
        </div>
      `;

      $('lpRetryBtn').onclick = () => openLessonPlayer(activeDetail.lesson.id, 1);
      if ($('lpNextLessonBtn') && res.nextLesson) {
        $('lpNextLessonBtn').onclick = () => openLessonPlayer(res.nextLesson.id, 1);
      }
      if ($('lpBackHomeBtn')) {
        $('lpBackHomeBtn').onclick = () => {
          switchView('home');
          loadModulesList();
        };
      }

      onProgressUpdated?.();
      loadModulesList();
    } catch (err) {
      showToast(err.message);
    }
  }

  function bindEvents() {
    $('lhBackBtn').onclick = () => {
      switchView('home');
      loadModulesList();
    };

    $('lpBackBtn').onclick = () => {
      stopLoudAudio();
      openLessonsHub();
    };

    document.querySelectorAll('#lpStepper .lp-step').forEach(el => {
      el.onclick = () => {
        if (!activeDetail) return;
        goToStage(Number(el.dataset.stage));
      };
    });
  }

  return {
    bindEvents,
    loadModulesList,
    openLessonsHub,
    openLessonPlayer
  };
}
