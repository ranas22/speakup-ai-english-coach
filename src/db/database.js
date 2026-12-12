const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { restoreFromCloud, backupToCloudNow, scheduleCloudBackup, purgeUserFromCloudChats } = require('./cloudSync');
const { MODULES_SEED } = require('./lessonSeed');
const {
  WORD_BLOCKS_SEED,
  DAILY_SURVIVAL_WORDS_SEED,
  SENTENCE_FRAMES_SEED,
  SYLLABLE_ITEMS_SEED
} = require('./beginnerSeed');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const UPLOADS_DIR = path.join(__dirname, '..', '..', 'public', 'uploads');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'speakup_v2.db');
const db = new DatabaseSync(DB_PATH);

// Initialize schema
const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
db.exec(schemaSql);

// Safe column migrations
try {
  db.exec('ALTER TABLE Users ADD COLUMN fcm_token TEXT;');
} catch {}
try {
  db.exec('ALTER TABLE Users ADD COLUMN email TEXT;');
} catch {}
try {
  db.exec('ALTER TABLE Users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0;');
} catch {}
try {
  db.exec("ALTER TABLE DotnetInterviewHistory ADD COLUMN code_snippet TEXT DEFAULT '';");
} catch {}
try {
  db.exec('ALTER TABLE DotnetInterviewHistory ADD COLUMN is_bookmarked INTEGER NOT NULL DEFAULT 0;');
} catch {}

const DEFAULT_USER_ID = 'default-user';

const DUMMY_MEMBER_IDS = ['member-priya', 'member-rohan', 'member-ananya'];

function removeDummyMembers() {
  db.exec('PRAGMA foreign_keys = OFF;');
  for (const id of DUMMY_MEMBER_IDS) {
    db.prepare('DELETE FROM ChatMessages WHERE sender_id = ?').run(id);
    db.prepare('DELETE FROM ChatThreads WHERE user_a_id = ? OR user_b_id = ?').run(id, id);
    db.prepare('DELETE FROM NotificationPreferences WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM Users WHERE id = ?').run(id);
  }
  db.exec('PRAGMA foreign_keys = ON;');
}

function ensureNotificationPrefs(userId) {
  const prefs = db.prepare('SELECT user_id FROM NotificationPreferences WHERE user_id = ?').get(userId);
  if (!prefs) {
    db.prepare(`
      INSERT INTO NotificationPreferences (user_id, enabled, active_start_hour, active_end_hour, max_per_day, timezone)
      VALUES (?, 1, 9, 22, 10, 'Asia/Kolkata')
    `).run(userId);
  }
}

removeDummyMembers();

function seedPracticeModules() {
  for (const mod of MODULES_SEED) {
    db.prepare(`
      INSERT INTO Modules (id, slug, order_index, title, subtitle, icon, color, difficulty)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        subtitle = excluded.subtitle,
        icon = excluded.icon,
        color = excluded.color,
        difficulty = excluded.difficulty
    `).run(mod.id, mod.slug, mod.order_index, mod.title, mod.subtitle, mod.icon, mod.color, mod.difficulty);

    for (const les of mod.lessons) {
      db.prepare(`
        INSERT INTO Lessons (id, module_id, order_index, title, description, duration_minutes, difficulty, xp_reward)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          description = excluded.description,
          duration_minutes = excluded.duration_minutes,
          difficulty = excluded.difficulty,
          xp_reward = excluded.xp_reward
      `).run(les.id, mod.id, les.order_index, les.title, les.description, les.duration_minutes, les.difficulty, les.xp_reward);

      const stages = [
        { num: 1, type: 'learn_phrases', title: 'Learn Key Phrases', data: { phrases: les.phrases } },
        { num: 2, type: 'listen_repeat', title: 'Listen & Repeat Warm-Up', data: { sentences: les.repeatSentences } },
        { num: 3, type: 'complete_speak', title: 'Complete & Speak Prompts', data: { prompts: les.guidedPrompts } },
        { num: 4, type: 'mini_conversation', title: 'Interactive Mini-Conversation', data: les.miniConversation }
      ];

      for (const st of stages) {
        const stepId = `${les.id}-s${st.num}`;
        db.prepare(`
          INSERT INTO LessonSteps (id, lesson_id, stage_number, stage_type, title, content_json)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            content_json = excluded.content_json
        `).run(stepId, les.id, st.num, st.type, st.title, JSON.stringify(st.data));
      }
    }
  }
}

seedPracticeModules();

function seedZeroLevelBeginner() {
  for (const w of WORD_BLOCKS_SEED) {
    db.prepare(`
      INSERT INTO WordBlocks (id, order_index, native_prompt, target_sentence, jumbled_tiles_json, encouragement)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        native_prompt = excluded.native_prompt,
        target_sentence = excluded.target_sentence,
        jumbled_tiles_json = excluded.jumbled_tiles_json,
        encouragement = excluded.encouragement
    `).run(w.id, w.order_index, w.native_prompt, w.target_sentence, JSON.stringify(w.jumbled_tiles), w.encouragement);
  }
  for (const s of DAILY_SURVIVAL_WORDS_SEED) {
    db.prepare(`
      INSERT INTO DailySurvivalWords (id, day_number, order_index, word, native_meaning, phonetic_hint, example_phrase, example_meaning)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        word = excluded.word,
        native_meaning = excluded.native_meaning,
        example_phrase = excluded.example_phrase
    `).run(s.id, s.day_number, s.order_index, s.word, s.native_meaning, s.phonetic_hint, s.example_phrase, s.example_meaning);
  }
  for (const f of SENTENCE_FRAMES_SEED) {
    db.prepare(`
      INSERT INTO SentenceFrames (id, order_index, frame_prefix, frame_suffix, native_hint, options_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        frame_prefix = excluded.frame_prefix,
        frame_suffix = excluded.frame_suffix,
        native_hint = excluded.native_hint,
        options_json = excluded.options_json
    `).run(f.id, f.order_index, f.frame_prefix, f.frame_suffix, f.native_hint, JSON.stringify(f.options));
  }
  for (const sy of SYLLABLE_ITEMS_SEED) {
    db.prepare(`
      INSERT INTO SyllableItems (id, order_index, word, syllables_json, native_meaning, pronunciation_tip)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        word = excluded.word,
        syllables_json = excluded.syllables_json,
        native_meaning = excluded.native_meaning,
        pronunciation_tip = excluded.pronunciation_tip
    `).run(sy.id, sy.order_index, sy.word, JSON.stringify(sy.syllables), sy.native_meaning, sy.pronunciation_tip);
  }
}

seedZeroLevelBeginner();

const OWNER_PHONE_LAST10 = '7369919326';

function isOwnerUser(u) {
  if (!u) return false;
  const digits = String(u.phone_e164 || '').replace(/\D/g, '');
  return digits.endsWith(OWNER_PHONE_LAST10);
}

function canUsersChat(userA, userB) {
  return isOwnerUser(userA) || isOwnerUser(userB);
}

function sanitizePublicUser(u) {
  if (!u) return null;
  const isCustomAvatar = u.avatar_url && (u.avatar_url.startsWith('/uploads/') || u.avatar_url.startsWith('https://lh3.googleusercontent.com/'));
  const initialsUrl = `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(u.name || 'User')}&backgroundType=gradientLinear&fontWeight=700`;
  return {
    id: u.id,
    is_verified: Boolean(u.is_verified),
    is_owner: isOwnerUser(u),
    name: u.name,
    email: u.email || '',
    avatar_url: isCustomAvatar ? u.avatar_url : initialsUrl,
    bio: u.bio || '',
    english_level: u.english_level || 'beginner',
    voice_id: u.voice_id || 'nova',
    is_online: Boolean(u.is_online),
    last_seen_at: u.last_seen_at
  };
}

function getTodayDateString(timezone = 'Asia/Kolkata') {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

const repo = {
  DEFAULT_USER_ID,
  isOwnerUser,
  canUsersChat,
  sanitizePublicUser,

  // ==========================================================================
  // 1. AUTH & USERS
  // ==========================================================================
  getUser(userId) {
    return db.prepare('SELECT * FROM Users WHERE id = ?').get(userId);
  },

  getUserByToken(token) {
    if (!token) return null;
    return db.prepare('SELECT * FROM Users WHERE auth_token = ? AND is_verified = 1 AND COALESCE(is_banned, 0) = 0').get(token);
  },

  banUser(userId) {
    db.prepare(`
      UPDATE Users
      SET is_banned = 1, auth_token = NULL, is_online = 0, updated_at = datetime('now')
      WHERE id = ?
    `).run(userId);
  },

  unbanUser(userId) {
    db.prepare(`
      UPDATE Users
      SET is_banned = 0, updated_at = datetime('now')
      WHERE id = ?
    `).run(userId);
  },

  deleteUserAccount(userId) {
    const target = this.getUser(userId);
    if (!target || isOwnerUser(target)) return { deleted: false, threadIds: [], messageIds: [] };

    const threads = db.prepare('SELECT id FROM ChatThreads WHERE user_a_id = ? OR user_b_id = ?').all(userId, userId);
    const threadIds = threads.map(t => t.id);
    const messageIds = [];
    for (const tid of threadIds) {
      const msgs = db.prepare('SELECT id FROM ChatMessages WHERE thread_id = ?').all(tid);
      for (const m of msgs) messageIds.push(m.id);
    }

    db.exec('PRAGMA foreign_keys = OFF;');
    for (const tid of threadIds) {
      db.prepare('DELETE FROM MediaAttachments WHERE message_id IN (SELECT id FROM ChatMessages WHERE thread_id = ?)').run(tid);
      db.prepare('DELETE FROM ChatMessages WHERE thread_id = ?').run(tid);
      db.prepare('DELETE FROM CallLogs WHERE thread_id = ?').run(tid);
      db.prepare('DELETE FROM ChatThreads WHERE id = ?').run(tid);
    }
    db.prepare('DELETE FROM ChatMessages WHERE sender_id = ?').run(userId);
    db.prepare('DELETE FROM CallLogs WHERE caller_id = ? OR callee_id = ?').run(userId, userId);
    db.prepare('DELETE FROM BlockedUsers WHERE blocker_id = ? OR blocked_id = ?').run(userId, userId);
    db.prepare('DELETE FROM NotificationPreferences WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM Sessions WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM MistakeLogs WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM VocabularyBank WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM DailyStreaks WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM UserLessonProgress WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM BeginnerProgress WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM DotnetInterviewHistory WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM Users WHERE id = ?').run(userId);
    db.exec('PRAGMA foreign_keys = ON;');

    purgeUserFromCloudChats(threadIds, messageIds);
    return { deleted: true, threadIds, messageIds };
  },

  getUserByPhone(phoneE164) {
    return db.prepare('SELECT * FROM Users WHERE phone_e164 = ?').get(phoneE164);
  },

  createOrVerifyPhoneUser(phoneE164) {
    let user = this.getUserByPhone(phoneE164);
    const token = crypto.randomBytes(32).toString('hex');
    let isNewUser = false;

    if (!user) {
      isNewUser = true;
      const id = crypto.randomUUID();
      const defaultName = `Member ${phoneE164.slice(-4)}`;
      const avatar = `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(defaultName)}&backgroundType=gradientLinear&fontWeight=700`;
      db.prepare(`
        INSERT INTO Users (id, phone_e164, is_verified, name, avatar_url, auth_token, is_online)
        VALUES (?, ?, 1, ?, ?, ?, 1)
      `).run(id, phoneE164, defaultName, avatar, token);
      ensureNotificationPrefs(id);
      user = this.getUser(id);
    } else {
      db.prepare(`
        UPDATE Users
        SET is_verified = 1, auth_token = ?, is_online = 1, last_seen_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(token, user.id);
      ensureNotificationPrefs(user.id);
      user = this.getUser(user.id);
    }
    return { user, token, isNewUser };
  },

  createOrVerifyGoogleUser({ email, name = '', avatarUrl = '', phoneE164 = '' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phoneE164 || '').trim();
    const syntheticPhone = `google:${cleanEmail}`;

    // Priority 1: Match existing account by real phone number (preserves owner 7369919326 & existing chats!)
    let user = cleanPhone ? this.getUserByPhone(cleanPhone) : null;
    // Priority 2: Match existing account by verified Google email
    if (!user) {
      user = db.prepare('SELECT * FROM Users WHERE lower(email) = ? OR phone_e164 = ?').get(cleanEmail, syntheticPhone);
    }

    const token = crypto.randomBytes(32).toString('hex');
    let isNewUser = false;

    if (!user) {
      isNewUser = true;
      const id = crypto.randomUUID();
      const displayName = String(name || cleanEmail.split('@')[0] || 'Learner').trim().slice(0, 40);
      const avatar = avatarUrl && avatarUrl.startsWith('https://')
        ? avatarUrl
        : `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(displayName)}&backgroundType=gradientLinear&fontWeight=700`;
      db.prepare(`
        INSERT INTO Users (id, phone_e164, email, is_verified, name, avatar_url, auth_token, is_online)
        VALUES (?, ?, ?, 1, ?, ?, ?, 1)
      `).run(id, cleanPhone || syntheticPhone, cleanEmail, displayName, avatar, token);
      ensureNotificationPrefs(id);
      user = this.getUser(id);
    } else {
      const nextPhone = cleanPhone || user.phone_e164;
      const nextAvatar = user.avatar_url && user.avatar_url.startsWith('/uploads/')
        ? user.avatar_url
        : (avatarUrl && avatarUrl.startsWith('https://') ? avatarUrl : user.avatar_url);
      db.prepare(`
        UPDATE Users
        SET phone_e164 = ?, is_verified = 1, email = ?, avatar_url = ?, auth_token = ?, is_online = 1, last_seen_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(nextPhone, cleanEmail, nextAvatar, token, user.id);
      ensureNotificationPrefs(user.id);
      user = this.getUser(user.id);
    }
    return { user, token, isNewUser };
  },

  updateUser(userId, fields = {}) {
    const allowed = [
      'name', 'avatar_url', 'bio', 'english_level', 'preferred_accent',
      'speaking_speed', 'voice_id', 'timezone', 'daily_goal_minutes', 'is_online', 'fcm_token'
    ];
    const updates = [];
    const values = [];
    for (const key of allowed) {
      if (fields[key] !== undefined) {
        updates.push(`${key} = ?`);
        values.push(fields[key]);
      }
    }
    if (updates.length === 0) return this.getUser(userId);
    updates.push(`updated_at = datetime('now')`);
    values.push(userId);
    db.prepare(`UPDATE Users SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    return this.getUser(userId);
  },

  setUserOnline(userId, online) {
    db.prepare(`
      UPDATE Users SET is_online = ?, last_seen_at = datetime('now') WHERE id = ?
    `).run(online ? 1 : 0, userId);
  },

  // --- OTP Verifications ---
  getLatestOtp(phoneE164) {
    return db.prepare(`
      SELECT * FROM OtpVerifications WHERE phone_e164 = ? ORDER BY created_at DESC LIMIT 1
    `).get(phoneE164);
  },

  countRecentOtpRequests(phoneE164, windowMinutes = 15) {
    const row = db.prepare(`
      SELECT COUNT(*) as cnt FROM OtpVerifications
      WHERE phone_e164 = ? AND created_at >= datetime('now', ?)
    `).get(phoneE164, `-${windowMinutes} minutes`);
    return row ? row.cnt : 0;
  },

  createOtpRecord({ phoneE164, otpHash, expiresAtIso, resendAvailableAtIso }) {
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO OtpVerifications (id, phone_e164, otp_hash, expires_at, resend_available_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, phoneE164, otpHash, expiresAtIso, resendAvailableAtIso);
    return id;
  },

  incrementOtpAttempts(id) {
    db.prepare('UPDATE OtpVerifications SET attempts = attempts + 1 WHERE id = ?').run(id);
  },

  markOtpVerified(id) {
    db.prepare(`UPDATE OtpVerifications SET verified_at = datetime('now') WHERE id = ?`).run(id);
  },

  // ==========================================================================
  // 2. VERIFIED MEMBERS DIRECTORY, CHAT & MEDIA
  // ==========================================================================
  listVerifiedMembers(excludeUserId, searchQuery = '') {
    const requester = this.getUser(excludeUserId);
    const requesterIsOwner = isOwnerUser(requester);
    const q = `%${String(searchQuery || '').trim().toLowerCase()}%`;
    const rows = db.prepare(`
      SELECT * FROM Users
      WHERE is_verified = 1
        AND id != ?
        AND (lower(name) LIKE ? OR lower(english_level) LIKE ? OR lower(bio) LIKE ? OR lower(phone_e164) LIKE ?)
      ORDER BY is_online DESC, last_seen_at DESC
      LIMIT 100
    `).all(excludeUserId, q, q, q, q);

    // Owner sees ALL verified members (with their phone number & block status); non-owners ONLY see the Owner (7369919326)
    const visibleRows = requesterIsOwner ? rows : rows.filter(u => isOwnerUser(u));

    return visibleRows.map(u => ({
      ...sanitizePublicUser(u),
      ...(requesterIsOwner ? { phone_e164: u.phone_e164 || '', is_banned: Boolean(u.is_banned) } : {}),
      isBlocked: this.isBlocked(excludeUserId, u.id)
    }));
  },

  getOrCreateThread(userId1, userId2) {
    const [a, b] = [userId1, userId2].sort();
    let thread = db.prepare('SELECT * FROM ChatThreads WHERE user_a_id = ? AND user_b_id = ?').get(a, b);
    if (!thread) {
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO ChatThreads (id, user_a_id, user_b_id) VALUES (?, ?, ?)').run(id, a, b);
      thread = db.prepare('SELECT * FROM ChatThreads WHERE id = ?').get(id);
    }
    return thread;
  },

  getThreadById(threadId) {
    return db.prepare('SELECT * FROM ChatThreads WHERE id = ?').get(threadId);
  },

  listRecentThreads(userId) {
    const requester = this.getUser(userId);
    const requesterIsOwner = isOwnerUser(requester);
    const threads = db.prepare(`
      SELECT t.* FROM ChatThreads t
      WHERE (t.user_a_id = ? OR t.user_b_id = ?)
        AND (t.last_message_preview IS NOT NULL OR EXISTS (SELECT 1 FROM ChatMessages m WHERE m.thread_id = t.id))
      ORDER BY t.last_message_at DESC
      LIMIT 50
    `).all(userId, userId);

    return threads
      .map(t => {
        const peerId = t.user_a_id === userId ? t.user_b_id : t.user_a_id;
        const peerUser = this.getUser(peerId);
        if (!peerUser) return null;
        // Non-owners only see threads with the Owner
        if (!requesterIsOwner && !isOwnerUser(peerUser)) return null;
        const peer = {
          ...sanitizePublicUser(peerUser),
          ...(requesterIsOwner ? { phone_e164: peerUser.phone_e164 || '', is_banned: Boolean(peerUser.is_banned) } : {})
        };
        const unreadRow = db.prepare(`
          SELECT COUNT(*) as cnt FROM ChatMessages
          WHERE thread_id = ? AND sender_id != ? AND status != 'read' AND deleted_for_everyone = 0
        `).get(t.id, userId);
        let preview = t.last_message_preview;
        if (!preview) {
          const lastMsg = db.prepare('SELECT content, message_type FROM ChatMessages WHERE thread_id = ? ORDER BY created_at DESC LIMIT 1').get(t.id);
          preview = lastMsg ? (lastMsg.message_type === 'image' ? '📷 Photo' : lastMsg.content) : 'Tap to chat';
        }
        const isMuted = t.user_a_id === userId ? Boolean(t.muted_by_a) : Boolean(t.muted_by_b);

        return {
          id: t.id,
          peer,
          lastMessagePreview: preview,
          lastMessageAt: t.last_message_at,
          unreadCount: unreadRow ? unreadRow.cnt : 0,
          isMuted,
          isBlocked: this.isBlocked(userId, peerId)
        };
      })
      .filter(Boolean);
  },

  getTotalUnreadCount(userId) {
    const requester = this.getUser(userId);
    if (!isOwnerUser(requester)) {
      const threads = this.listRecentThreads(userId);
      return threads.reduce((sum, t) => sum + (Number(t.unreadCount) || 0), 0);
    }
    const row = db.prepare(`
      SELECT COUNT(*) as cnt FROM ChatMessages m
      JOIN ChatThreads t ON m.thread_id = t.id
      WHERE (t.user_a_id = ? OR t.user_b_id = ?)
        AND m.sender_id != ?
        AND m.status != 'read'
        AND m.deleted_for_everyone = 0
    `).get(userId, userId, userId);
    return row ? row.cnt : 0;
  },

  toggleMuteThread(threadId, userId) {
    const t = this.getThreadById(threadId);
    if (!t) return null;
    if (t.user_a_id === userId) {
      const next = t.muted_by_a ? 0 : 1;
      db.prepare('UPDATE ChatThreads SET muted_by_a = ? WHERE id = ?').run(next, threadId);
      return Boolean(next);
    } else if (t.user_b_id === userId) {
      const next = t.muted_by_b ? 0 : 1;
      db.prepare('UPDATE ChatThreads SET muted_by_b = ? WHERE id = ?').run(next, threadId);
      return Boolean(next);
    }
    return false;
  },

  addChatMessage({ threadId, senderId, messageType = 'text', content = '', replyToId = null, media = null }) {
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO ChatMessages (id, thread_id, sender_id, message_type, content, reply_to_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'sent')
    `).run(id, threadId, senderId, messageType, content, replyToId);

    if (media) {
      const mediaId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO MediaAttachments (id, message_id, uploader_id, file_url, mime_type, size_bytes, caption)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(mediaId, id, senderId, media.fileUrl, media.mimeType, media.sizeBytes || 0, media.caption || '');
    }

    const preview =
      messageType === 'image'
        ? `📷 ${content || 'Photo'}`
        : messageType === 'call_event'
        ? content
        : String(content || '').slice(0, 80);

    db.prepare(`
      UPDATE ChatThreads
      SET last_message_preview = ?, last_message_at = datetime('now')
      WHERE id = ?
    `).run(preview, threadId);

    return this.getChatMessage(id);
  },

  getChatMessage(messageId) {
    const m = db.prepare('SELECT * FROM ChatMessages WHERE id = ?').get(messageId);
    if (!m) return null;
    const media = db.prepare('SELECT * FROM MediaAttachments WHERE message_id = ?').get(m.id);
    let replyTo = null;
    if (m.reply_to_id) {
      const orig = db.prepare('SELECT id, sender_id, message_type, content, deleted_for_everyone FROM ChatMessages WHERE id = ?').get(m.reply_to_id);
      if (orig) {
        replyTo = {
          id: orig.id,
          senderId: orig.sender_id,
          content: orig.deleted_for_everyone ? 'This message was deleted' : (orig.content || '📷 Photo')
        };
      }
    }
    return {
      ...m,
      reactions: JSON.parse(m.reactions_json || '{}'),
      deletedForUsers: JSON.parse(m.deleted_for_users_json || '[]'),
      media: media || null,
      replyTo
    };
  },

  getThreadMessages(threadId, viewerId, limit = 80) {
    const rows = db.prepare(`
      SELECT id FROM ChatMessages WHERE thread_id = ? ORDER BY created_at DESC LIMIT ?
    `).all(threadId, limit).reverse();

    return rows
      .map(r => this.getChatMessage(r.id))
      .filter(m => m && !m.deletedForUsers.includes(viewerId));
  },

  markThreadRead(threadId, readerId) {
    db.prepare(`
      UPDATE ChatMessages SET status = 'read'
      WHERE thread_id = ? AND sender_id != ? AND status != 'read'
    `).run(threadId, readerId);
  },

  markMessageDelivered(messageId) {
    db.prepare(`UPDATE ChatMessages SET status = 'delivered' WHERE id = ? AND status = 'sent'`).run(messageId);
  },

  toggleMessageReaction(messageId, userId, emoji) {
    const m = db.prepare('SELECT reactions_json FROM ChatMessages WHERE id = ?').get(messageId);
    if (!m) return null;
    const reactions = JSON.parse(m.reactions_json || '{}');
    if (reactions[userId] === emoji) delete reactions[userId];
    else reactions[userId] = emoji;
    db.prepare('UPDATE ChatMessages SET reactions_json = ? WHERE id = ?').run(JSON.stringify(reactions), messageId);
    return this.getChatMessage(messageId);
  },

  deleteMessage(messageId, userId, scope = 'me') {
    const m = db.prepare('SELECT * FROM ChatMessages WHERE id = ?').get(messageId);
    if (!m) return null;
    if (scope === 'everyone' && m.sender_id === userId) {
      db.prepare(`
        UPDATE ChatMessages SET deleted_for_everyone = 1, content = 'This message was deleted' WHERE id = ?
      `).run(messageId);
    } else {
      const arr = JSON.parse(m.deleted_for_users_json || '[]');
      if (!arr.includes(userId)) arr.push(userId);
      db.prepare('UPDATE ChatMessages SET deleted_for_users_json = ? WHERE id = ?').run(JSON.stringify(arr), messageId);
    }
    return this.getChatMessage(messageId);
  },

  // --- Safety: Block & Report ---
  blockUser(blockerId, blockedId, { reason = '', isReport = false } = {}) {
    db.prepare(`
      INSERT INTO BlockedUsers (blocker_id, blocked_id, reason, is_report)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(blocker_id, blocked_id) DO UPDATE SET
        reason = excluded.reason,
        is_report = MAX(is_report, excluded.is_report)
    `).run(blockerId, blockedId, reason, isReport ? 1 : 0);
  },

  unblockUser(blockerId, blockedId) {
    db.prepare('DELETE FROM BlockedUsers WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, blockedId);
  },

  isBlocked(userA, userB) {
    const row = db.prepare(`
      SELECT 1 FROM BlockedUsers
      WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
      LIMIT 1
    `).get(userA, userB, userB, userA);
    return Boolean(row);
  },

  // --- Call Logs (P2P WebRTC) ---
  createCallLog({ threadId, callerId, calleeId, callType }) {
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO CallLogs (id, thread_id, caller_id, callee_id, call_type, status)
      VALUES (?, ?, ?, ?, ?, 'ringing')
    `).run(id, threadId, callerId, calleeId, callType);
    return db.prepare('SELECT * FROM CallLogs WHERE id = ?').get(id);
  },

  updateCallLog(callId, { status, durationSeconds = 0 }) {
    db.prepare(`
      UPDATE CallLogs
      SET status = ?, duration_seconds = ?, ended_at = datetime('now')
      WHERE id = ?
    `).run(status, Math.max(0, Math.round(durationSeconds || 0)), callId);
    return db.prepare('SELECT * FROM CallLogs WHERE id = ?').get(callId);
  },

  // ==========================================================================
  // 3. AI ENGLISH COACH (Notifications, Sessions, Transcripts, Mistakes, Vocab, Streaks)
  // ==========================================================================
  getNotificationPrefs(userId) {
    ensureNotificationPrefs(userId);
    return db.prepare('SELECT * FROM NotificationPreferences WHERE user_id = ?').get(userId);
  },

  getAllActiveNotificationPrefs() {
    return db.prepare('SELECT * FROM NotificationPreferences WHERE enabled = 1 AND quiet_dnd_enabled = 0').all();
  },

  updateNotificationPrefs(userId, fields = {}) {
    ensureNotificationPrefs(userId);
    const allowed = [
      'enabled', 'active_start_hour', 'active_end_hour', 'quiet_dnd_enabled',
      'max_per_day', 'timezone', 'push_subscription_json', 'last_rotation_index', 'last_sent_at'
    ];
    const updates = [];
    const values = [];
    for (const key of allowed) {
      if (fields[key] !== undefined) {
        updates.push(`${key} = ?`);
        values.push(fields[key]);
      }
    }
    if (updates.length === 0) return this.getNotificationPrefs(userId);
    updates.push(`updated_at = datetime('now')`);
    values.push(userId);
    db.prepare(`UPDATE NotificationPreferences SET ${updates.join(', ')} WHERE user_id = ?`).run(...values);
    return this.getNotificationPrefs(userId);
  },

  createNotificationLog({ userId, type, title, body, payload, deliveryStatus = 'sent' }) {
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO HourlyNotificationLogs (id, user_id, notification_type, title, body, payload_json, delivery_status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, type, title, body, JSON.stringify(payload || {}), deliveryStatus);
    return this.getNotificationLog(id);
  },

  getNotificationLog(id) {
    const row = db.prepare('SELECT * FROM HourlyNotificationLogs WHERE id = ?').get(id);
    if (!row) return null;
    return { ...row, payload: JSON.parse(row.payload_json || '{}') };
  },

  getRecentNotifications(userId, limit = 15) {
    const rows = db.prepare(`
      SELECT * FROM HourlyNotificationLogs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
    `).all(userId, limit);
    return rows.map(r => ({ ...r, payload: JSON.parse(r.payload_json || '{}') }));
  },

  countNotificationsToday(userId) {
    const row = db.prepare(`
      SELECT COUNT(*) as cnt FROM HourlyNotificationLogs
      WHERE user_id = ? AND date(created_at) = date('now')
    `).get(userId);
    return row ? row.cnt : 0;
  },

  markNotificationCompleted(id, userId) {
    db.prepare(`
      UPDATE HourlyNotificationLogs
      SET opened_at = COALESCE(opened_at, datetime('now')), completed_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `).run(id, userId);
    this.recordDailyActivity(userId, { microPromptsCompleted: 1, speakingSeconds: 30 });
    return this.getNotificationLog(id);
  },

  createSession({ userId, mode, scenario }) {
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO Sessions (id, user_id, mode, scenario, status)
      VALUES (?, ?, ?, ?, 'active')
    `).run(id, userId, mode, scenario || null);
    return this.getSession(id);
  },

  getSession(sessionId) {
    const row = db.prepare('SELECT * FROM Sessions WHERE id = ?').get(sessionId);
    if (!row) return null;
    return { ...row, summary: row.summary_json ? JSON.parse(row.summary_json) : null };
  },

  getRecentSessions(userId, limit = 10) {
    const rows = db.prepare(`
      SELECT * FROM Sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT ?
    `).all(userId, limit);
    return rows.map(r => ({ ...r, summary: r.summary_json ? JSON.parse(r.summary_json) : null }));
  },

  completeSession(sessionId, { durationSeconds, grammarScore, fluencyScore, avgWpm, totalFillerWords, summary }) {
    db.prepare(`
      UPDATE Sessions
      SET status = 'completed',
          ended_at = datetime('now'),
          duration_seconds = ?,
          grammar_score = ?,
          fluency_score = ?,
          avg_wpm = ?,
          total_filler_words = ?,
          summary_json = ?
      WHERE id = ?
    `).run(
      Math.max(1, Math.round(durationSeconds || 0)),
      grammarScore ?? null,
      fluencyScore ?? null,
      avgWpm ?? null,
      totalFillerWords ?? 0,
      JSON.stringify(summary || {}),
      sessionId
    );
    const session = this.getSession(sessionId);
    if (session) {
      this.recordDailyActivity(session.user_id, {
        speakingSeconds: Math.max(10, Math.round(durationSeconds || 30)),
        sessionsCompleted: 1
      });
    }
    return session;
  },

  addTranscript({ sessionId, role, content, audioDurationSec = null, wpm = null, fillerWords = null, correction = null }) {
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO Transcripts (id, session_id, role, content, audio_duration_sec, wpm, filler_words_json, correction_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, sessionId, role, content, audioDurationSec, wpm,
      fillerWords ? JSON.stringify(fillerWords) : null,
      correction ? JSON.stringify(correction) : null
    );
    return this.getTranscript(id);
  },

  getTranscript(id) {
    const row = db.prepare('SELECT * FROM Transcripts WHERE id = ?').get(id);
    if (!row) return null;
    return {
      ...row,
      fillerWords: row.filler_words_json ? JSON.parse(row.filler_words_json) : [],
      correction: row.correction_json ? JSON.parse(row.correction_json) : null
    };
  },

  updateTranscriptCorrection(id, { wpm, fillerWords, correction }) {
    db.prepare(`
      UPDATE Transcripts
      SET wpm = COALESCE(?, wpm), filler_words_json = ?, correction_json = ?
      WHERE id = ?
    `).run(wpm ?? null, JSON.stringify(fillerWords || []), JSON.stringify(correction || {}), id);
    return this.getTranscript(id);
  },

  getSessionTranscripts(sessionId) {
    const rows = db.prepare('SELECT * FROM Transcripts WHERE session_id = ? ORDER BY created_at ASC').all(sessionId);
    return rows.map(r => ({
      ...r,
      fillerWords: r.filler_words_json ? JSON.parse(r.filler_words_json) : [],
      correction: r.correction_json ? JSON.parse(r.correction_json) : null
    }));
  },

  logMistake({ userId, sessionId = null, category, originalText, correctedText, betterAlternative = null, quickTip = null }) {
    if (!originalText || !correctedText) return null;
    const normOrig = originalText.trim();
    const normCorr = correctedText.trim();
    if (normOrig.toLowerCase() === normCorr.toLowerCase()) return null;

    const existing = db.prepare(`
      SELECT id FROM MistakeLogs WHERE user_id = ? AND lower(original_text) = lower(?) AND mastered = 0
    `).get(userId, normOrig);

    if (existing) {
      db.prepare(`
        UPDATE MistakeLogs SET occurrences = occurrences + 1, last_seen_at = datetime('now'), quick_tip = COALESCE(?, quick_tip)
        WHERE id = ?
      `).run(quickTip, existing.id);
      return existing.id;
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO MistakeLogs (id, user_id, session_id, category, original_text, corrected_text, better_alternative, quick_tip)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, sessionId, category || 'grammar', normOrig, normCorr, betterAlternative, quickTip);
    return id;
  },

  getActiveMistakes(userId, limit = 30) {
    return db.prepare(`
      SELECT * FROM MistakeLogs WHERE user_id = ? AND mastered = 0
      ORDER BY occurrences DESC, last_seen_at DESC LIMIT ?
    `).all(userId, limit);
  },

  getWeaknessSummary(userId) {
    const categories = db.prepare(`
      SELECT category, COUNT(*) as count, SUM(occurrences) as total_hits
      FROM MistakeLogs WHERE user_id = ? AND mastered = 0
      GROUP BY category ORDER BY total_hits DESC LIMIT 4
    `).all(userId);
    const recent = this.getActiveMistakes(userId, 5);
    return { categories, recent };
  },

  markMistakeMastered(id, userId) {
    db.prepare('UPDATE MistakeLogs SET mastered = 1 WHERE id = ? AND user_id = ?').run(id, userId);
  },

  addVocabulary({ userId, sessionId = null, wordOrPhrase, meaning, exampleSentence, source = 'session' }) {
    if (!wordOrPhrase || !meaning) return null;
    const existing = db.prepare(`
      SELECT id FROM VocabularyBank WHERE user_id = ? AND lower(word_or_phrase) = lower(?)
    `).get(userId, wordOrPhrase.trim());
    if (existing) return existing.id;

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO VocabularyBank (id, user_id, session_id, word_or_phrase, meaning, example_sentence, source)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, sessionId, wordOrPhrase.trim(), meaning.trim(), (exampleSentence || '').trim(), source);
    return id;
  },

  getVocabulary(userId, limit = 40) {
    return db.prepare('SELECT * FROM VocabularyBank WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(userId, limit);
  },

  recordDailyActivity(userId, { speakingSeconds = 0, sessionsCompleted = 0, microPromptsCompleted = 0 }) {
    const user = this.getUser(userId);
    const dateStr = getTodayDateString(user?.timezone || 'Asia/Kolkata');
    db.prepare(`
      INSERT INTO DailyStreaks (user_id, practice_date, speaking_seconds, sessions_completed, micro_prompts_completed)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, practice_date) DO UPDATE SET
        speaking_seconds = speaking_seconds + excluded.speaking_seconds,
        sessions_completed = sessions_completed + excluded.sessions_completed,
        micro_prompts_completed = micro_prompts_completed + excluded.micro_prompts_completed,
        updated_at = datetime('now')
    `).run(userId, dateStr, Math.max(0, Math.round(speakingSeconds)), sessionsCompleted, microPromptsCompleted);
  },

  getStreakStats(userId) {
    const user = this.getUser(userId);
    const todayStr = getTodayDateString(user?.timezone || 'Asia/Kolkata');
    const rows = db.prepare('SELECT * FROM DailyStreaks WHERE user_id = ? ORDER BY practice_date DESC LIMIT 60').all(userId);

    const todayRow = rows.find(r => r.practice_date === todayStr) || {
      speaking_seconds: 0, sessions_completed: 0, micro_prompts_completed: 0
    };

    let streak = 0;
    const dateSet = new Set(rows.map(r => r.practice_date));
    let cursor = new Date(`${todayStr}T12:00:00Z`);
    if (!dateSet.has(todayStr)) cursor.setUTCDate(cursor.getUTCDate() - 1);
    while (dateSet.has(cursor.toISOString().slice(0, 10))) {
      streak += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }

    return {
      currentStreak: streak,
      todayMinutes: Math.round((todayRow.speaking_seconds || 0) / 60),
      todaySeconds: todayRow.speaking_seconds || 0,
      todaySessions: todayRow.sessions_completed || 0,
      todayMicroPrompts: todayRow.micro_prompts_completed || 0,
      dailyGoalMinutes: user?.daily_goal_minutes || 15,
      totalSessions: rows.reduce((s, r) => s + (r.sessions_completed || 0), 0),
      totalMicroPrompts: rows.reduce((s, r) => s + (r.micro_prompts_completed || 0), 0),
      totalMinutes: Math.round(rows.reduce((s, r) => s + (r.speaking_seconds || 0), 0) / 60)
    };
  },

  // ==========================================================================
  // 4. STRUCTURED PRACTICE LESSON MODULES
  // ==========================================================================
  listModulesWithProgress(userId) {
    const modules = db.prepare('SELECT * FROM Modules ORDER BY order_index ASC').all();
    const lessons = db.prepare('SELECT * FROM Lessons ORDER BY order_index ASC').all();
    const progressRows = db.prepare('SELECT * FROM UserLessonProgress WHERE user_id = ?').all(userId);
    const progMap = new Map(progressRows.map(p => [p.lesson_id, p]));

    let totalXp = 0;
    let completedLessons = 0;
    let recommendedLesson = null;
    let previousCompleted = true;

    const resultModules = modules.map(mod => {
      const modLessons = lessons
        .filter(l => l.module_id === mod.id)
        .map((l, idx) => {
          const p = progMap.get(l.id);
          const status = p ? p.status : 'not_started';
          const bestScore = p ? p.best_score : 0;
          const xpEarned = p ? p.xp_earned : 0;
          const currentStage = p ? p.current_stage : 1;

          totalXp += xpEarned;
          if (status === 'completed') completedLessons += 1;

          // Unlock rule: first lesson of every module is unlocked so learners can explore any track,
          // and subsequent lessons unlock sequentially (or if already started/completed)
          const unlocked = idx === 0 || previousCompleted || status !== 'not_started';
          const isRecommended = !recommendedLesson && status !== 'completed' && unlocked;

          const item = {
            ...l,
            status,
            bestScore,
            xpEarned,
            currentStage,
            unlocked,
            isRecommended
          };

          if (isRecommended) {
            recommendedLesson = { ...item, moduleTitle: mod.title, moduleIcon: mod.icon };
          }

          previousCompleted = status === 'completed';
          return item;
        });

      const modCompleted = modLessons.filter(l => l.status === 'completed').length;
      return {
        ...mod,
        completedCount: modCompleted,
        totalCount: modLessons.length,
        lessons: modLessons
      };
    });

    return {
      totalXp,
      completedLessons,
      totalLessons: lessons.length,
      recommendedLesson,
      modules: resultModules
    };
  },

  getLessonDetail(lessonId, userId) {
    const lesson = db.prepare('SELECT * FROM Lessons WHERE id = ?').get(lessonId);
    if (!lesson) return null;
    const module = db.prepare('SELECT * FROM Modules WHERE id = ?').get(lesson.module_id);
    const steps = db.prepare('SELECT * FROM LessonSteps WHERE lesson_id = ? ORDER BY stage_number ASC').all(lessonId);
    const prog = db.prepare('SELECT * FROM UserLessonProgress WHERE user_id = ? AND lesson_id = ?').get(userId, lessonId);

    // Find next lesson in curriculum order
    const allLessons = db.prepare(`
      SELECT l.id, l.title FROM Lessons l
      JOIN Modules m ON l.module_id = m.id
      ORDER BY m.order_index ASC, l.order_index ASC
    `).all();
    const curIdx = allLessons.findIndex(x => x.id === lessonId);
    const nextLesson = curIdx >= 0 && curIdx + 1 < allLessons.length ? allLessons[curIdx + 1] : null;

    return {
      lesson,
      module,
      nextLesson,
      progress: prog
        ? { ...prog, feedback: prog.feedback_json ? JSON.parse(prog.feedback_json) : null }
        : { status: 'not_started', current_stage: 1, best_score: 0, xp_earned: 0, attempts: 0, feedback: null },
      steps: steps.map(s => ({
        ...s,
        content: JSON.parse(s.content_json || '{}')
      }))
    };
  },

  saveLessonStageProgress(userId, lessonId, currentStage) {
    const stage = Math.min(4, Math.max(1, Number(currentStage) || 1));
    db.prepare(`
      INSERT INTO UserLessonProgress (user_id, lesson_id, status, current_stage)
      VALUES (?, ?, 'in_progress', ?)
      ON CONFLICT(user_id, lesson_id) DO UPDATE SET
        status = CASE WHEN status = 'completed' THEN 'completed' ELSE 'in_progress' END,
        current_stage = MAX(current_stage, excluded.current_stage),
        updated_at = datetime('now')
    `).run(userId, lessonId, stage);
  },

  completeLessonProgress(userId, lessonId, { score = 85, feedback = {} }) {
    const lesson = db.prepare('SELECT xp_reward FROM Lessons WHERE id = ?').get(lessonId);
    const xpReward = lesson ? lesson.xp_reward : 50;
    const cleanScore = Math.min(100, Math.max(0, Math.round(Number(score) || 85)));

    db.prepare(`
      INSERT INTO UserLessonProgress (user_id, lesson_id, status, current_stage, best_score, xp_earned, attempts, feedback_json, completed_at)
      VALUES (?, ?, 'completed', 4, ?, ?, 1, ?, datetime('now'))
      ON CONFLICT(user_id, lesson_id) DO UPDATE SET
        status = 'completed',
        current_stage = 4,
        best_score = MAX(best_score, excluded.best_score),
        xp_earned = MAX(xp_earned, excluded.xp_earned),
        attempts = attempts + 1,
        feedback_json = excluded.feedback_json,
        completed_at = datetime('now'),
        updated_at = datetime('now')
    `).run(userId, lessonId, cleanScore, xpReward, JSON.stringify(feedback || {}));

    this.recordDailyActivity(userId, { speakingSeconds: 180, sessionsCompleted: 1 });
    return { xpEarned: xpReward, score: cleanScore };
  },

  // ==========================================================================
  // 5. ZERO-LEVEL BEGINNER SPEAKING & CONFIDENCE MODULE
  // ==========================================================================
  getBeginnerOverview(userId) {
    const wordBlocks = db.prepare('SELECT * FROM WordBlocks ORDER BY order_index ASC').all().map(r => ({
      ...r,
      jumbled_tiles: JSON.parse(r.jumbled_tiles_json || '[]')
    }));
    const survivalWords = db.prepare('SELECT * FROM DailySurvivalWords ORDER BY day_number ASC, order_index ASC').all();
    const sentenceFrames = db.prepare('SELECT * FROM SentenceFrames ORDER BY order_index ASC').all().map(r => ({
      ...r,
      options: JSON.parse(r.options_json || '[]')
    }));
    const syllables = db.prepare('SELECT * FROM SyllableItems ORDER BY order_index ASC').all().map(r => ({
      ...r,
      syllables: JSON.parse(r.syllables_json || '[]')
    }));

    const progressRows = db.prepare('SELECT * FROM BeginnerProgress WHERE user_id = ?').all(userId);
    const doneSet = new Set(progressRows.map(p => `${p.activity_type}:${p.item_id}`));

    const counts = {
      word_blocks: { done: wordBlocks.filter(x => doneSet.has(`word_blocks:${x.id}`)).length, total: wordBlocks.length },
      survival_words: { done: survivalWords.filter(x => doneSet.has(`survival_words:${x.id}`)).length, total: survivalWords.length },
      sentence_frames: { done: sentenceFrames.filter(x => doneSet.has(`sentence_frames:${x.id}`)).length, total: sentenceFrames.length },
      syllables: { done: syllables.filter(x => doneSet.has(`syllables:${x.id}`)).length, total: syllables.length },
      ai_companion: { done: progressRows.filter(p => p.activity_type === 'ai_companion').length, total: 5 }
    };

    const totalDone = counts.word_blocks.done + counts.survival_words.done + counts.sentence_frames.done + counts.syllables.done + Math.min(5, counts.ai_companion.done);
    const totalAll = counts.word_blocks.total + counts.survival_words.total + counts.sentence_frames.total + counts.syllables.total + 5;

    return {
      progressPercent: totalAll ? Math.round((totalDone / totalAll) * 100) : 0,
      counts,
      completedKeys: Array.from(doneSet),
      wordBlocks,
      survivalWords,
      sentenceFrames,
      syllables
    };
  },

  recordBeginnerProgress(userId, { activityType, itemId, score = 88 }) {
    db.prepare(`
      INSERT INTO BeginnerProgress (user_id, activity_type, item_id, completed, best_score, attempts)
      VALUES (?, ?, ?, 1, ?, 1)
      ON CONFLICT(user_id, activity_type, item_id) DO UPDATE SET
        completed = 1,
        best_score = MAX(best_score, excluded.best_score),
        attempts = attempts + 1,
        updated_at = datetime('now')
    `).run(userId, activityType, itemId, Math.min(100, Math.max(0, Math.round(Number(score) || 88))));
    this.recordDailyActivity(userId, { speakingSeconds: 25, microPromptsCompleted: 1 });
  },

  // --- Self-Learning 4-Year .NET Developer AI Interview ---
  recordDotnetInterviewAttempt(userId, {
    topic,
    subtopic,
    difficulty = 'senior',
    question,
    userAnswer = '',
    techScore = 0,
    commScore = 0,
    overallScore = 0,
    verdict = 'Borderline',
    missingConcepts = [],
    idealAnswer = '',
    codeSnippet = ''
  }) {
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO DotnetInterviewHistory (
        id, user_id, topic, subtopic, difficulty, question, user_answer,
        tech_score, comm_score, overall_score, verdict, missing_concepts_json, ideal_answer, code_snippet, is_bookmarked
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      id,
      userId,
      String(topic || 'ASP.NET Core MVC'),
      String(subtopic || 'general').toLowerCase().slice(0, 100),
      String(difficulty || 'intermediate'),
      String(question || ''),
      String(userAnswer || ''),
      Math.min(100, Math.max(0, Math.round(Number(techScore) || 0))),
      Math.min(100, Math.max(0, Math.round(Number(commScore) || 0))),
      Math.min(100, Math.max(0, Math.round(Number(overallScore) || 0))),
      String(verdict || 'Borderline'),
      JSON.stringify(Array.isArray(missingConcepts) ? missingConcepts : []),
      String(idealAnswer || ''),
      String(codeSnippet || '')
    );
    this.recordDailyActivity(userId, { speakingSeconds: 45, microPromptsCompleted: 1 });
    return id;
  },

  getDotnetInterviewHistory(userId, limit = 120) {
    return db.prepare(`
      SELECT id, topic, subtopic, difficulty, question, user_answer,
             tech_score, comm_score, overall_score, verdict, missing_concepts_json,
             ideal_answer, code_snippet, is_bookmarked, created_at
      FROM DotnetInterviewHistory
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `).all(userId, limit);
  },

  toggleDotnetInterviewBookmark(userId, attemptId) {
    const row = db.prepare('SELECT id, is_bookmarked FROM DotnetInterviewHistory WHERE id = ? AND user_id = ?').get(attemptId, userId);
    if (!row) return null;
    const nextVal = row.is_bookmarked ? 0 : 1;
    db.prepare('UPDATE DotnetInterviewHistory SET is_bookmarked = ? WHERE id = ? AND user_id = ?').run(nextVal, attemptId, userId);
    return { id: attemptId, isBookmarked: Boolean(nextVal) };
  },

  getDotnetRevisionBank(userId, filter = 'all', limit = 80) {
    const rows = this.getDotnetInterviewHistory(userId, limit);
    const mapped = rows.map(r => {
      let missingConcepts = [];
      try { missingConcepts = JSON.parse(r.missing_concepts_json || '[]'); } catch {}
      return {
        id: r.id,
        topic: r.topic,
        subtopic: r.subtopic,
        difficulty: r.difficulty,
        question: r.question,
        codeSnippet: r.code_snippet || '',
        userAnswer: r.user_answer || '',
        techScore: Number(r.tech_score) || 0,
        commScore: Number(r.comm_score) || 0,
        overallScore: Number(r.overall_score) || 0,
        verdict: r.verdict || '',
        missingConcepts,
        idealAnswer: r.ideal_answer || '',
        isBookmarked: Boolean(r.is_bookmarked),
        createdAt: r.created_at
      };
    });
    if (filter === 'weak') return mapped.filter(r => r.techScore < 75 || r.overallScore < 75);
    if (filter === 'bookmarked') return mapped.filter(r => r.isBookmarked);
    return mapped;
  },

  getDotnetInterviewStats(userId) {
    const rows = this.getDotnetInterviewHistory(userId, 200);
    const total = rows.length;
    const avgTech = total ? Math.round(rows.reduce((s, r) => s + (Number(r.tech_score) || 0), 0) / total) : 0;
    const avgComm = total ? Math.round(rows.reduce((s, r) => s + (Number(r.comm_score) || 0), 0) / total) : 0;
    const avgOverall = total ? Math.round(rows.reduce((s, r) => s + (Number(r.overall_score) || 0), 0) / total) : 0;

    const byTopic = new Map();
    for (const r of rows) {
      const entry = byTopic.get(r.topic) || { topic: r.topic, count: 0, sumTech: 0, sumOverall: 0 };
      entry.count += 1;
      entry.sumTech += Number(r.tech_score) || 0;
      entry.sumOverall += Number(r.overall_score) || 0;
      byTopic.set(r.topic, entry);
    }

    const topicBreakdown = Array.from(byTopic.values()).map(t => ({
      topic: t.topic,
      count: t.count,
      avgTech: Math.round(t.sumTech / t.count),
      avgOverall: Math.round(t.sumOverall / t.count)
    })).sort((a, b) => a.avgTech - b.avgTech);

    const weakTopics = topicBreakdown.filter(t => t.avgTech < 72).map(t => t.topic);
    const strongTopics = topicBreakdown.filter(t => t.avgTech >= 80).map(t => t.topic);

    return {
      totalAsked: total,
      avgTech,
      avgComm,
      avgOverall,
      weakTopics,
      strongTopics,
      topicBreakdown
    };
  },

  clearDotnetInterviewHistory(userId) {
    db.prepare('DELETE FROM DotnetInterviewHistory WHERE user_id = ?').run(userId);
    return { cleared: true };
  }
};

// Automatically sync to Firebase Cloud whenever any write method on repo is called
const WRITE_METHODS = new Set([
  'createOrVerifyPhoneUser', 'createOrVerifyGoogleUser', 'updateUser', 'getOrCreateThread', 'toggleMuteThread',
  'addChatMessage', 'markThreadRead', 'markMessageDelivered', 'toggleMessageReaction',
  'deleteMessage', 'blockUser', 'unblockUser', 'banUser', 'unbanUser', 'deleteUserAccount', 'createCallLog', 'updateCallLog',
  'updateNotificationPrefs', 'createNotificationLog', 'markNotificationCompleted',
  'createSession', 'completeSession', 'addTranscript', 'updateTranscriptCorrection',
  'logMistake', 'markMistakeMastered', 'addVocabulary', 'recordDailyActivity',
  'saveLessonStageProgress', 'completeLessonProgress', 'recordBeginnerProgress',
  'recordDotnetInterviewAttempt', 'toggleDotnetInterviewBookmark', 'clearDotnetInterviewHistory'
]);

const syncedRepo = new Proxy(repo, {
  get(target, prop, receiver) {
    const val = Reflect.get(target, prop, receiver);
    if (typeof val === 'function' && WRITE_METHODS.has(String(prop))) {
      return function (...args) {
        const res = val.apply(target, args);
        scheduleCloudBackup(db);
        return res;
      };
    }
    return val;
  }
});

module.exports = { db, repo: syncedRepo, DATA_DIR, UPLOADS_DIR, restoreFromCloud, backupToCloudNow };
