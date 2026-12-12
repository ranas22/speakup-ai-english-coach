/**
 * Permanent Cloud Persistence Sync (Firebase Realtime Database)
 * - Cold-start safety guard: NEVER overwrites cloud until restore completes!
 * - Append-only per-ID chat backup (/speakup_chats) so recent chats & messages NEVER get wiped!
 * - Automatically strips removed dummy accounts on restore.
 */

const SYNC_TABLES = [
  'Users',
  'NotificationPreferences',
  'ChatThreads',
  'ChatMessages',
  'MediaAttachments',
  'CallLogs',
  'BlockedUsers',
  'Sessions',
  'Transcripts',
  'MistakeLogs',
  'VocabularyBank',
  'DailyStreaks',
  'UserLessonProgress',
  'BeginnerProgress',
  'DotnetInterviewHistory'
];

const DUMMY_IDS = new Set(['member-priya', 'member-rohan', 'member-ananya']);
const TEST_PHONES = new Set(['+919876500111', '+919876500112', '+919876500119', '+919876500120']);
const DEFAULT_FIREBASE_DB_URL = 'https://english-ai-a57e2-default-rtdb.firebaseio.com';

let backupTimer = null;
let isSyncing = false;
let pendingResync = false;
let hasRestoredSafely = false;

function getDbBaseUrl() {
  const url = (process.env.FIREBASE_DB_URL || DEFAULT_FIREBASE_DB_URL).trim().replace(/\/+$/, '');
  return url || null;
}

function upsertRows(db, table, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  let inserted = 0;
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    // Skip removed dummy/test accounts & their threads/messages
    if (table === 'Users' && (DUMMY_IDS.has(row.id) || TEST_PHONES.has(row.phone_e164))) continue;
    if (table === 'ChatThreads' && (DUMMY_IDS.has(row.user_a_id) || DUMMY_IDS.has(row.user_b_id))) continue;
    if (table === 'ChatMessages' && DUMMY_IDS.has(row.sender_id)) continue;

    const cols = Object.keys(row);
    if (!cols.length) continue;
    const placeholders = cols.map(() => '?').join(', ');
    try {
      const stmt = db.prepare(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`);
      stmt.run(...cols.map(c => (row[c] === undefined ? null : row[c])));
      inserted += 1;
    } catch {}
  }
  return inserted;
}

async function restoreFromCloud(db) {
  const baseUrl = getDbBaseUrl();
  if (!baseUrl) {
    hasRestoredSafely = true;
    return false;
  }

  try {
    db.exec('PRAGMA foreign_keys = OFF;');
    let totalRows = 0;

    // 1. Restore main snapshot
    const res = await fetch(`${baseUrl}/speakup_backup.json`);
    if (res.ok) {
      const snapshot = await res.json();
      if (snapshot && typeof snapshot === 'object') {
        for (const table of SYNC_TABLES) {
          totalRows += upsertRows(db, table, snapshot[table]);
        }
      }
    }

    // 2. Merge append-only chat archive (/speakup_chats) so recent chats & messages NEVER disappear
    try {
      const chatRes = await fetch(`${baseUrl}/speakup_chats.json`);
      if (chatRes.ok) {
        const archive = await chatRes.json();
        if (archive && typeof archive === 'object') {
          if (archive.threads) totalRows += upsertRows(db, 'ChatThreads', Object.values(archive.threads));
          if (archive.messages) totalRows += upsertRows(db, 'ChatMessages', Object.values(archive.messages));
          if (archive.media) totalRows += upsertRows(db, 'MediaAttachments', Object.values(archive.media));
        }
      }
    } catch {}

    // Ensure dummy & test members stay purged
    for (const id of DUMMY_IDS) {
      db.prepare('DELETE FROM ChatMessages WHERE sender_id = ?').run(id);
      db.prepare('DELETE FROM ChatThreads WHERE user_a_id = ? OR user_b_id = ?').run(id, id);
      db.prepare('DELETE FROM Users WHERE id = ?').run(id);
    }
    for (const ph of TEST_PHONES) {
      db.prepare('DELETE FROM Users WHERE phone_e164 = ?').run(ph);
    }

    db.exec('PRAGMA foreign_keys = ON;');
    hasRestoredSafely = true;
    console.log(`[CloudSync] Restored ${totalRows} rows safely from Firebase Cloud (dummy members purged)!`);
    return true;
  } catch (err) {
    console.error('[CloudSync] Restore failed (blocking overwrite to protect cloud data):', err.message);
    return false;
  }
}

async function backupToCloudNow(db) {
  const baseUrl = getDbBaseUrl();
  if (!baseUrl || !hasRestoredSafely) return; // Never overwrite cloud if restore didn't succeed!
  if (isSyncing) {
    pendingResync = true;
    return;
  }
  isSyncing = true;
  try {
    const snapshot = { updatedAt: new Date().toISOString() };
    for (const table of SYNC_TABLES) {
      try {
        snapshot[table] = db.prepare(`SELECT * FROM ${table}`).all();
      } catch {
        snapshot[table] = [];
      }
    }

    // 1. Update main snapshot
    await fetch(`${baseUrl}/speakup_backup.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot)
    });

    // 2. Non-destructive PATCH of all threads & messages into append-only archive
    const threadsPatch = {};
    for (const t of snapshot.ChatThreads || []) threadsPatch[t.id] = t;
    const msgsPatch = {};
    for (const m of snapshot.ChatMessages || []) msgsPatch[m.id] = m;
    const mediaPatch = {};
    for (const a of snapshot.MediaAttachments || []) mediaPatch[a.id] = a;

    if (Object.keys(threadsPatch).length) {
      await fetch(`${baseUrl}/speakup_chats/threads.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(threadsPatch)
      });
    }
    if (Object.keys(msgsPatch).length) {
      await fetch(`${baseUrl}/speakup_chats/messages.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msgsPatch)
      });
    }
    if (Object.keys(mediaPatch).length) {
      await fetch(`${baseUrl}/speakup_chats/media.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mediaPatch)
      });
    }
  } catch (err) {
    console.warn('[CloudSync] Backup error:', err.message);
  } finally {
    isSyncing = false;
    if (pendingResync) {
      pendingResync = false;
      backupToCloudNow(db);
    }
  }
}

function scheduleCloudBackup(db) {
  if (!getDbBaseUrl() || !hasRestoredSafely) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    backupToCloudNow(db);
  }, 1500);
}

async function purgeUserFromCloudChats(threadIds = [], messageIds = []) {
  const baseUrl = getDbBaseUrl();
  if (!baseUrl) return;
  try {
    for (const tid of threadIds) {
      await fetch(`${baseUrl}/speakup_chats/threads/${encodeURIComponent(tid)}.json`, { method: 'DELETE' }).catch(() => {});
    }
    for (const mid of messageIds) {
      await fetch(`${baseUrl}/speakup_chats/messages/${encodeURIComponent(mid)}.json`, { method: 'DELETE' }).catch(() => {});
    }
  } catch {}
}

module.exports = {
  restoreFromCloud,
  backupToCloudNow,
  scheduleCloudBackup,
  purgeUserFromCloudChats
};
