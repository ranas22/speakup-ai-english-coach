// Modular API Client with OTP Bearer Auth + OpenAI Key + Offline Resilience
const API_KEY_STORAGE = 'speakup_openai_key_v2';
const AUTH_TOKEN_STORAGE = 'speakup_auth_token_v2';

export function getStoredApiKey() {
  return localStorage.getItem(API_KEY_STORAGE) || '';
}

export function setStoredApiKey(key) {
  const clean = String(key || '').trim();
  if (clean) localStorage.setItem(API_KEY_STORAGE, clean);
  else localStorage.removeItem(API_KEY_STORAGE);
}

export function getAuthToken() {
  return localStorage.getItem(AUTH_TOKEN_STORAGE) || '';
}

export function setAuthToken(token) {
  if (token) localStorage.setItem(AUTH_TOKEN_STORAGE, token);
  else localStorage.removeItem(AUTH_TOKEN_STORAGE);
}

function buildHeaders(isJson = true) {
  const headers = {};
  if (isJson) headers['Content-Type'] = 'application/json';
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const key = getStoredApiKey();
  if (key) headers['x-openai-key'] = key;
  return headers;
}

async function request(url, options = {}) {
  if (!navigator.onLine) {
    throw new Error('You appear to be offline. Please check your internet connection.');
  }
  const res = await fetch(url, options);
  let data = {};
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),

  // Auth (Direct Mobile Login + Optional OTP)
  directLogin: payload =>
    request('/api/auth/direct-login', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),

  getFirebaseConfig: () => request('/api/auth/firebase-config'),

  verifyFirebaseToken: idToken =>
    request('/api/auth/verify-firebase-token', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ idToken })
    }),

  googleLogin: payload =>
    request('/api/auth/google-login', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),

  requestOtp: payload =>
    request('/api/auth/request-otp', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),

  verifyOtp: payload =>
    request('/api/auth/verify-otp', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),

  getMe: () => request('/api/auth/me', { headers: buildHeaders(false) }),

  updateAuthProfile: payload =>
    request('/api/auth/profile', {
      method: 'PUT',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),

  uploadAvatar: formData =>
    request('/api/auth/avatar', {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),

  // WhatsApp-Style Verified Members Chat
  getChatThreads: () => request('/api/chat/threads', { headers: buildHeaders(false) }),
  getVerifiedMembers: (q = '') =>
    request(`/api/chat/members?q=${encodeURIComponent(q)}`, { headers: buildHeaders(false) }),
  openChatThread: peerId =>
    request('/api/chat/threads/open', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ peerId })
    }),
  getThreadMessages: threadId =>
    request(`/api/chat/threads/${threadId}/messages`, { headers: buildHeaders(false) }),
  uploadChatPhoto: (threadId, formData) =>
    request(`/api/chat/threads/${threadId}/media`, {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),
  toggleMuteThread: threadId =>
    request(`/api/chat/threads/${threadId}/mute`, {
      method: 'POST',
      headers: buildHeaders(true)
    }),
  blockUser: (targetUserId, reason = '') =>
    request('/api/chat/block', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ targetUserId, reason })
    }),
  unblockUser: targetUserId =>
    request('/api/chat/unblock', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ targetUserId })
    }),
  reportUser: (targetUserId, reason) =>
    request('/api/chat/report', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ targetUserId, reason })
    }),
  deleteUserAccount: targetUserId =>
    request('/api/chat/delete-account', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ targetUserId })
    }),

  // AI Voice Sessions
  startSession: payload =>
    request('/api/sessions/start', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),
  sendVoiceTurn: (sessionId, formData) =>
    request(`/api/sessions/${sessionId}/voice-turn`, {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),
  sendTextTurn: (sessionId, payload) =>
    request(`/api/sessions/${sessionId}/text-turn`, {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),
  analyzeTurnAsync: (sessionId, payload) =>
    request(`/api/sessions/${sessionId}/analyze-turn`, {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),
  endSession: (sessionId, durationSeconds) =>
    request(`/api/sessions/${sessionId}/end`, {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ durationSeconds })
    }),
  tts: payload =>
    request('/api/sessions/tts', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),

  // Hourly Notifications
  getVapidKey: () => request('/api/notifications/vapid-key', { headers: buildHeaders(false) }),
  getNotificationPrefs: () => request('/api/notifications/preferences', { headers: buildHeaders(false) }),
  updateNotificationPrefs: payload =>
    request('/api/notifications/preferences', {
      method: 'PUT',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),
  subscribePush: subscription =>
    request('/api/notifications/subscribe', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ subscription })
    }),
  testSendNotification: (type = null) =>
    request('/api/notifications/test-send', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ type })
    }),
  getNotificationLog: id => request(`/api/notifications/log/${id}`, { headers: buildHeaders(false) }),
  completeNotification: id =>
    request(`/api/notifications/log/${id}/complete`, {
      method: 'POST',
      headers: buildHeaders(true)
    }),

  // Progress & Weakness Memory
  getDashboard: () => request('/api/progress/dashboard', { headers: buildHeaders(false) }),
  masterMistake: id =>
    request(`/api/progress/mistakes/${id}/master`, {
      method: 'POST',
      headers: buildHeaders(true)
    }),
  updateProfile: payload =>
    request('/api/progress/profile', {
      method: 'PUT',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),

  // Structured Practice Lesson Modules
  getLessonModules: () => request('/api/lessons/modules', { headers: buildHeaders(false) }),
  getLessonDetail: lessonId => request(`/api/lessons/${lessonId}`, { headers: buildHeaders(false) }),
  saveLessonProgress: (lessonId, currentStage) =>
    request(`/api/lessons/${lessonId}/progress`, {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ currentStage })
    }),
  evaluateLessonRepeat: (lessonId, formData) =>
    request(`/api/lessons/${lessonId}/evaluate-repeat`, {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),
  evaluateLessonPrompt: (lessonId, formData) =>
    request(`/api/lessons/${lessonId}/evaluate-prompt`, {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),
  startLessonConversation: lessonId =>
    request(`/api/lessons/${lessonId}/start-conversation`, {
      method: 'POST',
      headers: buildHeaders(true)
    }),
  sendLessonConversationTurn: (lessonId, formData) =>
    request(`/api/lessons/${lessonId}/conversation-turn`, {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),
  completeLesson: (lessonId, payload) =>
    request(`/api/lessons/${lessonId}/complete`, {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),

  // Zero-Level Beginner Module
  getBeginnerOverview: () => request('/api/beginner/overview', { headers: buildHeaders(false) }),
  beginnerSpeak: (text, speed = 0.7) =>
    request('/api/beginner/speak', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ text, speed })
    }),
  beginnerCheckSpeech: formData =>
    request('/api/beginner/check-speech', {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),
  recordBeginnerProgress: (activityType, itemId, score = 90) =>
    request('/api/beginner/progress', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ activityType, itemId, score })
    }),
  beginnerCompanionTurn: formData =>
    request('/api/beginner/companion-turn', {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),

  // Unlimited Hindi -> English Speaking Translation Drill
  getNextTranslateSentence: payload =>
    request('/api/translate-drill/next', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),
  checkTranslateSentence: formData =>
    request('/api/translate-drill/check', {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),

  // Self-Learning 4-Year .NET Developer AI Interview
  getDotnetInterviewStats: () =>
    request('/api/dotnet-interview/stats', { headers: buildHeaders(false) }),
  getNextDotnetQuestion: payload =>
    request('/api/dotnet-interview/next', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload)
    }),
  evaluateDotnetAnswer: formData =>
    request('/api/dotnet-interview/evaluate', {
      method: 'POST',
      headers: buildHeaders(false),
      body: formData
    }),
  getDotnetRevisionBank: (filter = 'all') =>
    request(`/api/dotnet-interview/history?filter=${encodeURIComponent(filter)}`, { headers: buildHeaders(false) }),
  toggleDotnetBookmark: attemptId =>
    request(`/api/dotnet-interview/bookmark/${encodeURIComponent(attemptId)}`, {
      method: 'POST',
      headers: buildHeaders(true)
    }),
  getDotnetMockSummary: rounds =>
    request('/api/dotnet-interview/mock-summary', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ rounds })
    }),
  resetDotnetInterview: () =>
    request('/api/dotnet-interview/reset', {
      method: 'POST',
      headers: buildHeaders(true)
    })
};
