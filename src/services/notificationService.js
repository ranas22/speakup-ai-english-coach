const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const webpush = require('web-push');
const OpenAI = require('openai');
const { repo, DATA_DIR } = require('../db/database');
const { buildHourlyMicroPrompt } = require('./prompts');
const { hasServerApiKey } = require('./openaiClient');

const VAPID_FILE = path.join(DATA_DIR, 'vapid.json');
const ROTATION_TYPES = ['speaking_prompt', 'mistake_fix', 'word_of_hour', 'mini_quiz'];

const FALLBACK_MICRO_CONTENT = {
  speaking_prompt: [
    {
      title: '🎙️ 1-Min Speaking Prompt',
      body: "Describe what you're working on right now in two clear sentences.",
      challengePrompt: "Describe what you're working on right now in two clear sentences.",
      example: "Right now, I'm focused on finishing my main task before evening. After that, I plan to review my notes and relax.",
      quickTip: 'Speak steadily—pause for a breath instead of saying "um" or "like".',
      quizOptions: [],
      correctOptionIndex: null
    },
    {
      title: '🎙️ Quick Speaking Boost',
      body: 'What is one thing that made you smile or feel proud today?',
      challengePrompt: 'Answer aloud in 30–60 seconds: What is one thing that made you smile or feel proud today?',
      example: 'Today I felt proud because I stayed consistent and practiced speaking English for ten minutes.',
      quickTip: 'Use past tense ("made", "felt") clearly when describing today’s earlier events.',
      quizOptions: [],
      correctOptionIndex: null
    }
  ],
  mistake_fix: [
    {
      title: '🛠️ Quick Grammar Fix',
      body: "Avoid 'according to me'—say 'in my view' or 'I think' instead!",
      challengePrompt: "Quick fix: Native speakers rarely say 'according to me'. Use 'in my view', 'in my opinion', or 'I think'.",
      example: 'In my view, practicing 10 minutes every day works much better than cramming.',
      quickTip: 'Use "according to" only for other people or sources (e.g., "According to the news...").',
      quizOptions: [],
      correctOptionIndex: null
    },
    {
      title: '🛠️ Common Mistake Fix',
      body: "Say 'reply' or 'get back to you' instead of 'revert back'.",
      challengePrompt: "Avoid saying 'revert back'—'revert' already means go back! Say 'get back to you' or 'reply'.",
      example: "I'll check the details and get back to you by 4 PM.",
      quickTip: 'Short, direct verbs sound much more natural and professional.',
      quizOptions: [],
      correctOptionIndex: null
    }
  ],
  word_of_hour: [
    {
      title: '✨ Phrase of the Hour',
      body: '"On the same page" — everyone understands and agrees on the plan.',
      challengePrompt: 'Phrase of the Hour: "On the same page" — Meaning: Everyone has the same understanding of a plan.',
      example: "Let's have a quick 5-minute call to make sure we're on the same page.",
      quickTip: 'Try using this phrase once in your next office standup or chat!',
      quizOptions: [],
      correctOptionIndex: null
    },
    {
      title: '✨ Word of the Hour',
      body: '"Straightforward" — simple, clear, and easy to understand or do.',
      challengePrompt: 'Word of the Hour: "Straightforward" — Meaning: Easy to understand or do without complications.',
      example: 'The setup process was really straightforward and took only five minutes.',
      quickTip: 'Great alternative to repeating the word "easy" or "simple".',
      quizOptions: [],
      correctOptionIndex: null
    }
  ],
  mini_quiz: [
    {
      title: '🧠 10-Sec Spot-the-Error',
      body: 'Which sentence is grammatically correct? Tap to answer!',
      challengePrompt: 'Spot the correct sentence:',
      example: 'Use "did" + base verb ("go"), never "did" + past verb ("went").',
      quickTip: 'After "did" or "didn’t", always use the base form of the verb.',
      quizOptions: [
        'I did not went to the office yesterday.',
        'I did not go to the office yesterday.',
        'I was not go to the office yesterday.'
      ],
      correctOptionIndex: 1
    },
    {
      title: '🧠 Quick English Quiz',
      body: 'Choose the most natural way to ask for a favor. Tap to check!',
      challengePrompt: 'Which sounds most polite and natural at work?',
      example: '"Could you please..." is polite and natural in both casual and formal settings.',
      quickTip: '"Could you..." sounds much softer and friendlier than direct commands.',
      quizOptions: [
        'Could you please share the file when you get a moment?',
        'You must share me the file now.',
        'Share to me the file please.'
      ],
      correctOptionIndex: 0
    }
  ]
};

const DEFAULT_FIREBASE_DB_URL = 'https://english-ai-a57e2-default-rtdb.firebaseio.com';
let vapidKeys = null;

async function initWebPush() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    vapidKeys = {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY
    };
  } else if (fs.existsSync(VAPID_FILE)) {
    vapidKeys = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
  } else {
    // Try restoring permanent VAPID keys from Firebase so background Push never breaks after Render restarts!
    const baseUrl = (process.env.FIREBASE_DB_URL || DEFAULT_FIREBASE_DB_URL).trim().replace(/\/+$/, '');
    try {
      const res = await fetch(`${baseUrl}/speakup_vapid.json`);
      if (res.ok) {
        const cloudKeys = await res.json();
        if (cloudKeys && cloudKeys.publicKey && cloudKeys.privateKey) {
          vapidKeys = cloudKeys;
          fs.writeFileSync(VAPID_FILE, JSON.stringify(vapidKeys, null, 2));
        }
      }
    } catch {}

    if (!vapidKeys) {
      vapidKeys = webpush.generateVAPIDKeys();
      fs.writeFileSync(VAPID_FILE, JSON.stringify(vapidKeys, null, 2));
      try {
        await fetch(`${baseUrl}/speakup_vapid.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(vapidKeys)
        });
      } catch {}
    }
  }

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:coach@speakup-ai.local',
    vapidKeys.publicKey,
    vapidKeys.privateKey
  );
  return vapidKeys;
}

function getVapidPublicKey() {
  if (!vapidKeys) initWebPush();
  return vapidKeys.publicKey;
}

function getCurrentLocalHour(timezone = 'Asia/Kolkata') {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      hour12: false
    }).formatToParts(new Date());
    const hourPart = parts.find(p => p.type === 'hour');
    return Number(hourPart ? hourPart.value : new Date().getHours()) % 24;
  } catch {
    return new Date().getHours();
  }
}

function isWithinActiveHours(prefs) {
  const hour = getCurrentLocalHour(prefs.timezone || 'Asia/Kolkata');
  const start = Number(prefs.active_start_hour ?? 9);
  const end = Number(prefs.active_end_hour ?? 22);
  if (start <= end) {
    return hour >= start && hour < end;
  }
  // Overnight wrap support
  return hour >= start || hour < end;
}

async function generateMicroContent({ rotationType, userId, openai = null }) {
  const user = repo.getUser(userId);
  const weaknesses = repo.getWeaknessSummary(userId);

  // If mistake_fix and user has recorded mistakes, build a targeted personalized reminder
  if (openai) {
    try {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        temperature: 0.8,
        max_tokens: 280,
        messages: [
          {
            role: 'system',
            content: buildHourlyMicroPrompt({
              rotationType,
              weaknesses,
              level: user?.english_level || 'beginner'
            })
          },
          { role: 'user', content: `Generate a fresh ${rotationType} micro-learning notification now.` }
        ]
      });
      const parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
      if (parsed.title && parsed.body) return parsed;
    } catch (err) {
      console.warn('Hourly AI content fallback triggered:', err.message);
    }
  }

  // Personalized fallback if mistake_fix and user has active mistakes in DB
  if (rotationType === 'mistake_fix' && weaknesses.recent && weaknesses.recent.length > 0) {
    const m = weaknesses.recent[Math.floor(Math.random() * weaknesses.recent.length)];
    return {
      title: '🛠️ Fix Your Past Mistake',
      body: `Instead of "${m.original_text.slice(0, 35)}", try "${m.corrected_text.slice(0, 40)}"`,
      challengePrompt: `Past session reminder:\nYou said: "${m.original_text}"\nBetter way: "${m.corrected_text}"`,
      example: m.better_alternative || m.corrected_text,
      quickTip: m.quick_tip || `Watch out for ${m.category} in everyday speech.`,
      quizOptions: [],
      correctOptionIndex: null
    };
  }

  const pool = FALLBACK_MICRO_CONTENT[rotationType] || FALLBACK_MICRO_CONTENT.speaking_prompt;
  return pool[Math.floor(Math.random() * pool.length)];
}

async function deliverHourlyNotification({ userId = repo.DEFAULT_USER_ID, forcedType = null, openai = null }) {
  const prefs = repo.getNotificationPrefs(userId);
  const nextIndex = ((prefs?.last_rotation_index ?? -1) + 1) % ROTATION_TYPES.length;
  const rotationType = forcedType && ROTATION_TYPES.includes(forcedType)
    ? forcedType
    : ROTATION_TYPES[nextIndex];

  const content = await generateMicroContent({ rotationType, userId, openai });

  // Create log first to obtain deep-link ID
  const log = repo.createNotificationLog({
    userId,
    type: rotationType,
    title: content.title,
    body: content.body,
    payload: content,
    deliveryStatus: 'in_app_only'
  });

  let deliveryStatus = 'in_app_only';
  if (prefs?.push_subscription_json) {
    try {
      const subscription = JSON.parse(prefs.push_subscription_json);
      const pushPayload = JSON.stringify({
        id: log.id,
        type: rotationType,
        title: content.title,
        body: content.body,
        url: `/?action=micro&id=${log.id}`
      });
      await webpush.sendNotification(subscription, pushPayload);
      deliveryStatus = 'push_delivered';
    } catch (err) {
      console.warn('Web Push delivery failed (falling back to in-app):', err.message);
      deliveryStatus = 'failed';
      // Clear expired subscription (410 Gone / 404)
      if (err.statusCode === 410 || err.statusCode === 404) {
        repo.updateNotificationPrefs(userId, { push_subscription_json: null });
      }
    }
  }

  repo.updateNotificationPrefs(userId, {
    last_rotation_index: nextIndex,
    last_sent_at: new Date().toISOString()
  });

  return { ...log, delivery_status: deliveryStatus };
}

/**
 * Background Hourly Scheduler Worker
 * Checks every 5 minutes for users eligible for their next hourly micro-practice notification.
 */
let schedulerTimer = null;

async function runSchedulerTick() {
  const activePrefs = repo.getAllActiveNotificationPrefs();
  const serverOpenAI = hasServerApiKey() ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

  for (const prefs of activePrefs) {
    try {
      if (!isWithinActiveHours(prefs)) continue;

      const sentToday = repo.countNotificationsToday(prefs.user_id);
      if (sentToday >= (prefs.max_per_day || 10)) continue;

      if (prefs.last_sent_at) {
        const elapsedMs = Date.now() - new Date(prefs.last_sent_at).getTime();
        if (elapsedMs < 55 * 60 * 1000) continue; // at least 55 mins between hourly alerts
      }

      await deliverHourlyNotification({ userId: prefs.user_id, openai: serverOpenAI });
    } catch (err) {
      console.error(`Hourly scheduler error for user ${prefs.user_id}:`, err.message);
    }
  }
}

async function startHourlyScheduler() {
  await initWebPush();
  if (schedulerTimer) clearInterval(schedulerTimer);
  schedulerTimer = setInterval(runSchedulerTick, 5 * 60 * 1000);
  console.log('[Scheduler] Hourly Smart Micro-Practice Worker active (checking every 5m).');
}

// Zero-dependency FCM HTTP v1 High-Priority Native Android Push
let fcmAccessTokenCache = { token: null, expiresAt: 0 };

async function getFcmAccessToken() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  if (fcmAccessTokenCache.token && Date.now() < fcmAccessTokenCache.expiresAt - 60000) {
    return fcmAccessTokenCache;
  }
  try {
    const sa = JSON.parse(raw);
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claim = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        exp: now + 3600,
        iat: now
      })
    ).toString('base64url');
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${claim}`);
    const sig = signer.sign(sa.private_key, 'base64url');
    const jwt = `${header}.${claim}.${sig}`;

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt
      })
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) return null;
    fcmAccessTokenCache = {
      token: data.access_token,
      projectId: sa.project_id,
      expiresAt: Date.now() + (data.expires_in || 3500) * 1000
    };
    return fcmAccessTokenCache;
  } catch (err) {
    console.warn('[FCM] OAuth token error:', err.message);
    return null;
  }
}

async function sendNativeFcmPush({ fcmToken, data = {} }) {
  if (!fcmToken) return;
  const auth = await getFcmAccessToken();
  if (!auth || !auth.token || !auth.projectId) return;

  const stringData = {};
  for (const [k, v] of Object.entries(data)) {
    stringData[k] = String(v ?? '');
  }

  try {
    await fetch(`https://fcm.googleapis.com/v1/projects/${auth.projectId}/messages:send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: {
          token: fcmToken,
          android: { priority: 'HIGH' },
          data: stringData
        }
      })
    });
  } catch (err) {
    console.warn('[FCM] Send failed:', err.message);
  }
}

async function sendChatPushNotification({ recipientId, senderName, preview, senderId, threadId, pushType = 'chat_message', callType = '', callId = '' }) {
  try {
    const thread = repo.getThreadById(threadId);
    if (thread) {
      const isMuted = thread.user_a_id === recipientId ? Boolean(thread.muted_by_a) : Boolean(thread.muted_by_b);
      if (isMuted && pushType === 'chat_message') return;
    }

    // 1. Native Android High-Priority FCM Push (wakes locked/killed Android phones!)
    const recipient = repo.getUser(recipientId);
    if (recipient?.fcm_token) {
      sendNativeFcmPush({
        fcmToken: recipient.fcm_token,
        data: {
          type: pushType,
          senderId: senderId || '',
          senderName: senderName || 'SpeakUp Member',
          preview: String(preview || '').slice(0, 140),
          threadId: threadId || '',
          callType: callType || '',
          callId: callId || ''
        }
      });
    }

    // 2. Web Push fallback for browser users
    const prefs = repo.getNotificationPrefs(recipientId);
    if (!prefs?.push_subscription_json) return;
    if (!vapidKeys) await initWebPush();

    const subscription = JSON.parse(prefs.push_subscription_json);
    const payload = JSON.stringify({
      id: `chat-${Date.now()}`,
      type: pushType,
      title: pushType === 'incoming_call' ? `📞 ${senderName || 'Incoming Call'}` : `💬 ${senderName || 'New Message'}`,
      body: String(preview || 'Sent you a message').slice(0, 110),
      url: `/?action=chat&peerId=${encodeURIComponent(senderId)}`
    });
    await webpush.sendNotification(subscription, payload);
  } catch (err) {
    if (err.statusCode === 410 || err.statusCode === 404) {
      repo.updateNotificationPrefs(recipientId, { push_subscription_json: null });
    }
  }
}

module.exports = {
  ROTATION_TYPES,
  initWebPush,
  getVapidPublicKey,
  deliverHourlyNotification,
  sendChatPushNotification,
  startHourlyScheduler
};
