import { api } from './api.js';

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

export function createBeginnerController({ showToast, switchView, onProgressUpdated, onJumpToLessons }) {
  let overview = null;
  let activeAudio = null;
  let activeRecorder = null;
  let activeChunks = [];
  let isRecording = false;

  // Per-activity cursors
  let wbIdx = 0;
  let wbSelected = [];
  let swDay = 1;
  let sfIdx = 0;
  let sfChosenOpt = 0;
  let sylIdx = 0;
  let companionStep = 1;
  let companionHistory = [];

  function playBase64(b64) {
    if (!b64) return;
    try {
      if (activeAudio) activeAudio.pause();
      activeAudio = new Audio(`data:audio/mp3;base64,${b64}`);
      activeAudio.play().catch(() => {});
    } catch {}
  }

  async function playSlowTts(text, speed = 0.7, btnEl = null) {
    const prev = btnEl ? btnEl.textContent : null;
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = '⏳';
    }
    try {
      const { audioBase64 } = await api.beginnerSpeak(text, speed);
      playBase64(audioBase64);
    } catch (err) {
      showToast(err.message);
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = prev;
      }
    }
  }

  async function toggleMic(btnEl, onBlob) {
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
          showToast('Thoda aur clearly boliye! 😊');
          return;
        }
        onBlob(blob);
      };
      activeRecorder.start();
      isRecording = true;
      btnEl.classList.add('recording');
      btnEl.textContent = '⏹️ Stop & Check';
    } catch {
      showToast('Mic permission allow karein browser mein!');
    }
  }

  // ==========================================================================
  // HOME BANNER CARD + ZERO-LEVEL HUB
  // ==========================================================================
  async function loadBeginnerCard() {
    const mount = $('beginnerEntryMount');
    if (!mount) return;
    try {
      overview = await api.getBeginnerOverview();
      mount.innerHTML = `
        <div class="beginner-banner-card" id="openBeginnerHubBtn">
          <div class="beg-top">
            <span class="beg-pill">🌱 ZERO-LEVEL BEGINNER</span>
            <span class="beg-pct">${overview.progressPercent}% Complete</span>
          </div>
          <h3>Start From Zero (Hindi → English)</h3>
          <p>Word blocks, Daily 5 words, easy sentence frames, 0.6x slow pronunciation & Hinglish AI Dost.</p>
          <div class="beg-cta">Open Zero-Level Confidence Hub →</div>
        </div>
      `;
      $('openBeginnerHubBtn').onclick = () => openBeginnerHub();
    } catch (err) {
      console.warn('loadBeginnerCard error:', err);
    }
  }

  async function openBeginnerHub() {
    try {
      overview = await api.getBeginnerOverview();
    } catch {}
    switchView('beginner-hub');
    renderHubMenu();
  }

  function renderHubMenu() {
    if (!overview) return;
    const c = overview.counts;
    $('begHubProgressFill').style.width = `${overview.progressPercent}%`;
    $('begHubPctLabel').textContent = `${overview.progressPercent}% Completed`;

    $('begStageBody').innerHTML = `
      <div class="beg-activity-grid">
        <button class="beg-act-card" data-act="word_blocks">
          <span class="beg-act-ico">🧩</span>
          <div class="beg-act-info">
            <strong>1. Word-Block Sentence Builder</strong>
            <small>Hindi prompt → Tap English tiles → Speak aloud</small>
            <span class="beg-count">${c.word_blocks.done}/${c.word_blocks.total} done</span>
          </div>
          <span class="les-arrow">Start →</span>
        </button>

        <button class="beg-act-card" data-act="survival_words">
          <span class="beg-act-ico">⭐</span>
          <div class="beg-act-info">
            <strong>2. Daily 5 Survival Words</strong>
            <small>Everyday words + slow audio + repeat check</small>
            <span class="beg-count">${c.survival_words.done}/${c.survival_words.total} done</span>
          </div>
          <span class="les-arrow">Start →</span>
        </button>

        <button class="beg-act-card" data-act="sentence_frames">
          <span class="beg-act-ico">🧱</span>
          <div class="beg-act-info">
            <strong>3. One Frame, Many Sentences</strong>
            <small>"I want to ___", "I need ___", "Can I have ___?"</small>
            <span class="beg-count">${c.sentence_frames.done}/${c.sentence_frames.total} done</span>
          </div>
          <span class="les-arrow">Start →</span>
        </button>

        <button class="beg-act-card" data-act="syllables">
          <span class="beg-act-ico">🐢</span>
          <div class="beg-act-info">
            <strong>4. Syllable Breakdown (0.6x Slow)</strong>
            <small>Break tough words into parts & speak gently</small>
            <span class="beg-count">${c.syllables.done}/${c.syllables.total} done</span>
          </div>
          <span class="les-arrow">Start →</span>
        </button>

        <button class="beg-act-card highlight" data-act="ai_companion">
          <span class="beg-act-ico">🤝</span>
          <div class="beg-act-info">
            <strong>5. Hinglish AI Companion ("Dost")</strong>
            <small>Zero-pressure Hinglish guide • 1 tiny phrase at a time</small>
            <span class="beg-count">${Math.min(5, c.ai_companion.done)}/5 milestones</span>
          </div>
          <span class="les-arrow">Talk →</span>
        </button>
      </div>

      <div class="panel" style="text-align:center;margin-top:6px;">
        <p class="muted" style="margin-bottom:10px;">Comfortable ho gaye? Seedha 4-Stage Structured Lessons mein aage badho!</p>
        <button id="begAdvanceLessonsBtn" class="btn-outline full-w">📚 Go to Structured Practice Lessons →</button>
      </div>
    `;

    $('begSubTitle').textContent = '5 Zero-Pressure Confidence Activities';
    $('begHubBodyBack')?.classList.add('hidden');

    $('begStageBody').querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = () => {
        const act = btn.dataset.act;
        if (act === 'word_blocks') renderWordBlockActivity();
        else if (act === 'survival_words') renderSurvivalWordsActivity();
        else if (act === 'sentence_frames') renderSentenceFramesActivity();
        else if (act === 'syllables') renderSyllablesActivity();
        else if (act === 'ai_companion') renderAiCompanionActivity();
      };
    });

    $('begAdvanceLessonsBtn').onclick = () => {
      switchView('home');
      onJumpToLessons?.();
    };
  }

  // ==========================================================================
  // ACTIVITY 1: WORD-BLOCK SENTENCE BUILDER + SPEAK
  // ==========================================================================
  function renderWordBlockActivity() {
    const items = overview.wordBlocks || [];
    const item = items[wbIdx] || items[0];
    wbSelected = [];
    $('begSubTitle').textContent = `🧩 Word-Block Builder (${wbIdx + 1}/${items.length})`;

    const body = $('begStageBody');
    body.innerHTML = `
      <div class="panel" style="text-align:center;">
        <span class="beg-pill">HINDI PROMPT</span>
        <h3 style="margin:10px 0 4px;font-size:18px;">"${escapeHtml(item.native_prompt)}"</h3>
        <p class="muted">Neeche English words par sahi order mein tap karo:</p>

        <div id="wbAnswerSlot" class="wb-slot">Tap words below...</div>
        <div id="wbTilesPool" class="wb-tiles-pool"></div>

        <div style="display:flex;gap:8px;justify-content:center;margin-top:12px;">
          <button id="wbClearBtn" class="btn-outline">↻ Clear</button>
          <button id="wbCheckOrderBtn" class="btn-primary">Check Sentence ✓</button>
        </div>
      </div>

      <div id="wbSpeakStep" class="panel hidden" style="text-align:center;">
        <div class="natural-badge" style="margin:0 auto 8px;">✅ Sahi Sentence Ban Gaya!</div>
        <h3 style="color:var(--primary);margin-bottom:6px;">"${escapeHtml(item.target_sentence)}"</h3>
        <p class="hinglish-tip" style="margin-bottom:12px;">💡 ${escapeHtml(item.encouragement)}</p>
        <div class="repeat-actions">
          <button id="wbHearSlowBtn" class="btn-outline">🐢 Slow Audio</button>
          <button id="wbSpeakMicBtn" class="btn-primary">🎙️ Speak It Aloud</button>
        </div>
        <div id="wbVoiceFb" style="margin-top:10px;"></div>
      </div>

      <div class="lp-nav-row" style="justify-content:space-between;">
        <button id="wbBackHubBtn" class="btn-outline">← All Activities</button>
        <button id="wbNextBtn" class="btn-outline">${wbIdx + 1 < items.length ? 'Next Sentence →' : 'Finish ✓'}</button>
      </div>
    `;

    const pool = $('wbTilesPool');
    const slot = $('wbAnswerSlot');

    const renderTiles = () => {
      slot.textContent = wbSelected.length ? wbSelected.map(x => x.word).join(' ') : 'Tap words below...';
      pool.innerHTML = '';
      item.jumbled_tiles.forEach((word, idx) => {
        const used = wbSelected.some(s => s.idx === idx);
        const chip = document.createElement('button');
        chip.className = `wb-tile ${used ? 'used' : ''}`;
        chip.textContent = word;
        chip.disabled = used;
        chip.onclick = () => {
          wbSelected.push({ idx, word });
          renderTiles();
        };
        pool.appendChild(chip);
      });
    };
    renderTiles();

    $('wbClearBtn').onclick = () => {
      wbSelected = [];
      renderTiles();
    };

    $('wbCheckOrderBtn').onclick = () => {
      const built = wbSelected.map(x => x.word).join(' ').trim();
      if (built.toLowerCase() === item.target_sentence.toLowerCase()) {
        $('wbSpeakStep').classList.remove('hidden');
        playSlowTts(item.target_sentence, 0.75);
        api.recordBeginnerProgress('word_blocks', item.id, 90).catch(() => {});
      } else {
        showToast('Thoda sa order change karo — dobara try karo! 😊');
      }
    };

    $('wbHearSlowBtn').onclick = () => playSlowTts(item.target_sentence, 0.7, $('wbHearSlowBtn'));
    $('wbSpeakMicBtn').onclick = () => {
      toggleMic($('wbSpeakMicBtn'), async blob => {
        const btn = $('wbSpeakMicBtn');
        btn.disabled = true;
        btn.textContent = '⏳ Checking...';
        try {
          const form = new FormData();
          form.append('audio', blob, 'wb.webm');
          form.append('targetText', item.target_sentence);
          form.append('activityType', 'word_blocks');
          form.append('itemId', item.id);
          const res = await api.beginnerCheckSpeech(form);
          $('wbVoiceFb').innerHTML = `<div class="hinglish-tip">🌟 <strong>You said:</strong> "${escapeHtml(res.spoken)}"<br/>${escapeHtml(res.feedbackHinglish)}</div>`;
          onProgressUpdated?.();
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
          btn.textContent = '🎙️ Try Again';
        }
      });
    };

    $('wbBackHubBtn').onclick = () => openBeginnerHub();
    $('wbNextBtn').onclick = () => {
      if (wbIdx + 1 < items.length) {
        wbIdx += 1;
        renderWordBlockActivity();
      } else {
        wbIdx = 0;
        openBeginnerHub();
      }
    };
  }

  // ==========================================================================
  // ACTIVITY 2: DAILY 5 SURVIVAL WORDS
  // ==========================================================================
  function renderSurvivalWordsActivity() {
    const words = (overview.survivalWords || []).filter(w => w.day_number === swDay);
    $('begSubTitle').textContent = `⭐ Daily 5 Survival Words (Day ${swDay})`;

    const body = $('begStageBody');
    body.innerHTML = `
      <div class="seg-control full-seg" style="margin-bottom:4px;">
        <button id="swDay1Btn" class="seg ${swDay === 1 ? 'active' : ''}">Day 1 (5 Words)</button>
        <button id="swDay2Btn" class="seg ${swDay === 2 ? 'active' : ''}">Day 2 (5 Words)</button>
      </div>
      <div class="stack-list">
        ${words
          .map(
            w => `
          <div class="panel sw-card">
            <div class="phrase-top">
              <div>
                <strong style="font-size:17px;color:var(--primary);">${escapeHtml(w.word)}</strong>
                <span class="muted"> (${escapeHtml(w.phonetic_hint)})</span>
              </div>
              <button class="audio-chip" data-sw-slow="${escapeHtml(w.word)}">🐢 Slow</button>
            </div>
            <div style="font-size:13.5px;margin:4px 0;">🇮🇳 <strong>Meaning:</strong> ${escapeHtml(w.native_meaning)}</div>
            <div class="corr-row" style="margin:6px 0;">
              <div>
                <div class="correction-label">2–3 Word Phrase</div>
                <strong>"${escapeHtml(w.example_phrase)}"</strong>
                <div class="muted">${escapeHtml(w.example_meaning)}</div>
              </div>
              <button class="audio-chip" data-sw-slow="${escapeHtml(w.example_phrase)}">🔊</button>
            </div>
            <button class="btn-primary full-w" data-sw-rec="${w.id}" data-sw-target="${escapeHtml(w.example_phrase)}">🎙️ Repeat "${escapeHtml(w.example_phrase)}"</button>
            <div id="swFb-${w.id}" style="margin-top:6px;"></div>
          </div>
        `
          )
          .join('')}
      </div>
      <button id="swBackHubBtn" class="btn-outline full-w" style="margin-top:8px;">← Back to Beginner Hub</button>
    `;

    $('swDay1Btn').onclick = () => { swDay = 1; renderSurvivalWordsActivity(); };
    $('swDay2Btn').onclick = () => { swDay = 2; renderSurvivalWordsActivity(); };
    $('swBackHubBtn').onclick = () => openBeginnerHub();

    body.querySelectorAll('[data-sw-slow]').forEach(btn => {
      btn.onclick = () => playSlowTts(btn.dataset.swSlow, 0.7, btn);
    });

    body.querySelectorAll('[data-sw-rec]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.swRec;
        const target = btn.dataset.swTarget;
        toggleMic(btn, async blob => {
          btn.disabled = true;
          btn.textContent = '⏳ Checking...';
          try {
            const form = new FormData();
            form.append('audio', blob, 'sw.webm');
            form.append('targetText', target);
            form.append('activityType', 'survival_words');
            form.append('itemId', id);
            const res = await api.beginnerCheckSpeech(form);
            $(`swFb-${id}`).innerHTML = `<div class="hinglish-tip">✅ "${escapeHtml(res.spoken)}" — ${escapeHtml(res.feedbackHinglish)}</div>`;
            onProgressUpdated?.();
          } catch (err) {
            showToast(err.message);
          } finally {
            btn.disabled = false;
            btn.textContent = `🎙️ Repeat Again`;
          }
        });
      };
    });
  }

  // ==========================================================================
  // ACTIVITY 3: SENTENCE PATTERN TEMPLATES ("ONE FRAME, MANY SENTENCES")
  // ==========================================================================
  function renderSentenceFramesActivity() {
    const frames = overview.sentenceFrames || [];
    const frame = frames[sfIdx] || frames[0];
    if (sfChosenOpt >= frame.options.length) sfChosenOpt = 0;
    const opt = frame.options[sfChosenOpt];
    const fullSentence = `${frame.frame_prefix} ${opt.text}${frame.frame_suffix}`;

    $('begSubTitle').textContent = `🧱 Sentence Frame (${sfIdx + 1}/${frames.length})`;
    const body = $('begStageBody');
    body.innerHTML = `
      <div class="panel" style="text-align:center;">
        <span class="beg-pill">ONE FRAME, MANY SENTENCES</span>
        <p class="muted" style="margin:8px 0;">${escapeHtml(frame.native_hint)}</p>
        <div class="sf-preview">
          <span class="sf-fixed">${escapeHtml(frame.frame_prefix)}</span>
          <span class="sf-blank">${escapeHtml(opt.text)}</span>
          <span class="sf-fixed">${escapeHtml(frame.frame_suffix)}</span>
        </div>
        <div class="muted" style="margin-bottom:12px;">(${escapeHtml(opt.meaning)})</div>

        <div class="wb-tiles-pool" id="sfOptionsPool">
          ${frame.options
            .map(
              (o, i) => `
            <button class="wb-tile ${i === sfChosenOpt ? 'active-chip' : ''}" data-sf-opt="${i}">
              ${escapeHtml(o.text)}
            </button>
          `
            )
            .join('')}
        </div>

        <div class="repeat-actions" style="margin-top:14px;">
          <button id="sfHearBtn" class="btn-outline">🐢 Slow Audio</button>
          <button id="sfMicBtn" class="btn-primary">🎙️ Speak This Sentence</button>
        </div>
        <div id="sfVoiceFb" style="margin-top:10px;"></div>
      </div>

      <div class="lp-nav-row" style="justify-content:space-between;">
        <button id="sfBackBtn" class="btn-outline">← All Activities</button>
        <button id="sfNextBtn" class="btn-outline">${sfIdx + 1 < frames.length ? 'Next Frame →' : 'Done ✓'}</button>
      </div>
    `;

    body.querySelectorAll('[data-sf-opt]').forEach(btn => {
      btn.onclick = () => {
        sfChosenOpt = Number(btn.dataset.sfOpt);
        renderSentenceFramesActivity();
      };
    });

    $('sfHearBtn').onclick = () => playSlowTts(fullSentence, 0.72, $('sfHearBtn'));
    $('sfMicBtn').onclick = () => {
      toggleMic($('sfMicBtn'), async blob => {
        const btn = $('sfMicBtn');
        btn.disabled = true;
        btn.textContent = '⏳ Checking...';
        try {
          const form = new FormData();
          form.append('audio', blob, 'sf.webm');
          form.append('targetText', fullSentence);
          form.append('activityType', 'sentence_frames');
          form.append('itemId', frame.id);
          const res = await api.beginnerCheckSpeech(form);
          $('sfVoiceFb').innerHTML = `<div class="hinglish-tip">🌟 "${escapeHtml(res.spoken)}" — ${escapeHtml(res.feedbackHinglish)}</div>`;
          onProgressUpdated?.();
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
          btn.textContent = '🎙️ Speak Another Variation';
        }
      });
    };

    $('sfBackBtn').onclick = () => openBeginnerHub();
    $('sfNextBtn').onclick = () => {
      sfChosenOpt = 0;
      if (sfIdx + 1 < frames.length) {
        sfIdx += 1;
        renderSentenceFramesActivity();
      } else {
        sfIdx = 0;
        openBeginnerHub();
      }
    };
  }

  // ==========================================================================
  // ACTIVITY 4: SYLLABLE BREAKDOWN & 0.6x SLOW PRONUNCIATION
  // ==========================================================================
  function renderSyllablesActivity() {
    const items = overview.syllables || [];
    const item = items[sylIdx] || items[0];
    $('begSubTitle').textContent = `🐢 Syllable Breakdown (${sylIdx + 1}/${items.length})`;

    const body = $('begStageBody');
    body.innerHTML = `
      <div class="panel" style="text-align:center;">
        <span class="beg-pill">SLOW 0.6x PRONUNCIATION</span>
        <h2 style="font-size:26px;margin:10px 0 4px;">${escapeHtml(item.word)}</h2>
        <p class="muted" style="margin-bottom:12px;">🇮🇳 ${escapeHtml(item.native_meaning)}</p>

        <div class="syl-row">
          ${item.syllables
            .map(part => {
              const isStressed = part === part.toUpperCase();
              return `<span class="syl-pill ${isStressed ? 'stressed' : ''}">${escapeHtml(part)}</span>`;
            })
            .join('<span class="syl-dot">•</span>')}
        </div>

        <div class="hinglish-tip" style="margin:12px 0;">💡 ${escapeHtml(item.pronunciation_tip)}</div>

        <div class="repeat-actions">
          <button id="sylSlowBtn" class="btn-outline">🐢 Very Slow (0.6x)</button>
          <button id="sylNormBtn" class="btn-outline">🔊 Normal (1.0x)</button>
        </div>
        <button id="sylMicBtn" class="btn-primary full-w" style="margin-top:10px;">🎙️ Repeat "${escapeHtml(item.word)}"</button>
        <div id="sylVoiceFb" style="margin-top:10px;"></div>
      </div>

      <div class="lp-nav-row" style="justify-content:space-between;">
        <button id="sylBackBtn" class="btn-outline">← All Activities</button>
        <button id="sylNextBtn" class="btn-outline">${sylIdx + 1 < items.length ? 'Next Word →' : 'Done ✓'}</button>
      </div>
    `;

    $('sylSlowBtn').onclick = () => playSlowTts(item.word, 0.6, $('sylSlowBtn'));
    $('sylNormBtn').onclick = () => playSlowTts(item.word, 1.0, $('sylNormBtn'));
    $('sylMicBtn').onclick = () => {
      toggleMic($('sylMicBtn'), async blob => {
        const btn = $('sylMicBtn');
        btn.disabled = true;
        btn.textContent = '⏳ Listening...';
        try {
          const form = new FormData();
          form.append('audio', blob, 'syl.webm');
          form.append('targetText', item.word);
          form.append('activityType', 'syllables');
          form.append('itemId', item.id);
          const res = await api.beginnerCheckSpeech(form);
          $('sylVoiceFb').innerHTML = `<div class="hinglish-tip">🌟 "${escapeHtml(res.spoken)}" — ${escapeHtml(res.feedbackHinglish)}</div>`;
          onProgressUpdated?.();
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
          btn.textContent = '🎙️ Try Again';
        }
      });
    };

    $('sylBackBtn').onclick = () => openBeginnerHub();
    $('sylNextBtn').onclick = () => {
      if (sylIdx + 1 < items.length) {
        sylIdx += 1;
        renderSyllablesActivity();
      } else {
        sylIdx = 0;
        openBeginnerHub();
      }
    };
  }

  // ==========================================================================
  // ACTIVITY 5: NATIVE-LANGUAGE (HINDI/HINGLISH) GUIDED AI COMPANION
  // ==========================================================================
  async function renderAiCompanionActivity() {
    companionStep = 1;
    companionHistory = [];
    $('begSubTitle').textContent = '🤝 Hinglish AI Companion ("Dost")';

    const body = $('begStageBody');
    body.innerHTML = `
      <div id="compFeed" class="lp-conv-feed"></div>
      <div class="panel" style="margin-top:8px;">
        <div class="repeat-actions">
          <button id="compMicBtn" class="btn-primary">🎙️ Tap & Speak Phrase</button>
          <button id="compBackBtn" class="btn-outline">← Hub</button>
        </div>
      </div>
    `;

    const feed = $('compFeed');
    const appendCompanionCard = data => {
      if (data.milestonePraise) {
        const m = document.createElement('div');
        m.className = 'natural-badge';
        m.style.margin = '4px auto';
        m.textContent = `🎉 ${data.milestonePraise}`;
        feed.appendChild(m);
      }

      const card = document.createElement('div');
      card.className = 'panel';
      card.innerHTML = `
        <div style="font-size:13.5px;margin-bottom:8px;">🤝 ${escapeHtml(data.hinglishGuide)}</div>
        <div class="corr-row">
          <div>
            <div class="correction-label">Speak This Short English Phrase</div>
            <strong style="font-size:16px;color:var(--primary);">"${escapeHtml(data.targetEnglishPhrase)}"</strong>
            <div class="muted">${escapeHtml(data.phraseMeaning || '')}</div>
          </div>
          <button class="audio-chip" data-comp-slow>🐢 0.7x</button>
        </div>
      `;
      card.querySelector('[data-comp-slow]').onclick = e => {
        if (data.audioBase64) playBase64(data.audioBase64);
        else playSlowTts(data.targetEnglishPhrase, 0.7, e.target);
      };
      feed.appendChild(card);
      feed.scrollTop = feed.scrollHeight;
      playBase64(data.audioBase64);
    };

    const sendCompanionTurn = async (blob = null, text = '') => {
      const btn = $('compMicBtn');
      btn.disabled = true;
      btn.textContent = '⏳ Dost is thinking...';
      try {
        const form = new FormData();
        form.append('confidenceStep', String(companionStep));
        form.append('history', JSON.stringify(companionHistory));
        if (blob) form.append('audio', blob, 'comp.webm');
        if (text) form.append('text', text);

        const res = await api.beginnerCompanionTurn(form);
        if (res.spoken) {
          const u = document.createElement('div');
          u.className = 'bubble user';
          u.textContent = res.spoken;
          feed.appendChild(u);
          companionHistory.push({ role: 'user', content: res.spoken });
        }
        companionHistory.push({ role: 'assistant', content: `${res.hinglishGuide} Say: ${res.targetEnglishPhrase}` });
        companionStep = res.nextConfidenceStep || companionStep + 1;
        appendCompanionCard(res);
        onProgressUpdated?.();
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = '🎙️ Tap & Speak Phrase';
      }
    };

    $('compMicBtn').onclick = () => toggleMic($('compMicBtn'), blob => sendCompanionTurn(blob, ''));
    $('compBackBtn').onclick = () => openBeginnerHub();

    // Auto-start first friendly Hinglish greeting
    await sendCompanionTurn(null, 'Namaste, start my first easy phrase');
  }

  function bindEvents() {
    $('begHubBackBtn').onclick = () => {
      if (activeAudio) activeAudio.pause();
      switchView('home');
      loadBeginnerCard();
    };
  }

  return {
    bindEvents,
    loadBeginnerCard,
    openBeginnerHub
  };
}
