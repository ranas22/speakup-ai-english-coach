const express = require('express');
const { repo } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');
const { getOpenAIClient } = require('../services/openaiClient');
const {
  getVapidPublicKey,
  deliverHourlyNotification
} = require('../services/notificationService');

const router = express.Router();
router.use(requireVerifiedAuth);

// Get VAPID public key for browser PushManager
router.get('/vapid-key', (req, res) => {
  res.json({ publicKey: getVapidPublicKey() });
});

// Get notification preferences + recent hourly logs
router.get('/preferences', (req, res) => {
  const prefs = repo.getNotificationPrefs(req.user.id);
  const logs = repo.getRecentNotifications(req.user.id, 12);
  res.json({
    preferences: {
      ...prefs,
      hasPushSubscription: Boolean(prefs?.push_subscription_json)
    },
    logs
  });
});

// Update notification schedule, active hours, quiet DND, pause toggle, frequency cap
router.put('/preferences', (req, res) => {
  const {
    enabled,
    active_start_hour,
    active_end_hour,
    quiet_dnd_enabled,
    max_per_day,
    timezone
  } = req.body || {};

  const updated = repo.updateNotificationPrefs(req.user.id, {
    enabled: enabled !== undefined ? (enabled ? 1 : 0) : undefined,
    active_start_hour: active_start_hour !== undefined ? Number(active_start_hour) : undefined,
    active_end_hour: active_end_hour !== undefined ? Number(active_end_hour) : undefined,
    quiet_dnd_enabled: quiet_dnd_enabled !== undefined ? (quiet_dnd_enabled ? 1 : 0) : undefined,
    max_per_day: max_per_day !== undefined ? Math.min(18, Math.max(1, Number(max_per_day))) : undefined,
    timezone: timezone || undefined
  });

  if (timezone) {
    repo.updateUser(req.user.id, { timezone });
  }

  res.json({
    preferences: {
      ...updated,
      hasPushSubscription: Boolean(updated?.push_subscription_json)
    }
  });
});

// Save Web Push Subscription from browser Service Worker
router.post('/subscribe', (req, res) => {
  const subscription = req.body?.subscription;
  if (!subscription || !subscription.endpoint) {
    return res.status(400).json({ error: 'Valid push subscription object is required.' });
  }
  repo.updateNotificationPrefs(req.user.id, {
    push_subscription_json: JSON.stringify(subscription),
    enabled: 1
  });
  res.json({ ok: true });
});

// Trigger an hourly micro-learning notification immediately (supports testing all 4 rotation types)
router.post('/test-send', async (req, res) => {
  try {
    let openai = null;
    try {
      openai = getOpenAIClient(req);
    } catch {
      // Fallback library works even without OpenAI key!
    }
    const forcedType = req.body?.type || null;
    const log = await deliverHourlyNotification({
      userId: req.user.id,
      forcedType,
      openai
    });
    res.json({ ok: true, notification: log });
  } catch (err) {
    console.error('POST /api/notifications/test-send error:', err);
    res.status(500).json({ error: err.message || 'Could not send notification.' });
  }
});

// Deep-link fetch for a specific hourly notification challenge
router.get('/log/:id', (req, res) => {
  const log = repo.getNotificationLog(req.params.id);
  if (!log) return res.status(404).json({ error: 'Notification not found.' });
  res.json({ notification: log });
});

// Mark micro-practice notification completed (updates DailyStreaks)
router.post('/log/:id/complete', (req, res) => {
  const log = repo.markNotificationCompleted(req.params.id, req.user.id);
  if (!log) return res.status(404).json({ error: 'Notification not found.' });

  // If it was a word_of_hour, save to VocabularyBank
  if (log.notification_type === 'word_of_hour' && log.payload?.challengePrompt) {
    repo.addVocabulary({
      userId: req.user.id,
      wordOrPhrase: log.title.replace(/^[^\w"]+/, '').trim(),
      meaning: log.body,
      exampleSentence: log.payload.example || '',
      source: 'hourly'
    });
  }

  res.json({ ok: true, notification: log, streaks: repo.getStreakStats(req.user.id) });
});

module.exports = router;
