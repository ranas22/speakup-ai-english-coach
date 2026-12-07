/**
 * Permanent Cloud Persistence Sync (Firebase Realtime Database)
 * Solves Render Free Tier ephemeral disk resets so Users, Chat History,
 * Call Logs, Lesson Progress, Beginner Progress & Streaks persist forever!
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
  'BeginnerProgress'
];

let backupTimer = null;
let isSyncing = false;
let pendingResync = false;

const DEFAULT_FIREBASE_DB_URL = 'https://english-ai-a57e2-default-rtdb.firebaseio.com';

function getDbBaseUrl() {
  const url = (process.env.FIREBASE_DB_URL || DEFAULT_FIREBASE_DB_URL).trim().replace(/\/+$/, '');
  return url || null;
}

async function restoreFromCloud(db) {
  const baseUrl = getDbBaseUrl();
  if (!baseUrl) {
    console.log('[CloudSync] FIREBASE_DB_URL not set; running with local SQLite only.');
    return false;
  }

  try {
    const res = await fetch(`${baseUrl}/speakup_backup.json`);
    if (!res.ok) {
      console.warn(`[CloudSync] Restore fetch returned HTTP ${res.status}`);
      return false;
    }
    const snapshot = await res.json();
    if (!snapshot || typeof snapshot !== 'object') {
      console.log('[CloudSync] Cloud backup is empty (fresh start).');
      return true;
    }

    db.exec('PRAGMA foreign_keys = OFF;');
    let totalRows = 0;

    for (const table of SYNC_TABLES) {
      const rows = snapshot[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;

      const cols = Object.keys(rows[0]);
      if (!cols.length) continue;

      const placeholders = cols.map(() => '?').join(', ');
      const stmt = db.prepare(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`);

      for (const row of rows) {
        const vals = cols.map(c => (row[c] === undefined ? null : row[c]));
        try {
          stmt.run(...vals);
          totalRows += 1;
        } catch {}
      }
    }

    db.exec('PRAGMA foreign_keys = ON;');
    console.log(`[CloudSync] Restored ${totalRows} rows across ${SYNC_TABLES.length} tables from Firebase Cloud!`);
    return true;
  } catch (err) {
    console.error('[CloudSync] Restore failed:', err.message);
    return false;
  }
}

async function backupToCloudNow(db) {
  const baseUrl = getDbBaseUrl();
  if (!baseUrl) return;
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

    const res = await fetch(`${baseUrl}/speakup_backup.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot)
    });
    if (!res.ok) {
      console.warn(`[CloudSync] Backup PUT returned HTTP ${res.status}`);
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
  if (!getDbBaseUrl()) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    backupToCloudNow(db);
  }, 1800);
}

module.exports = {
  restoreFromCloud,
  backupToCloudNow,
  scheduleCloudBackup
};
