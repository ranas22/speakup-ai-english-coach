import { api, getAuthToken, setAuthToken } from './api.js';
import { playLoudBase64Mp3 } from './loudAudio.js';
import {
  initFirebasePhoneAuth,
  isFirebasePhoneReady,
  sendFirebaseSmsOtp,
  confirmFirebaseSmsOtp,
  signInWithGoogleFirebase,
  checkGoogleRedirectResult
} from './firebaseAuth.js';
import { VoiceAudioEngine } from './audioEngine.js';
import { createNotificationsController } from './notificationsUI.js';
import { createChatController } from './chatUI.js';
import { createLessonsController } from './lessonsUI.js';
import { createTranslateDrillController } from './translateDrillUI.js';
import { createDotnetInterviewController } from './dotnetInterviewUI.js';

const $ = id => document.getElementById(id);

const state = {
  user: null,
  hasServerKey: false,
  accent: 'US',
  voiceId: 'nova',
  speed: 1.0,
  level: 'beginner',
  dailyGoalMinutes: 15,

  // OTP state
  pendingCountryCode: '+91',
  pendingMobile: '',
  resendTimerId: null,

  // Active AI Call state
  activeSessionId: null,
  activeMode: null,
  activeScenario: null,
  lastCoachText: '',
  currentHints: [],
  targetSentence: null,
  callStartedAt: 0,
  callTimerId: null
};

let audioEngine = null;
let notifController = null;
let chatController = null;
let lessonsController = null;
let translateDrillController = null;
let dotnetInterviewController = null;
let deferredInstallPrompt = null;

// Register Service Worker & handle 1-tap PWA Install Prompt
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  document.getElementById('installPwaBtn')?.classList.remove('hidden');
  document.getElementById('installPwaAuthBtn')?.classList.remove('hidden');
});
async function triggerPwaInstall() {
  if (!deferredInstallPrompt) {
    showToast('Open browser menu (⋮) and tap "Add to Home Screen" / "Install App".', 4000);
    return;
  }
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  if (choice.outcome === 'accepted') {
    showToast('Installing SpeakUp AI app... 🎉');
    document.getElementById('installPwaBtn')?.classList.add('hidden');
    document.getElementById('installPwaAuthBtn')?.classList.add('hidden');
  }
  deferredInstallPrompt = null;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, ms = 3200) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), ms);
}

function hapticTap(ms = 10) {
  try {
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch {}
}

window.celebrateConfetti = function celebrateConfetti() {
  hapticTap(25);
  const colors = ['#4f46e5', '#7c3aed', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];
  for (let i = 0; i < 36; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.35}s`;
    piece.style.animationDuration = `${1.4 + Math.random() * 0.8}s`;
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 2400);
  }
};

function initTheme() {
  if (/SpeakUpAINative/i.test(navigator.userAgent)) {
    document.body.classList.add('native-android');
  }
  const saved = localStorage.getItem('speakup_theme_v2');
  const isDark = saved === 'dark';
  document.body.classList.toggle('dark-theme', isDark);
  const btn = $('themeToggleBtn');
  if (btn) btn.textContent = isDark ? '☀️' : '🌙';
}

function toggleTheme() {
  hapticTap(12);
  const isDark = !document.body.classList.contains('dark-theme');
  document.body.classList.toggle('dark-theme', isDark);
  localStorage.setItem('speakup_theme_v2', isDark ? 'dark' : 'light');
  const btn = $('themeToggleBtn');
  if (btn) btn.textContent = isDark ? '☀️' : '🌙';
}

let currentViewName = 'home';
let lastHomeBackPress = 0;

function switchView(viewName, { fromPopState = false } = {}) {
  hapticTap(8);
  if (!fromPopState && viewName !== currentViewName) {
    try {
      history.pushState({ view: viewName }, '', window.location.pathname);
    } catch {}
  }
  currentViewName = viewName;

  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  $(`view-${viewName}`).classList.add('active');

  const isFullscreen = viewName === 'call' || viewName === 'chat-thread' || viewName === 'lesson-player' || viewName === 'lessons-hub' || viewName === 'translate-drill' || viewName === 'dotnet-interview';
  $('bottomNav').classList.toggle('hidden', isFullscreen);
  document.querySelector('.topbar').classList.toggle('hidden', isFullscreen);

  if (!isFullscreen) {
    document.querySelectorAll('.bnav-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.view === viewName);
    });
  }

  if (viewName === 'chat') chatController.loadRecentChats();
  if (viewName === 'notifications') notifController.loadNotificationScreen();
  if (viewName === 'progress') loadDashboard();
}

function initHardwareBackHandler() {
  try {
    history.replaceState({ view: 'home' }, '', window.location.pathname);
    history.pushState({ view: 'home', guard: true }, '', window.location.pathname);
  } catch {}

  window.addEventListener('popstate', () => {
    // 1. Close any open modal first
    const openModals = ['lightboxModal', 'msgActionModal', 'photoSendModal', 'reportModal', 'microModal', 'settingsModal'];
    for (const id of openModals) {
      const el = $(id);
      if (el && !el.classList.contains('hidden')) {
        el.classList.add('hidden');
        try { history.pushState({ view: currentViewName }, '', window.location.pathname); } catch {}
        return;
      }
    }

    // 2. Navigate cleanly up the screen hierarchy
    if (currentViewName === 'chat-thread') {
      switchView('chat', { fromPopState: true });
      try { history.pushState({ view: 'chat' }, '', window.location.pathname); } catch {}
      return;
    }
    if (currentViewName === 'lesson-player') {
      lessonsController.openLessonsHub();
      return;
    }
    if (currentViewName === 'call') {
      endCallAndShowReport();
      return;
    }
    if (currentViewName !== 'home') {
      switchView('home', { fromPopState: true });
      try { history.pushState({ view: 'home', guard: true }, '', window.location.pathname); } catch {}
      return;
    }

    // 3. On Home: require double-back within 2s to exit (native Android UX!)
    const now = Date.now();
    if (now - lastHomeBackPress < 2000) {
      return; // allow exit
    }
    lastHomeBackPress = now;
    showToast('Press Back again to exit SpeakUp AI', 1900);
    try { history.pushState({ view: 'home', guard: true }, '', window.location.pathname); } catch {}
  });
}

function checkApiKeyBanner() {}

const SAVED_LOGIN_KEY = 'speakup_saved_login_v2';

function getSavedLogin() {
  try {
    return JSON.parse(localStorage.getItem(SAVED_LOGIN_KEY) || 'null');
  } catch {
    return null;
  }
}

function saveLoginCreds(partial) {
  const prev = getSavedLogin() || {};
  localStorage.setItem(SAVED_LOGIN_KEY, JSON.stringify({ ...prev, ...partial }));
}

function clearSavedLogin() {
  localStorage.removeItem(SAVED_LOGIN_KEY);
}

async function speakText(text, btnEl = null) {
  if (!text) return;
  const prev = btnEl ? btnEl.textContent : null;
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳';
  }
  try {
    const { audioBase64 } = await api.tts({ text, accent: state.accent, voiceId: state.voiceId, speed: state.speed });
    if (audioEngine) audioEngine.playAiAudio(audioBase64);
    else if (audioBase64) playLoudBase64Mp3(audioBase64, { gainLevel: 1.8 });
  } catch (err) {
    showToast(err.message);
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = prev;
    }
  }
}

// ============================================================================
// 1. MOBILE NUMBER + OTP AUTHENTICATION FLOW
// ============================================================================
function startResendCooldown(seconds) {
  clearInterval(state.resendTimerId);
  let left = seconds;
  $('resendOtpBtn').classList.add('hidden');
  $('resendCountdown').classList.remove('hidden');
  $('resendCountdown').textContent = `Resend available in ${left}s`;

  state.resendTimerId = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      clearInterval(state.resendTimerId);
      $('resendCountdown').classList.add('hidden');
      $('resendOtpBtn').classList.remove('hidden');
    } else {
      $('resendCountdown').textContent = `Resend available in ${left}s`;
    }
  }, 1000);
}

let pendingGisCredential = '';

function initGoogleIdentityServices(googleClientId) {
  if (!googleClientId) return;
  const container = $('gisButtonContainer');
  if (!container) return;

  // Inside Native Android WebView, Google OAuth is blocked by Google — show mobile fallback button directly
  if (/SpeakUpAINative/i.test(navigator.userAgent)) {
    $('requestOtpBtn')?.classList.remove('hidden');
    container.innerHTML = '';
    return;
  }

  let attempts = 0;
  const tryInit = () => {
    attempts += 1;
    if (window.google && window.google.accounts && window.google.accounts.id) {
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        ux_mode: 'popup',
        callback: async response => {
          const cred = response?.credential;
          if (!cred) {
            showToast('Google verification failed. Please try again.');
            return;
          }
          const cc = $('countryCodeSelect').value;
          const mobile = $('mobileInput').value.replace(/\D/g, '');
          if (mobile.length < 7) {
            pendingGisCredential = cred;
            $('completeGisLoginBtn')?.classList.remove('hidden');
            showToast('✓ Google verified! Ab upar apna Mobile Number enter karke "Complete Login" dabayein!', 5000);
            $('mobileInput')?.focus();
            return;
          }
          await completeGoogleLoginWithToken({ googleCredential: cred, countryCode: cc, mobileNumber: mobile });
        }
      });
      container.innerHTML = '';
      window.google.accounts.id.renderButton(container, {
        type: 'standard',
        theme: document.body.classList.contains('dark-theme') ? 'filled_black' : 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'pill',
        width: 300
      });
    } else if (attempts < 25) {
      setTimeout(tryInit, 200);
    } else {
      $('googleSignInBtn')?.classList.remove('hidden');
    }
  };
  tryInit();
}

async function completeGoogleLoginWithToken({ googleCredential = '', idToken = '', countryCode = null, mobileNumber = null }) {
  let cc = countryCode;
  let mob = mobileNumber;
  if (!mob) {
    try {
      const pending = JSON.parse(sessionStorage.getItem('speakup_pending_google_phone') || 'null');
      if (pending) {
        cc = pending.countryCode || '+91';
        mob = pending.mobileNumber || '';
      }
    } catch {}
  }
  sessionStorage.removeItem('speakup_pending_google_phone');

  if (!mob || String(mob).replace(/\D/g, '').length < 7) {
    showToast('Pehle apna Mobile Number enter karein, phir Google se verify karein!');
    return;
  }

  try {
    const res = await api.googleLogin({
      googleCredential,
      idToken,
      countryCode: cc || '+91',
      mobileNumber: mob
    });
    pendingGisCredential = '';
    $('completeGisLoginBtn')?.classList.add('hidden');
    setAuthToken(res.token);
    state.user = res.user;
    state.level = res.user.english_level || 'beginner';
    state.accent = res.user.preferred_accent || 'US';
    state.speed = Number(res.user.speaking_speed) || 1.0;
    state.dailyGoalMinutes = res.user.daily_goal_minutes || 15;
    saveLoginCreds({
      countryCode: cc || '+91',
      mobileNumber: mob,
      name: res.user.name,
      bio: res.user.bio,
      english_level: res.user.english_level
    });

    if (res.isNewUser) {
      $('authGate').classList.remove('hidden');
      $('otpStepPhone').classList.add('hidden');
      $('otpStepProfile').classList.remove('hidden');
      const pill = document.querySelector('#otpStepProfile .verified-pill');
      if (pill) pill.textContent = '✓ Mobile + Google Verified';
      $('setupNameInput').value = res.user.name || '';
      $('setupNameInput').focus();
    } else {
      await unlockAuthenticatedApp();
    }
  } catch (err) {
    showToast(err?.message || 'Google verification failed. Please try again.');
  }
}

async function handleGoogleSignIn() {
  const cc = $('countryCodeSelect').value;
  const mobile = $('mobileInput').value.replace(/\D/g, '');
  if (mobile.length < 7) {
    showToast('Pehle apna valid Mobile Number enter karein!');
    $('mobileInput')?.focus();
    return;
  }

  const btn = $('googleSignInBtn');
  if (!btn) return;
  const origHtml = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = 'Verifying with Google...';
  try {
    sessionStorage.setItem('speakup_pending_google_phone', JSON.stringify({ countryCode: cc, mobileNumber: mobile }));
    const idToken = await signInWithGoogleFirebase();
    if (!idToken) return;
    await completeGoogleLoginWithToken({ idToken, countryCode: cc, mobileNumber: mobile });
  } catch (err) {
    const msg = String(err?.code || err?.message || '');
    if (msg.includes('popup-closed-by-user')) {
      showToast('Google verification cancelled.');
    } else if (msg.includes('disallowed_useragent') || /SpeakUpAINative/i.test(navigator.userAgent)) {
      $('requestOtpBtn')?.classList.remove('hidden');
      showToast('Android WebView mein Google popup block hota hai — neeche "Continue with Mobile" button use karein!', 5000);
    } else {
      showToast(err?.message || 'Google verification failed. Please try again.');
    }
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHtml;
  }
}

async function handleRequestOtp() {
  const cc = $('countryCodeSelect').value;
  const mobile = $('mobileInput').value.replace(/\D/g, '');
  if (mobile.length < 7) {
    showToast('Please enter a valid mobile number.');
    return;
  }

  const btn = $('requestOtpBtn');
  btn.disabled = true;
  btn.textContent = 'Logging in...';
  try {
    const res = await api.directLogin({ countryCode: cc, mobileNumber: mobile });
    setAuthToken(res.token);
    state.user = res.user;
    saveLoginCreds({
      countryCode: cc,
      mobileNumber: mobile,
      name: res.user?.name,
      bio: res.user?.bio,
      english_level: res.user?.english_level
    });

    if (res.isNewUser) {
      $('otpStepPhone').classList.add('hidden');
      $('otpStepProfile').classList.remove('hidden');
      $('setupNameInput').value = '';
      $('setupNameInput').focus();
    } else {
      await unlockAuthenticatedApp();
    }
  } catch (err) {
    showToast(err.message, 4000);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Continue →';
  }
}

async function handleVerifyOtp() {
  const otp = $('otpCodeInput').value.replace(/\D/g, '');
  if (otp.length !== 6) {
    showToast('Enter the 6-digit SMS OTP.');
    return;
  }

  const btn = $('verifyOtpBtn');
  btn.disabled = true;
  btn.textContent = 'Verifying...';
  try {
    let res;
    if (isFirebasePhoneReady()) {
      const idToken = await confirmFirebaseSmsOtp(otp);
      res = await api.verifyFirebaseToken(idToken);
    } else {
      res = await api.verifyOtp({
        countryCode: state.pendingCountryCode,
        mobileNumber: state.pendingMobile,
        otp
      });
    }

    setAuthToken(res.token);
    state.user = res.user;
    clearInterval(state.resendTimerId);

    if (res.isNewUser) {
      $('otpStepVerify').classList.add('hidden');
      $('otpStepProfile').classList.remove('hidden');
      $('setupNameInput').value = '';
      $('setupNameInput').focus();
    } else {
      await unlockAuthenticatedApp();
    }
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Verify & Unlock App';
  }
}

async function handleFinishProfileSetup() {
  const name = $('setupNameInput').value.trim();
  const level = $('setupLevelSelect').value;
  const bio = $('setupBioInput').value.trim();

  if (name.length < 2) {
    showToast('Please enter your display name.');
    return;
  }
  try {
    const res = await api.updateAuthProfile({ name, english_level: level, bio });
    state.user = res.user;
    saveLoginCreds({ name, english_level: level, bio });
    await unlockAuthenticatedApp();
  } catch (err) {
    showToast(err.message);
  }
}

async function unlockAuthenticatedApp() {
  $('authGate').classList.add('hidden');
  $('appShell').classList.remove('hidden');
  renderProfileCard();
  checkApiKeyBanner();
  chatController.connectSocket();
  await loadDashboard();
  await lessonsController.loadModulesList();
  await chatController.loadRecentChats();
  await notifController.autoSyncPushIfGranted();
  await notifController.handleDeepLinkOnLoad();

  // Native Android APK Bridge: register FCM token automatically if running inside Native SpeakUp Android App
  if (window.SpeakUpNative && typeof window.SpeakUpNative.getFcmToken === 'function') {
    try {
      const fcmToken = window.SpeakUpNative.getFcmToken();
      if (fcmToken) {
        fetch('/api/auth/fcm-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
          body: JSON.stringify({ fcmToken })
        }).catch(() => {});
      }
    } catch {}
  }
  window.onNativeFcmToken = fcmToken => {
    if (fcmToken && getAuthToken()) {
      fetch('/api/auth/fcm-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({ fcmToken })
      }).catch(() => {});
    }
  };

  // Deep-link from real-time chat push notification (?action=chat&peerId=...)
  const params = new URLSearchParams(window.location.search);
  if (params.get('action') === 'chat' && params.get('peerId')) {
    chatController.openThreadWithPeer(params.get('peerId'));
    window.history.replaceState({}, '', '/');
  }
}

function renderProfileCard() {
  if (!state.user) return;
  $('profileAvatarImg').src = state.user.avatar_url || '';
  $('profileDisplayName').textContent = state.user.name || 'Member';
  $('profileLevelBadge').textContent = state.user.english_level || 'beginner';
  $('profileBioText').textContent = state.user.bio || 'Practicing spoken English daily!';
  // Show .NET Core & MVC Interview card strictly to owner (7369919326)
  const dnSec = $('dotnetInterviewSection');
  if (dnSec) dnSec.classList.toggle('hidden', !state.user.is_owner);
}

// ============================================================================
// 2. AI VOICE CALL & TOPIC-WISE CALL ENGINE
// ============================================================================
function initAudioEngine() {
  if (audioEngine) audioEngine.destroy();
  audioEngine = new VoiceAudioEngine({
    canvasEl: $('waveformCanvas'),
    onSpeechEnd: (blob, durationSec) => handleUserAudioUtterance(blob, durationSec),
    onBargeIn: () => showToast('⚡ Barge-in: listening to you!', 1500),
    onError: msg => showToast(msg),
    onStateChange: status => updateCallUiState(status)
  });
  audioEngine.setHandsFree($('handsFreeToggle').checked);
}

function updateCallUiState(status) {
  const map = {
    idle: 'Ready — Tap Speak or talk',
    listening: 'Listening... (pause to send)',
    ai_speaking: 'AI speaking (interrupt anytime)',
    thinking: 'AI replying...',
    muted: 'Mic Muted'
  };
  $('callStatusLabel').textContent = map[status] || 'Ready';
  const btn = $('talkActionBtn');
  btn.classList.toggle('recording', status === 'listening');
  btn.disabled = status === 'thinking';
  $('talkBtnIcon').textContent = status === 'listening' ? '⏹️' : status === 'thinking' ? '⏳' : '🎙️';
  $('talkBtnLabel').textContent = status === 'listening' ? 'Stop & Send' : status === 'thinking' ? 'Replying...' : 'Tap to Speak';
}

function formatModeTitle(mode, scenario) {
  const pretty = s => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  return `${pretty(mode)} • ${pretty(scenario)}`;
}

async function startPracticeCall(mode, scenario) {
  $('callTitle').textContent = formatModeTitle(mode, scenario);
  $('transcriptFeed').innerHTML = '';
  $('hintsDrawer').classList.add('hidden');
  switchView('call');
  initAudioEngine();
  audioEngine.initMic();
  audioEngine.setProcessing(true);

  clearInterval(state.callTimerId);
  state.callStartedAt = Date.now();
  $('callTimer').textContent = '00:00';
  state.callTimerId = setInterval(() => {
    const sec = Math.floor((Date.now() - state.callStartedAt) / 1000);
    $('callTimer').textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }, 1000);

  try {
    const data = await api.startSession({
      mode,
      scenario,
      level: state.level,
      accent: state.accent,
      voiceId: state.voiceId,
      speed: state.speed
    });
    state.activeSessionId = data.session.id;
    state.activeMode = mode;
    state.activeScenario = scenario;
    state.lastCoachText = data.reply;
    state.currentHints = data.hints || [];
    state.targetSentence = data.targetSentence || null;

    appendTutorBubble(data.reply, data.audioBase64);
    audioEngine.setProcessing(false);
    audioEngine.playAiAudio(data.audioBase64);
  } catch (err) {
    audioEngine.setProcessing(false);
    showToast(err.message);
    if (err.status === 401) openSettingsModal();
  }
}

function appendTutorBubble(text, audioBase64 = null) {
  const feed = $('transcriptFeed');
  const group = document.createElement('div');
  group.className = 'msg-group';
  const bubble = document.createElement('div');
  bubble.className = 'bubble tutor';
  bubble.innerHTML = `<div>${escapeHtml(text)}</div>`;
  const meta = document.createElement('div');
  meta.className = 'bubble-meta';
  const replayBtn = document.createElement('button');
  replayBtn.className = 'audio-chip';
  replayBtn.textContent = '🔊 Replay';
  replayBtn.onclick = () => (audioBase64 ? audioEngine?.playAiAudio(audioBase64) : speakText(text, replayBtn));
  meta.appendChild(replayBtn);
  bubble.appendChild(meta);
  group.appendChild(bubble);
  feed.appendChild(group);
  feed.scrollTop = feed.scrollHeight;
}

function appendUserBubbleWithAsyncCard(userText, { wpm = null, fillerWords = [], shadowing = null }) {
  const feed = $('transcriptFeed');
  const group = document.createElement('div');
  group.className = 'msg-group';
  const bubble = document.createElement('div');
  bubble.className = 'bubble user';
  bubble.textContent = userText;
  group.appendChild(bubble);

  const card = document.createElement('div');
  if (shadowing) {
    card.className = 'correction-card';
    card.innerHTML = `
      <div class="score-row"><span class="score-pill">🎯 Accuracy: ${shadowing.accuracyScore ?? '-'}%</span>${wpm ? `<span class="score-pill">⚡ ${wpm} WPM</span>` : ''}</div>
      <div class="hinglish-tip">🎵 ${escapeHtml(shadowing.rhythmTip || '')}</div>
    `;
  } else {
    card.className = 'correction-card loading';
    card.innerHTML = `<div class="score-row"><span>✨ Checking grammar & phrasing...</span>${wpm ? `<span class="score-pill">⚡ ${wpm} WPM</span>` : ''}${fillerWords.length ? `<span class="score-pill warn">⚠️ Fillers (${fillerWords.length})</span>` : ''}</div>`;
  }
  group.appendChild(card);
  feed.appendChild(group);
  feed.scrollTop = feed.scrollHeight;
  return card;
}

function populateAsyncGrammarCard(cardEl, analysis) {
  if (!cardEl || !analysis) return;
  cardEl.classList.remove('loading');
  let html = `<div class="score-row">`;
  if (analysis.isNaturalAndCorrect) html += `<span class="natural-badge">✓ Natural & Correct</span>`;
  else if (analysis.mistakeCategory && analysis.mistakeCategory !== 'none') html += `<span class="score-pill">${escapeHtml(analysis.mistakeCategory)}</span>`;
  if (analysis.wpm) html += `<span class="score-pill">⚡ ${analysis.wpm} WPM</span>`;
  if (analysis.fillerCount > 0) html += `<span class="score-pill warn">⚠️ Fillers (${analysis.fillerCount}): ${escapeHtml(analysis.fillerWords.join(', '))}</span>`;
  html += `</div>`;

  if (!analysis.isNaturalAndCorrect && analysis.correctedSentence) {
    html += `<div class="corr-row"><div><div class="correction-label">Corrected</div><div>${escapeHtml(analysis.correctedSentence)}</div></div><button class="audio-chip" data-listen="${escapeHtml(analysis.correctedSentence)}">🔊</button></div>`;
  }
  if (analysis.betterAlternative) {
    html += `<div class="corr-row"><div><div class="correction-label" style="color:var(--primary);">Better Alternative</div><div>${escapeHtml(analysis.betterAlternative)}</div></div><button class="audio-chip" data-listen="${escapeHtml(analysis.betterAlternative)}">🔊</button></div>`;
  }
  if (analysis.quickTip) html += `<div class="hinglish-tip">💡 ${escapeHtml(analysis.quickTip)}</div>`;

  cardEl.innerHTML = html;
  cardEl.querySelectorAll('[data-listen]').forEach(btn => {
    btn.onclick = () => speakText(btn.dataset.listen, btn);
  });
  $('transcriptFeed').scrollTop = $('transcriptFeed').scrollHeight;
}

async function handleUserAudioUtterance(blob, durationSec) {
  if (!state.activeSessionId) return;
  audioEngine.setProcessing(true);
  $('hintsDrawer').classList.add('hidden');
  const prevCoach = state.lastCoachText;
  try {
    const form = new FormData();
    form.append('audio', blob, 'utterance.webm');
    form.append('level', state.level);
    form.append('accent', state.accent);
    form.append('voiceId', state.voiceId);
    form.append('speed', String(state.speed));
    form.append('audioDurationSec', String(durationSec.toFixed(2)));
    if (state.targetSentence) form.append('targetSentence', state.targetSentence);

    const data = await api.sendVoiceTurn(state.activeSessionId, form);
    processTurnOutput(data, prevCoach, durationSec);
  } catch (err) {
    audioEngine.setProcessing(false);
    showToast(err.message);
  }
}

async function handleUserTextTurn(text) {
  if (!state.activeSessionId || !text.trim()) return;
  audioEngine?.stopAiPlayback();
  audioEngine?.setProcessing(true);
  $('hintsDrawer').classList.add('hidden');
  const prevCoach = state.lastCoachText;
  try {
    const data = await api.sendTextTurn(state.activeSessionId, {
      text: text.trim(),
      level: state.level,
      accent: state.accent,
      voiceId: state.voiceId,
      speed: state.speed
    });
    processTurnOutput(data, prevCoach, null);
  } catch (err) {
    audioEngine?.setProcessing(false);
    showToast(err.message);
  }
}

function processTurnOutput(data, prevCoach, durationSec) {
  const cardEl = appendUserBubbleWithAsyncCard(data.userText, {
    wpm: data.wpm,
    fillerWords: data.fillerWords || [],
    shadowing: data.shadowing || null
  });
  state.lastCoachText = data.reply;
  state.currentHints = data.hints || [];
  if (data.targetSentence) state.targetSentence = data.targetSentence;

  appendTutorBubble(data.reply, data.audioBase64);
  audioEngine?.setProcessing(false);
  audioEngine?.playAiAudio(data.audioBase64);

  if (state.activeMode !== 'shadowing' && data.userTranscriptId) {
    api.analyzeTurnAsync(state.activeSessionId, {
      transcriptId: data.userTranscriptId,
      userText: data.userText,
      previousCoachText: prevCoach,
      audioDurationSec: durationSec,
      level: state.level
    })
      .then(res => populateAsyncGrammarCard(cardEl, res.analysis))
      .catch(() => {
        cardEl.classList.remove('loading');
        cardEl.innerHTML = `<span class="muted">Grammar feedback unavailable.</span>`;
      });
  }
}

async function endCallAndShowReport() {
  clearInterval(state.callTimerId);
  const durationSeconds = Math.max(5, Math.floor((Date.now() - state.callStartedAt) / 1000));
  const sessionId = state.activeSessionId;
  audioEngine?.destroy();
  audioEngine = null;
  state.activeSessionId = null;

  switchView('home');
  if (!sessionId) return;

  $('reportModalBody').innerHTML = `<p class="muted" style="text-align:center;padding:20px;">⏳ Building your scorecard...</p>`;
  $('reportModal').classList.remove('hidden');

  try {
    const { report } = await api.endSession(sessionId, durationSeconds);
    const mHtml = (report.top3RecurringMistakes || [])
      .map(m => `<div class="fix-item"><div class="fix-wrong">✗ ${escapeHtml(m.exampleWrong || m.pattern)}</div><div class="fix-right">✓ ${escapeHtml(m.exampleRight || '')}</div><div class="muted">${escapeHtml(m.tip || '')}</div></div>`)
      .join('') || `<p class="muted">Great grammar accuracy!</p>`;

    const vHtml = (report.newVocabularyLearned || [])
      .map(v => `<div class="micro-card"><strong>${escapeHtml(v.wordOrPhrase)}</strong> — <span class="muted">${escapeHtml(v.meaning)}</span></div>`)
      .join('') || `<p class="muted">Keep practicing to build vocabulary!</p>`;

    $('reportModalBody').innerHTML = `
      <div class="grid-2" style="margin-bottom:10px;">
        <div class="stat-tile"><strong>${report.grammarAccuracyScore ?? 0}/100</strong><span>Grammar Accuracy</span></div>
        <div class="stat-tile"><strong>${report.fluencyConfidenceScore ?? 0}/100</strong><span>Fluency & Confidence</span></div>
      </div>
      <div class="hinglish-tip" style="margin-bottom:10px;">🌟 ${escapeHtml(report.coachPraise || '')}<br/>🎯 <strong>Next:</strong> ${escapeHtml(report.nextFocus || '')}</div>
      <h4 style="margin-bottom:6px;">🛠️ Recurring Mistakes</h4><div class="stack-list">${mHtml}</div>
      <h4 style="margin:12px 0 6px;">📖 New Vocabulary</h4><div class="stack-list">${vHtml}</div>
    `;
    loadDashboard();
  } catch (err) {
    $('reportModalBody').innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
  }
}

// ============================================================================
// 3. DASHBOARD & SETTINGS
// ============================================================================
async function loadDashboard() {
  try {
    const { streaks, weaknesses, mistakes, vocabulary, recentSessions } = await api.getDashboard();
    $('headerStreak').textContent = streaks.currentStreak;
    $('headerTodayMin').textContent = streaks.todayMinutes;
    $('headerGoalMin').textContent = streaks.dailyGoalMinutes;

    $('progStreak').textContent = streaks.currentStreak;
    $('progMinutes').textContent = `${streaks.totalMinutes}m`;
    $('progSessions').textContent = streaks.totalSessions;
    $('progMicro').textContent = streaks.totalMicroPrompts;

    $('weaknessCategories').innerHTML = (weaknesses.categories || []).length
      ? weaknesses.categories.map(c => `<span class="score-pill warn">${escapeHtml(c.category)}: ${c.total_hits}x</span>`).join('')
      : `<span class="score-pill">No recurring weaknesses yet</span>`;

    const mList = $('mistakesList');
    mList.innerHTML = '';
    if (!mistakes.length) {
      mList.innerHTML = `<p class="muted">Your recurring grammar patterns will appear here after AI calls.</p>`;
    } else {
      mistakes.forEach(m => {
        const div = document.createElement('div');
        div.className = 'fix-item';
        div.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="score-pill">${escapeHtml(m.category)} • ${m.occurrences}x</span>
            <button class="link-btn" data-master="${m.id}">✓ Mastered</button>
          </div>
          <div class="fix-wrong">✗ ${escapeHtml(m.original_text)}</div>
          <div class="fix-right">✓ ${escapeHtml(m.corrected_text)}</div>
        `;
        div.querySelector('[data-master]').onclick = async () => {
          await api.masterMistake(m.id);
          loadDashboard();
        };
        mList.appendChild(div);
      });
    }

    $('vocabList').innerHTML = vocabulary.length
      ? vocabulary.map(v => `<div class="micro-card"><strong>${escapeHtml(v.word_or_phrase)}</strong> — <span class="muted">${escapeHtml(v.meaning)}</span></div>`).join('')
      : `<p class="muted">New idioms & vocabulary upgrades will be saved here.</p>`;

    $('sessionsHistoryList').innerHTML = recentSessions.length
      ? recentSessions.map(s => `<div class="micro-card"><div class="micro-card-top"><strong>${escapeHtml(formatModeTitle(s.mode, s.scenario))}</strong><span>${Math.round((s.duration_seconds || 0) / 60)}m</span></div><div class="score-row"><span class="score-pill">Grammar: ${s.grammar_score ?? '-'}</span><span class="score-pill">Fluency: ${s.fluency_score ?? '-'}</span></div></div>`).join('')
      : `<p class="muted">No completed AI calls yet.</p>`;
  } catch {}
}

function openSettingsModal() {
  $('settingsNameInput').value = state.user?.name || '';
  $('settingsBioInput').value = state.user?.bio || '';
  $('levelSelect').value = state.level;
  $('dailyGoalInput').value = state.dailyGoalMinutes;
  $('settingsModal').classList.remove('hidden');
}

function bindEvents() {
  // PWA 1-Tap Install buttons
  $('installPwaBtn').onclick = triggerPwaInstall;
  $('installPwaAuthBtn').onclick = triggerPwaInstall;

  // OTP & Google Sign-In Auth Events
  $('googleSignInBtn')?.addEventListener('click', handleGoogleSignIn);
  $('completeGisLoginBtn')?.addEventListener('click', async () => {
    const cc = $('countryCodeSelect').value;
    const mobile = $('mobileInput').value.replace(/\D/g, '');
    if (mobile.length < 7) {
      showToast('Please enter a valid mobile number first!');
      $('mobileInput')?.focus();
      return;
    }
    if (!pendingGisCredential) {
      showToast('Please verify with Google first.');
      return;
    }
    await completeGoogleLoginWithToken({ googleCredential: pendingGisCredential, countryCode: cc, mobileNumber: mobile });
  });
  $('requestOtpBtn').onclick = handleRequestOtp;
  $('resendOtpBtn').onclick = handleRequestOtp;
  $('verifyOtpBtn').onclick = handleVerifyOtp;
  $('finishSetupBtn').onclick = handleFinishProfileSetup;
  $('changePhoneBtn').onclick = () => {
    $('otpStepVerify').classList.add('hidden');
    $('otpStepPhone').classList.remove('hidden');
  };

  // Theme toggle & Android Back Button State Manager
  initTheme();
  initHardwareBackHandler();
  if ($('themeToggleBtn')) $('themeToggleBtn').onclick = toggleTheme;
  if ($('chatEnablePushBtn')) {
    $('chatEnablePushBtn').onclick = async () => {
      await notifController.registerPush();
      await notifController.autoSyncPushIfGranted();
    };
  }

  // Bottom Nav
  document.querySelectorAll('.bnav-btn').forEach(btn => {
    btn.onclick = () => switchView(btn.dataset.view);
  });

  $('quickAiCallBtn').onclick = () => switchView('aicall');
  $('quickChatJumpBtn').onclick = () => switchView('chat');

  // Voice Gender (Female / Male), Accent & Speed
  document.querySelectorAll('#voiceGenderSelector .seg').forEach(b => {
    b.onclick = () => {
      state.voiceId = b.dataset.voice;
      document.querySelectorAll('#voiceGenderSelector .seg').forEach(x => x.classList.toggle('active', x === b));
      api.updateAuthProfile({ voice_id: state.voiceId }).catch(() => {});
      showToast(state.voiceId === 'echo' ? '👨 Male AI Coach selected' : '👩 Female AI Coach selected');
    };
  });
  document.querySelectorAll('#accentSelector .seg').forEach(b => {
    b.onclick = () => {
      state.accent = b.dataset.accent;
      document.querySelectorAll('#accentSelector .seg').forEach(x => x.classList.toggle('active', x === b));
      api.updateAuthProfile({ preferred_accent: state.accent }).catch(() => {});
    };
  });
  document.querySelectorAll('#speedSelector .seg').forEach(b => {
    b.onclick = () => {
      state.speed = Number(b.dataset.speed);
      document.querySelectorAll('#speedSelector .seg').forEach(x => x.classList.toggle('active', x === b));
      api.updateAuthProfile({ speaking_speed: state.speed }).catch(() => {});
    };
  });

  // Practice Cards & Topic-Wise AI Call Rows
  document.querySelectorAll('.practice-card, .topic-call-row').forEach(card => {
    card.onclick = () => startPracticeCall(card.dataset.mode, card.dataset.scenario);
  });

  // AI Call Controls
  $('handsFreeToggle').onchange = e => audioEngine?.setHandsFree(e.target.checked);
  $('muteBtn').onclick = () => {
    if (!audioEngine) return;
    const next = !audioEngine.isMuted;
    audioEngine.setMuted(next);
    $('muteBtn').classList.toggle('active', next);
    $('muteIcon').textContent = next ? '🔇' : '🎤';
    $('muteLabel').textContent = next ? 'Unmute' : 'Mute';
  };
  $('talkActionBtn').onclick = () => {
    if (!audioEngine) return;
    if (audioEngine.isRecording) audioEngine.stopRecording(true);
    else audioEngine.startRecording();
  };
  $('hintBtn').onclick = () => {
    const drawer = $('hintsDrawer');
    if (!drawer.classList.contains('hidden')) return drawer.classList.add('hidden');
    const list = $('hintsList');
    list.innerHTML = '';
    (state.currentHints.length ? state.currentHints : ['Could you say that a little slower?', 'That is a great question!']).forEach(p => {
      const row = document.createElement('div');
      row.className = 'hint-item';
      row.innerHTML = `<span>${escapeHtml(p)}</span><button class="audio-chip">🔊</button>`;
      row.querySelector('button').onclick = e => {
        e.stopPropagation();
        speakText(p, e.target);
      };
      row.onclick = () => handleUserTextTurn(p);
      list.appendChild(row);
    });
    drawer.classList.remove('hidden');
  };
  $('closeHintsBtn').onclick = () => $('hintsDrawer').classList.add('hidden');
  $('endCallBtn').onclick = endCallAndShowReport;

  $('quickTextForm').onsubmit = e => {
    e.preventDefault();
    const v = $('quickTextInput').value.trim();
    if (!v) return;
    $('quickTextInput').value = '';
    handleUserTextTurn(v);
  };

  // Profile Avatar Upload & Logout
  $('avatarFileInput').onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('avatar', file);
    try {
      const res = await api.uploadAvatar(form);
      state.user.avatar_url = res.avatar_url;
      renderProfileCard();
      showToast('Profile photo updated! ✅');
    } catch (err) {
      showToast(err.message);
    }
  };

  $('editProfileBtn').onclick = openSettingsModal;
  $('logoutBtn').onclick = () => {
    setAuthToken('');
    clearSavedLogin();
    window.location.reload();
  };

  // Settings & Report Modals
  $('openSettingsBtn').onclick = openSettingsModal;
  $('closeSettingsBtn').onclick = () => $('settingsModal').classList.add('hidden');
  $('saveSettingsBtn').onclick = async () => {
    state.level = $('levelSelect').value;
    state.dailyGoalMinutes = Math.max(5, Number($('dailyGoalInput').value) || 15);
    try {
      const res = await api.updateAuthProfile({
        name: $('settingsNameInput').value.trim() || state.user?.name,
        bio: $('settingsBioInput').value.trim(),
        english_level: state.level,
        daily_goal_minutes: state.dailyGoalMinutes
      });
      state.user = res.user;
      renderProfileCard();
    } catch {}
    checkApiKeyBanner();
    $('settingsModal').classList.add('hidden');
    showToast('Saved! ✅');
    loadDashboard();
  };

  $('closeReportModalBtn').onclick = () => $('reportModal').classList.add('hidden');
}

async function bootstrap() {
  notifController = createNotificationsController({
    showToast,
    speakText,
    onStatsUpdated: loadDashboard,
    onStartQuickSpeaking: () => startPracticeCall('ai_call', 'daily_friend')
  });

  chatController = createChatController({
    showToast,
    switchView,
    getCurrentUser: () => state.user
  });

  lessonsController = createLessonsController({
    showToast,
    speakText,
    switchView,
    onProgressUpdated: loadDashboard
  });

  translateDrillController = createTranslateDrillController({
    showToast,
    speakText,
    switchView,
    onProgressUpdated: loadDashboard
  });

  dotnetInterviewController = createDotnetInterviewController({
    showToast,
    speakText,
    switchView,
    onProgressUpdated: loadDashboard
  });

  bindEvents();
  notifController.bindEvents();
  chatController.bindEvents();
  lessonsController.bindEvents();
  translateDrillController.bindEvents();
  dotnetInterviewController.bindEvents();

  try {
    const h = await api.health();
    state.hasServerKey = Boolean(h.hasServerKey);
    const engineLabel = h.aiProvider === 'Groq Free' ? '⚡ Groq Free + Edge TTS' : '🤖 OpenAI + Edge TTS';
    if ($('aiEngineBadge')) $('aiEngineBadge').textContent = engineLabel;
    if ($('callEnginePill')) $('callEnginePill').textContent = h.aiProvider === 'Groq Free' ? '⚡ Groq Free' : '🤖 OpenAI';
  } catch {}

  try {
    const fb = await api.getFirebaseConfig();
    if (fb.googleClientId) {
      initGoogleIdentityServices(fb.googleClientId);
    }
    if (fb.enabled && fb.config) {
      await initFirebasePhoneAuth(fb.config);
      const redirectToken = await checkGoogleRedirectResult();
      if (redirectToken) {
        await completeGoogleLoginWithToken({ idToken: redirectToken });
        return;
      }
    }
  } catch {}

  // Check if user already has a valid session token OR saved login (NEVER flash login screen!)
  const saved = getSavedLogin();
  if (getAuthToken()) {
    try {
      const me = await api.getMe();
      state.user = me.user;
      state.level = me.user.english_level || 'beginner';
      state.accent = me.user.preferred_accent || 'US';
      state.speed = Number(me.user.speaking_speed) || 1.0;
      state.dailyGoalMinutes = me.user.daily_goal_minutes || 15;
      chatController.updateUnreadBadge(me.unreadChatCount || 0);
      await unlockAuthenticatedApp();
      return;
    } catch (err) {
      // Only clear token if server explicitly rejected it (401), never on temporary network lag
      if (err && err.status === 401) {
        setAuthToken('');
      } else if (saved) {
        // Offline / waking up: still open app shell smoothly!
        state.user = {
          id: 'cached',
          name: saved.name || 'Member',
          bio: saved.bio || '',
          english_level: saved.english_level || 'beginner',
          is_owner: String(saved.mobileNumber || '').replace(/\D/g, '').endsWith('7369919326')
        };
        await unlockAuthenticatedApp();
        return;
      }
    }
  }

  // Silent Auto-Reconnect if user previously logged in on this device
  if (saved && saved.mobileNumber) {
    try {
      const res = await api.directLogin({
        countryCode: saved.countryCode || '+91',
        mobileNumber: saved.mobileNumber
      });
      setAuthToken(res.token);
      state.user = res.user;
      if (saved.name && res.isNewUser) {
        const prof = await api.updateAuthProfile({
          name: saved.name,
          bio: saved.bio || '',
          english_level: saved.english_level || 'beginner'
        }).catch(() => null);
        if (prof?.user) state.user = prof.user;
      }
      state.level = state.user.english_level || 'beginner';
      await unlockAuthenticatedApp();
      return;
    } catch (err) {
      if (err && err.status === 403) {
        clearSavedLogin();
        setAuthToken('');
        showToast(err.message || 'Your number has been blocked by the admin.', 6000);
      }
    }
  }

  // Only show Login Gate for brand-new / explicitly signed-out users
  $('authGate').classList.remove('hidden');
  $('appShell').classList.add('hidden');
}

bootstrap();
