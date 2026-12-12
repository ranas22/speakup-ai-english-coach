const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { repo, UPLOADS_DIR } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');

const router = express.Router();
const OTP_EXPIRY_MINUTES = 5;
const RESEND_COOLDOWN_SECONDS = 45;
const MAX_OTP_REQUESTS_15M = 5;

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

function normalizePhone(countryCode, mobileNumber) {
  const cc = String(countryCode || '+91').replace(/[^\d+]/g, '');
  const digits = String(mobileNumber || '').replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  const prefix = cc.startsWith('+') ? cc : `+${cc}`;
  return `${prefix}${digits}`;
}

function hashOtp(phoneE164, otp) {
  const secret = process.env.OTP_SECRET || 'speakup-otp-salt-v2';
  return crypto.createHash('sha256').update(`${phoneE164}:${otp}:${secret}`).digest('hex');
}

async function sendSmsOtp(phoneE164, otp) {
  // 1. Twilio SMS
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const auth = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;

  if (sid && auth && from) {
    const body = new URLSearchParams({
      To: phoneE164,
      From: from,
      Body: `Your SpeakUp AI verification code is ${otp}. Valid for ${OTP_EXPIRY_MINUTES} minutes.`
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${sid}:${auth}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });
    if (!res.ok) {
      const errTxt = await res.text();
      throw new Error(`Twilio SMS delivery failed: ${errTxt}`);
    }
    return { deliveredVia: 'twilio' };
  }

  // 2. 2Factor.in (India SIM OTP)
  if (process.env.TWOFACTOR_API_KEY) {
    const digits10 = phoneE164.replace(/^\+91/, '');
    const url = `https://2factor.in/API/V1/${process.env.TWOFACTOR_API_KEY}/SMS/${encodeURIComponent(digits10)}/${otp}/OTP1`;
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.Status !== 'Success') {
      throw new Error(`2Factor SMS failed: ${data.Details || res.statusText}`);
    }
    return { deliveredVia: '2factor' };
  }

  // 3. Fast2SMS (India SIM OTP)
  if (process.env.FAST2SMS_API_KEY) {
    const digits10 = phoneE164.replace(/^\+91/, '');
    const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: process.env.FAST2SMS_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        route: 'otp',
        variables_values: otp,
        numbers: digits10
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.return) {
      throw new Error(`Fast2SMS delivery failed: ${data.message || res.statusText}`);
    }
    return { deliveredVia: 'fast2sms' };
  }

  throw new Error(
    'Real SIM SMS gateway configured nahi hai. .env mein Firebase Phone Auth, Twilio, 2Factor.in, ya Fast2SMS API key set karein.'
  );
}

// Direct Mobile Number Login / Signup (no OTP friction)
router.post('/direct-login', (req, res) => {
  try {
    const { countryCode = '+91', mobileNumber = '' } = req.body || {};
    const phoneE164 = normalizePhone(countryCode, mobileNumber);
    if (!phoneE164) {
      return res.status(400).json({ error: 'Please enter a valid mobile number (7–15 digits).' });
    }
    const existing = repo.getUserByPhone(phoneE164);
    if (existing && existing.is_banned) {
      return res.status(403).json({ error: 'Your number has been blocked by the admin. You cannot access this app.' });
    }
    const { user, token, isNewUser } = repo.createOrVerifyPhoneUser(phoneE164);
    res.json({
      ok: true,
      token,
      isNewUser,
      user: {
        ...repo.sanitizePublicUser(user),
        preferred_accent: user.preferred_accent,
        speaking_speed: user.speaking_speed,
        daily_goal_minutes: user.daily_goal_minutes,
        timezone: user.timezone
      }
    });
  } catch (err) {
    console.error('POST /api/auth/direct-login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

const DEFAULT_GOOGLE_WEB_CLIENT_ID = '632481154532-jt9v2b38l4je3g9vd91f1b707r2i9lsb.apps.googleusercontent.com';

// 0. Public Firebase Web Config + Google Identity Services Client ID
router.get('/firebase-config', (req, res) => {
  const apiKey = process.env.FIREBASE_API_KEY || '';
  const authDomain = process.env.FIREBASE_AUTH_DOMAIN || '';
  const projectId = process.env.FIREBASE_PROJECT_ID || '';
  const appId = process.env.FIREBASE_APP_ID || '';
  const googleClientId = process.env.GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_WEB_CLIENT_ID;
  const enabled = Boolean(apiKey && authDomain && projectId);
  res.json({
    enabled,
    googleClientId,
    config: enabled ? { apiKey, authDomain, projectId, appId } : null
  });
});

// 0b. Verify Firebase Phone Auth ID Token (cryptographically verified with Google Identity Toolkit)
router.post('/verify-firebase-token', async (req, res) => {
  try {
    const { idToken } = req.body || {};
    const apiKey = process.env.FIREBASE_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'Firebase is not configured on the server (.env).' });
    }
    if (!idToken) {
      return res.status(400).json({ error: 'Missing Firebase idToken.' });
    }

    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      }
    );
    const lookupData = await lookupRes.json();
    const fbUser = lookupData?.users?.[0];
    if (!lookupRes.ok || !fbUser || !fbUser.phoneNumber) {
      return res.status(401).json({ error: 'Invalid or expired Firebase phone verification token.' });
    }

    const { user, token, isNewUser } = repo.createOrVerifyPhoneUser(fbUser.phoneNumber);
    res.json({
      ok: true,
      token,
      isNewUser,
      user: {
        ...repo.sanitizePublicUser(user),
        preferred_accent: user.preferred_accent,
        speaking_speed: user.speaking_speed,
        daily_goal_minutes: user.daily_goal_minutes,
        timezone: user.timezone
      }
    });
  } catch (err) {
    console.error('POST /api/auth/verify-firebase-token error:', err);
    res.status(500).json({ error: 'Could not verify Firebase phone session.' });
  }
});

// 0c. Combined Mobile Number + 100% Free Google Verified Login (GIS JWT or Firebase ID Token)
router.post('/google-login', async (req, res) => {
  try {
    const { googleCredential = '', idToken = '', countryCode = '+91', mobileNumber = '' } = req.body || {};
    const phoneE164 = normalizePhone(countryCode, mobileNumber);
    if (!phoneE164) {
      return res.status(400).json({ error: 'Please enter a valid mobile number along with Google Sign-In.' });
    }

    let verifiedEmail = '';
    let verifiedName = '';
    let verifiedPhoto = '';

    if (googleCredential) {
      // Official Google Identity Services (GIS) ID Token verification (no firebaseapp.com redirect needed!)
      const expectedAud = process.env.GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_WEB_CLIENT_ID;
      const infoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(googleCredential)}`
      );
      const info = await infoRes.json().catch(() => ({}));
      if (!infoRes.ok || !info.email || info.aud !== expectedAud) {
        return res.status(401).json({ error: 'Invalid or expired Google verification token. Please tap Google Sign-In again.' });
      }
      verifiedEmail = info.email;
      verifiedName = info.name || info.given_name || '';
      verifiedPhoto = info.picture || '';
    } else if (idToken) {
      const apiKey = process.env.FIREBASE_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'Firebase is not configured on the server.' });
      }
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken })
        }
      );
      const lookupData = await lookupRes.json();
      const fbUser = lookupData?.users?.[0];
      if (!lookupRes.ok || !fbUser || !fbUser.email) {
        return res.status(401).json({ error: 'Invalid or expired Google sign-in token.' });
      }
      verifiedEmail = fbUser.email;
      verifiedName = fbUser.displayName || '';
      verifiedPhoto = fbUser.photoUrl || '';
    } else {
      return res.status(400).json({ error: 'Missing Google verification token.' });
    }

    const existing = repo.getUserByPhone(phoneE164);
    if (existing && existing.is_banned) {
      return res.status(403).json({ error: 'Your number has been blocked by the admin. You cannot access this app.' });
    }

    const { user, token, isNewUser } = repo.createOrVerifyGoogleUser({
      email: verifiedEmail,
      name: verifiedName,
      avatarUrl: verifiedPhoto,
      phoneE164
    });

    res.json({
      ok: true,
      token,
      isNewUser,
      user: {
        ...repo.sanitizePublicUser(user),
        preferred_accent: user.preferred_accent,
        speaking_speed: user.speaking_speed,
        daily_goal_minutes: user.daily_goal_minutes,
        timezone: user.timezone
      }
    });
  } catch (err) {
    console.error('POST /api/auth/google-login error:', err);
    res.status(500).json({ error: 'Google Sign-In failed. Please try again.' });
  }
});

// 1. Request OTP
router.post('/request-otp', async (req, res) => {
  try {
    const { countryCode = '+91', mobileNumber = '' } = req.body || {};
    const phoneE164 = normalizePhone(countryCode, mobileNumber);
    if (!phoneE164) {
      return res.status(400).json({ error: 'Please enter a valid mobile number (7–15 digits).' });
    }

    // Rate limit against abuse
    const recentCount = repo.countRecentOtpRequests(phoneE164, 15);
    if (recentCount >= MAX_OTP_REQUESTS_15M) {
      return res.status(429).json({
        error: 'Too many OTP requests. Please wait 15 minutes before trying again.'
      });
    }

    // Resend cooldown check
    const latest = repo.getLatestOtp(phoneE164);
    if (latest && !latest.verified_at) {
      const waitMs = new Date(latest.resend_available_at).getTime() - Date.now();
      if (waitMs > 0) {
        const retryAfterSec = Math.ceil(waitMs / 1000);
        return res.status(429).json({
          error: `Please wait ${retryAfterSec}s before requesting another OTP.`,
          retryAfterSec
        });
      }
    }

    const otp = String(crypto.randomInt(100000, 999999));
    const expiresAtIso = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000).toISOString();
    const resendAvailableAtIso = new Date(Date.now() + RESEND_COOLDOWN_SECONDS * 1000).toISOString();

    repo.createOtpRecord({
      phoneE164,
      otpHash: hashOtp(phoneE164, otp),
      expiresAtIso,
      resendAvailableAtIso
    });

    const smsResult = await sendSmsOtp(phoneE164, otp);
    res.json({
      ok: true,
      phoneE164,
      expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
      cooldownSeconds: RESEND_COOLDOWN_SECONDS,
      deliveredVia: smsResult.deliveredVia
    });
  } catch (err) {
    console.error('POST /api/auth/request-otp error:', err);
    res.status(502).json({ error: err.message || 'Could not send OTP. Please try again.' });
  }
});

// 2. Verify OTP
router.post('/verify-otp', (req, res) => {
  try {
    const { countryCode = '+91', mobileNumber = '', otp = '' } = req.body || {};
    const phoneE164 = normalizePhone(countryCode, mobileNumber);
    const cleanOtp = String(otp || '').replace(/\D/g, '');

    if (!phoneE164 || cleanOtp.length !== 6) {
      return res.status(400).json({ error: 'Please enter the 6-digit OTP.' });
    }

    const record = repo.getLatestOtp(phoneE164);
    if (!record || record.verified_at) {
      return res.status(400).json({ error: 'No active OTP found. Please request a new code.' });
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'OTP has expired. Please request a fresh code.' });
    }

    if (record.attempts >= record.max_attempts) {
      return res.status(429).json({
        error: 'Too many invalid OTP attempts. Please request a new OTP.'
      });
    }

    const expectedHash = hashOtp(phoneE164, cleanOtp);
    if (expectedHash !== record.otp_hash) {
      repo.incrementOtpAttempts(record.id);
      const remaining = Math.max(0, record.max_attempts - (record.attempts + 1));
      return res.status(400).json({
        error: `Invalid OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`
      });
    }

    repo.markOtpVerified(record.id);
    const existing = repo.getUserByPhone(phoneE164);
    if (existing && existing.is_banned) {
      return res.status(403).json({ error: 'Your number has been blocked by the admin. You cannot access this app.' });
    }
    const { user, token, isNewUser } = repo.createOrVerifyPhoneUser(phoneE164);

    res.json({
      ok: true,
      token,
      isNewUser,
      user: {
        ...repo.sanitizePublicUser(user),
        preferred_accent: user.preferred_accent,
        speaking_speed: user.speaking_speed,
        daily_goal_minutes: user.daily_goal_minutes,
        timezone: user.timezone
      }
    });
  } catch (err) {
    console.error('POST /api/auth/verify-otp error:', err);
    res.status(500).json({ error: 'OTP verification failed.' });
  }
});

// 3. Get Current Verified User
router.get('/me', requireVerifiedAuth, (req, res) => {
  const u = req.user;
  res.json({
    user: {
      ...repo.sanitizePublicUser(u),
      preferred_accent: u.preferred_accent,
      speaking_speed: u.speaking_speed,
      daily_goal_minutes: u.daily_goal_minutes,
      timezone: u.timezone
    },
    unreadChatCount: repo.getTotalUnreadCount(u.id)
  });
});

// 4. Update Verified Member Profile
router.put('/profile', requireVerifiedAuth, (req, res) => {
  const { name, bio, english_level, avatar_url, preferred_accent, speaking_speed, daily_goal_minutes, voice_id } = req.body || {};
  const updated = repo.updateUser(req.user.id, {
    name: name !== undefined ? String(name).trim().slice(0, 40) : undefined,
    bio: bio !== undefined ? String(bio).trim().slice(0, 140) : undefined,
    english_level: ['beginner', 'intermediate', 'advanced'].includes(english_level) ? english_level : undefined,
    avatar_url: avatar_url !== undefined ? String(avatar_url).slice(0, 300) : undefined,
    preferred_accent: ['US', 'UK', 'Neutral'].includes(preferred_accent) ? preferred_accent : undefined,
    speaking_speed: speaking_speed !== undefined ? Number(speaking_speed) : undefined,
    voice_id: ['nova', 'echo', 'alloy', 'fable', 'onyx', 'shimmer'].includes(voice_id) ? voice_id : undefined,
    daily_goal_minutes: daily_goal_minutes !== undefined ? Math.min(120, Math.max(5, Number(daily_goal_minutes))) : undefined
  });
  res.json({
    user: {
      ...repo.sanitizePublicUser(updated),
      preferred_accent: updated.preferred_accent,
      speaking_speed: updated.speaking_speed,
      daily_goal_minutes: updated.daily_goal_minutes,
      timezone: updated.timezone
    }
  });
});

// 5. Upload Profile Avatar Photo
router.post('/avatar', requireVerifiedAuth, avatarUpload.single('avatar'), (req, res) => {
  if (!req.file || !req.file.mimetype.startsWith('image/')) {
    return res.status(400).json({ error: 'Please upload a valid image file.' });
  }
  const ext = req.file.mimetype.includes('png') ? 'png' : req.file.mimetype.includes('webp') ? 'webp' : 'jpg';
  const filename = `avatar_${req.user.id}_${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), req.file.buffer);
  const avatarUrl = `/uploads/${filename}`;
  repo.updateUser(req.user.id, { avatar_url: avatarUrl });
  res.json({ ok: true, avatar_url: avatarUrl });
});

// 6. Save Native Android FCM Push Token
router.post('/fcm-token', requireVerifiedAuth, (req, res) => {
  const token = String(req.body?.fcmToken || '').trim();
  if (!token) return res.status(400).json({ error: 'fcmToken required' });
  repo.updateUser(req.user.id, { fcm_token: token });
  res.json({ ok: true });
});

module.exports = router;
