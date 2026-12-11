-- ============================================================================
-- SpeakUp AI — Complete Production Database Schema (SQLite)
-- AI Voice Coach + Mobile OTP Auth + Verified Members Chat + P2P WebRTC Calls
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. Users (Verified Members — phone_e164 is strictly private, never exposed to other members)
CREATE TABLE IF NOT EXISTS Users (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT UNIQUE,                         -- Private! Never returned in public member queries
  is_verified INTEGER NOT NULL DEFAULT 0,         -- 1 after OTP verification
  name TEXT NOT NULL DEFAULT 'Learner',           -- Public display name
  avatar_url TEXT,                                -- Profile photo URL or emoji/data URI
  bio TEXT NOT NULL DEFAULT 'Practicing spoken English daily!',
  english_level TEXT NOT NULL DEFAULT 'beginner', -- beginner | intermediate | advanced
  native_language TEXT NOT NULL DEFAULT 'Hindi/Hinglish',
  preferred_accent TEXT NOT NULL DEFAULT 'US',    -- US | UK | Neutral
  speaking_speed REAL NOT NULL DEFAULT 1.0,       -- 0.75 | 1.0 | 1.25
  voice_id TEXT NOT NULL DEFAULT 'nova',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  daily_goal_minutes INTEGER NOT NULL DEFAULT 15,
  is_online INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  auth_token TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. OtpVerifications (5-min expiry, cooldown, brute-force attempt tracking)
CREATE TABLE IF NOT EXISTS OtpVerifications (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  resend_available_at TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 3. ChatThreads (1-on-1 verified member conversations)
CREATE TABLE IF NOT EXISTS ChatThreads (
  id TEXT PRIMARY KEY,
  user_a_id TEXT NOT NULL,
  user_b_id TEXT NOT NULL,
  muted_by_a INTEGER NOT NULL DEFAULT 0,
  muted_by_b INTEGER NOT NULL DEFAULT 0,
  last_message_preview TEXT,
  last_message_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_a_id, user_b_id),
  FOREIGN KEY (user_a_id) REFERENCES Users(id) ON DELETE CASCADE,
  FOREIGN KEY (user_b_id) REFERENCES Users(id) ON DELETE CASCADE
);

-- 4. ChatMessages (WhatsApp-style text, media, call_event, quoted replies, ticks, reactions)
CREATE TABLE IF NOT EXISTS ChatMessages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text',      -- text | image | call_event
  content TEXT,
  reply_to_id TEXT,
  reactions_json TEXT NOT NULL DEFAULT '{}',      -- {"userId": "❤️"}
  status TEXT NOT NULL DEFAULT 'sent',            -- sent | delivered | read
  deleted_for_everyone INTEGER NOT NULL DEFAULT 0,
  deleted_for_users_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (thread_id) REFERENCES ChatThreads(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES Users(id) ON DELETE CASCADE
);

-- 5. MediaAttachments (Compressed photos shared in chat)
CREATE TABLE IF NOT EXISTS MediaAttachments (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  uploader_id TEXT NOT NULL,
  file_url TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  caption TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (message_id) REFERENCES ChatMessages(id) ON DELETE CASCADE,
  FOREIGN KEY (uploader_id) REFERENCES Users(id) ON DELETE CASCADE
);

-- 6. CallLogs (Free P2P WebRTC Audio & Video call history)
CREATE TABLE IF NOT EXISTS CallLogs (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  caller_id TEXT NOT NULL,
  callee_id TEXT NOT NULL,
  call_type TEXT NOT NULL,                        -- audio | video
  status TEXT NOT NULL DEFAULT 'ringing',         -- ringing | answered | missed | declined | busy | ended
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  FOREIGN KEY (thread_id) REFERENCES ChatThreads(id) ON DELETE CASCADE,
  FOREIGN KEY (caller_id) REFERENCES Users(id) ON DELETE CASCADE,
  FOREIGN KEY (callee_id) REFERENCES Users(id) ON DELETE CASCADE
);

-- 7. BlockedUsers (Block & Report safety controls)
CREATE TABLE IF NOT EXISTS BlockedUsers (
  blocker_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  reason TEXT,
  is_report INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id),
  FOREIGN KEY (blocker_id) REFERENCES Users(id) ON DELETE CASCADE,
  FOREIGN KEY (blocked_id) REFERENCES Users(id) ON DELETE CASCADE
);

-- ============================================================================
-- AI English Coach Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS NotificationPreferences (
  user_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  active_start_hour INTEGER NOT NULL DEFAULT 9,
  active_end_hour INTEGER NOT NULL DEFAULT 22,
  quiet_dnd_enabled INTEGER NOT NULL DEFAULT 0,
  max_per_day INTEGER NOT NULL DEFAULT 10,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  push_subscription_json TEXT,
  last_rotation_index INTEGER NOT NULL DEFAULT 0,
  last_sent_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS HourlyNotificationLogs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'sent',
  opened_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  scenario TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  grammar_score INTEGER,
  fluency_score INTEGER,
  avg_wpm INTEGER,
  total_filler_words INTEGER NOT NULL DEFAULT 0,
  summary_json TEXT,
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Transcripts (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  audio_duration_sec REAL,
  wpm INTEGER,
  filler_words_json TEXT,
  correction_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES Sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS MistakeLogs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT,
  category TEXT NOT NULL,
  original_text TEXT NOT NULL,
  corrected_text TEXT NOT NULL,
  better_alternative TEXT,
  quick_tip TEXT,
  occurrences INTEGER NOT NULL DEFAULT 1,
  mastered INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id) REFERENCES Sessions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS VocabularyBank (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT,
  word_or_phrase TEXT NOT NULL,
  meaning TEXT NOT NULL,
  example_sentence TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'session',
  mastered INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id) REFERENCES Sessions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS DailyStreaks (
  user_id TEXT NOT NULL,
  practice_date TEXT NOT NULL,
  speaking_seconds INTEGER NOT NULL DEFAULT 0,
  sessions_completed INTEGER NOT NULL DEFAULT 0,
  micro_prompts_completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, practice_date),
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_otp_phone ON OtpVerifications(phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_threads_users ON ChatThreads(user_a_id, user_b_id);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON ChatMessages(thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_media_msg ON MediaAttachments(message_id);
CREATE INDEX IF NOT EXISTS idx_calls_thread ON CallLogs(thread_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON Sessions(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_transcripts_session ON Transcripts(session_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_mistakes_user_active ON MistakeLogs(user_id, mastered, occurrences DESC);

-- ============================================================================
-- Structured Practice Lesson Module Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS Modules (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  order_index INTEGER NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '📚',
  color TEXT NOT NULL DEFAULT '#4f46e5',
  difficulty TEXT NOT NULL DEFAULT 'beginner'
);

CREATE TABLE IF NOT EXISTS Lessons (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL,
  order_index INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 6,
  difficulty TEXT NOT NULL DEFAULT 'beginner',
  xp_reward INTEGER NOT NULL DEFAULT 50,
  FOREIGN KEY (module_id) REFERENCES Modules(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS LessonSteps (
  id TEXT PRIMARY KEY,
  lesson_id TEXT NOT NULL,
  stage_number INTEGER NOT NULL,                  -- 1 | 2 | 3 | 4
  stage_type TEXT NOT NULL,                       -- learn_phrases | listen_repeat | complete_speak | mini_conversation
  title TEXT NOT NULL,
  content_json TEXT NOT NULL,
  FOREIGN KEY (lesson_id) REFERENCES Lessons(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS UserLessonProgress (
  user_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_started',     -- not_started | in_progress | completed
  current_stage INTEGER NOT NULL DEFAULT 1,       -- 1..4
  best_score INTEGER NOT NULL DEFAULT 0,          -- 0..100
  xp_earned INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  feedback_json TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, lesson_id),
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE,
  FOREIGN KEY (lesson_id) REFERENCES Lessons(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_lessons_module ON Lessons(module_id, order_index ASC);
CREATE INDEX IF NOT EXISTS idx_steps_lesson ON LessonSteps(lesson_id, stage_number ASC);
CREATE INDEX IF NOT EXISTS idx_user_lesson_prog ON UserLessonProgress(user_id, status);

-- ============================================================================
-- Zero-Level Beginner Speaking & Confidence Module Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS WordBlocks (
  id TEXT PRIMARY KEY,
  order_index INTEGER NOT NULL,
  native_prompt TEXT NOT NULL,                    -- Hindi / Hinglish prompt
  target_sentence TEXT NOT NULL,                  -- Correct English sentence
  jumbled_tiles_json TEXT NOT NULL,               -- JSON array of jumbled English words
  encouragement TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS DailySurvivalWords (
  id TEXT PRIMARY KEY,
  day_number INTEGER NOT NULL DEFAULT 1,
  order_index INTEGER NOT NULL,
  word TEXT NOT NULL,
  native_meaning TEXT NOT NULL,
  phonetic_hint TEXT NOT NULL,
  example_phrase TEXT NOT NULL,                   -- Short 2-3 word phrase
  example_meaning TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS SentenceFrames (
  id TEXT PRIMARY KEY,
  order_index INTEGER NOT NULL,
  frame_prefix TEXT NOT NULL,                     -- e.g. "I want to"
  frame_suffix TEXT NOT NULL DEFAULT '',          -- e.g. "?"
  native_hint TEXT NOT NULL,
  options_json TEXT NOT NULL                      -- JSON array of { text, meaning }
);

CREATE TABLE IF NOT EXISTS SyllableItems (
  id TEXT PRIMARY KEY,
  order_index INTEGER NOT NULL,
  word TEXT NOT NULL,
  syllables_json TEXT NOT NULL,                   -- JSON array e.g. ["to", "MOR", "row"]
  native_meaning TEXT NOT NULL,
  pronunciation_tip TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS BeginnerProgress (
  user_id TEXT NOT NULL,
  activity_type TEXT NOT NULL,                    -- word_blocks | survival_words | sentence_frames | syllables | ai_companion
  item_id TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 1,
  best_score INTEGER NOT NULL DEFAULT 85,
  attempts INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, activity_type, item_id),
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_beginner_prog_user ON BeginnerProgress(user_id, activity_type);

-- ============================================================================
-- Self-Learning 4-Year .NET Developer AI Interview Memory
-- ============================================================================

CREATE TABLE IF NOT EXISTS DotnetInterviewHistory (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  subtopic TEXT NOT NULL,
  difficulty TEXT NOT NULL DEFAULT 'senior',      -- mid | senior | architect
  question TEXT NOT NULL,
  user_answer TEXT,
  tech_score INTEGER DEFAULT 0,
  comm_score INTEGER DEFAULT 0,
  overall_score INTEGER DEFAULT 0,
  verdict TEXT,
  missing_concepts_json TEXT,
  ideal_answer TEXT,
  code_snippet TEXT DEFAULT '',
  is_bookmarked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_dotnet_interview_user ON DotnetInterviewHistory(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dotnet_interview_topic ON DotnetInterviewHistory(user_id, topic);
