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

export function createTranslateDrillController({ showToast, speakText, switchView, onProgressUpdated }) {
  let mode = 'auto'; // auto | easy | medium | hard
  let activeDifficulty = 'easy';
  let currentPrompt = null;
  let recentPrompts = [];
  let streak = 0;
  let totalDone = 0;
  let lastResultAudio = null;

  let recorder = null;
  let chunks = [];
  let isRecording = false;
  let isBusy = false;

  function resolveNextDifficulty() {
    if (mode !== 'auto') return mode;
    if (streak >= 6) return 'hard';
    if (streak >= 3) return 'medium';
    return 'easy';
  }

  function updateHeaderStats() {
    $('tdStreakBadge').textContent = `🔥 ${streak}`;
    $('tdDoneBadge').textContent = `✅ ${totalDone}`;
    document.querySelectorAll('#tdLevelSeg .seg').forEach(b => {
      b.classList.toggle('active', b.dataset.tdLevel === mode);
    });
  }

  async function loadNextSentence() {
    if (isBusy) return;
    isBusy = true;
    stopLoudAudio();
    activeDifficulty = resolveNextDifficulty();
    updateHeaderStats();

    $('tdResultCard').classList.add('hidden');
    $('tdHintWords').classList.add('hidden');
    $('tdShowHintBtn').classList.remove('hidden');
    $('tdHindiText').textContent = '⏳ Generating fresh Hindi sentence...';
    $('tdHinglishText').textContent = '';
    $('tdTopicTag').textContent = activeDifficulty.toUpperCase();
    $('tdMicBtn').disabled = true;

    try {
      const res = await api.getNextTranslateSentence({
        difficulty: activeDifficulty,
        recentPrompts
      });
      currentPrompt = res.prompt;
      recentPrompts.push(currentPrompt.hinglish);
      if (recentPrompts.length > 15) recentPrompts.shift();

      const levelEmoji = activeDifficulty === 'hard' ? '🔴 HARD' : activeDifficulty === 'medium' ? '🟡 MEDIUM' : '🟢 EASY';
      $('tdTopicTag').textContent = `${levelEmoji} • ${currentPrompt.topicTag}`;
      $('tdHindiText').textContent = currentPrompt.hindi;
      $('tdHinglishText').textContent = `"${currentPrompt.hinglish}"`;

      const hints = currentPrompt.hintWords || [];
      $('tdHintWords').innerHTML = hints.length
        ? `💡 Keywords: ${hints.map(w => `<span class="score-pill">${escapeHtml(w)}</span>`).join(' ')}`
        : `<span class="muted">Try speaking naturally in your own English!</span>`;

      $('tdMicBtn').disabled = false;
    } catch (err) {
      $('tdHindiText').textContent = 'Tap "Next Sentence" to try again.';
      showToast(err.message);
    } finally {
      isBusy = false;
    }
  }

  async function submitAnswer({ blob = null, text = '' }) {
    if (!currentPrompt || isBusy) return;
    isBusy = true;
    const micBtn = $('tdMicBtn');
    micBtn.disabled = true;
    micBtn.textContent = '⏳ Checking English...';

    try {
      const form = new FormData();
      form.append('hindi', currentPrompt.hindi);
      form.append('hinglish', currentPrompt.hinglish);
      form.append('idealEnglish', currentPrompt.idealEnglish);
      form.append('difficulty', activeDifficulty);
      if (blob) form.append('audio', blob, 'translate.webm');
      if (text) form.append('text', text);

      const res = await api.checkTranslateSentence(form);
      lastResultAudio = res.audioBase64 || null;
      totalDone += 1;

      const prevDiff = activeDifficulty;
      if (res.isCorrect) {
        streak += 1;
        window.celebrateConfetti?.();
      } else {
        streak = 0;
      }
      updateHeaderStats();

      // Notify level-up in Auto mode
      let levelUpMsg = '';
      if (mode === 'auto' && res.isCorrect && resolveNextDifficulty() !== prevDiff) {
        levelUpMsg = `<div class="natural-badge" style="margin-bottom:8px;">🚀 Level Up! Moving to ${resolveNextDifficulty().toUpperCase()} sentences!</div>`;
      }

      const card = $('tdResultCard');
      card.classList.remove('hidden');
      card.innerHTML = `
        ${levelUpMsg}
        <div class="score-row" style="margin-bottom:8px;">
          <span class="${res.isCorrect ? 'natural-badge' : 'score-pill warn'}">
            ${res.isCorrect ? `✅ Great! ${res.score}%` : `💪 Keep Trying • ${res.score}%`}
          </span>
        </div>
        <div style="font-size:13.5px;margin-bottom:8px;">
          <strong>You said:</strong> "${escapeHtml(res.spoken)}"
        </div>
        <div class="corr-row">
          <div>
            <div class="correction-label">Best Natural English</div>
            <strong style="font-size:15px;">${escapeHtml(res.bestEnglish)}</strong>
          </div>
          <button id="tdReplayBestBtn" class="audio-chip">🔊 Listen</button>
        </div>
        ${res.betterAlternative ? `
          <div class="corr-row" style="margin-top:6px;">
            <div>
              <div class="correction-label" style="color:var(--primary);">Native Upgrade</div>
              <div>${escapeHtml(res.betterAlternative)}</div>
            </div>
            <button id="tdReplayAltBtn" class="audio-chip">🔊</button>
          </div>
        ` : ''}
        <div class="hinglish-tip" style="margin-top:8px;">💡 ${escapeHtml(res.hinglishTip || '')}</div>
        <div class="lp-summary-actions" style="margin-top:12px;">
          <button id="tdRetrySameBtn" class="btn-outline">↻ Speak Again</button>
          <button id="tdNextAfterBtn" class="btn-primary">Next Sentence →</button>
        </div>
      `;

      if (lastResultAudio) playLoudBase64Mp3(lastResultAudio, { gainLevel: 1.8 });

      $('tdReplayBestBtn').onclick = () => {
        if (lastResultAudio) playLoudBase64Mp3(lastResultAudio, { gainLevel: 1.8 });
        else speakText(res.bestEnglish, $('tdReplayBestBtn'));
      };
      if ($('tdReplayAltBtn') && res.betterAlternative) {
        $('tdReplayAltBtn').onclick = () => speakText(res.betterAlternative, $('tdReplayAltBtn'));
      }
      $('tdRetrySameBtn').onclick = () => {
        $('tdResultCard').classList.add('hidden');
      };
      $('tdNextAfterBtn').onclick = () => loadNextSentence();

      onProgressUpdated?.();
    } catch (err) {
      showToast(err.message);
    } finally {
      isBusy = false;
      micBtn.disabled = false;
      micBtn.textContent = '🎙️ Tap to Speak English';
    }
  }

  async function toggleMic() {
    if (isBusy) return;
    const btn = $('tdMicBtn');
    if (isRecording && recorder) {
      isRecording = false;
      btn.classList.remove('recording');
      if (recorder.state !== 'inactive') recorder.stop();
      return;
    }
    try {
      stopLoudAudio();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getSupportedMimeType();
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunks = [];
      recorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 450) {
          showToast('Thoda aur clearly boliye! 😊');
          btn.textContent = '🎙️ Tap to Speak English';
          return;
        }
        submitAnswer({ blob });
      };
      recorder.start();
      isRecording = true;
      btn.classList.add('recording');
      btn.textContent = '⏹️ Stop & Check';
    } catch {
      showToast('Mic permission allow karein!');
    }
  }

  function openDrill() {
    switchView('translate-drill');
    if (!currentPrompt) loadNextSentence();
    else updateHeaderStats();
  }

  function bindEvents() {
    if ($('openTranslateDrillBtn')) {
      $('openTranslateDrillBtn').onclick = openDrill;
    }
    $('tdBackBtn').onclick = () => {
      stopLoudAudio();
      switchView('home');
    };
    document.querySelectorAll('#tdLevelSeg .seg').forEach(btn => {
      btn.onclick = () => {
        mode = btn.dataset.tdLevel;
        updateHeaderStats();
        loadNextSentence();
      };
    });
    $('tdShowHintBtn').onclick = () => {
      $('tdHintWords').classList.remove('hidden');
      $('tdShowHintBtn').classList.add('hidden');
    };
    $('tdSkipBtn').onclick = () => loadNextSentence();
    $('tdMicBtn').onclick = toggleMic;
    $('tdTypeForm').onsubmit = e => {
      e.preventDefault();
      const val = $('tdTypeInput').value.trim();
      if (!val) return;
      $('tdTypeInput').value = '';
      submitAnswer({ text: val });
    };
  }

  return {
    bindEvents,
    openDrill
  };
}
