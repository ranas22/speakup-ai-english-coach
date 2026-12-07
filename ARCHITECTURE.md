# SpeakUp AI — System Architecture & Data Flow

## 1. High-Level Architecture

```
┌────────────────────────────────────────────────────────────────────────────┐
│                        Browser / Mobile Web Client                         │
│  ┌──────────────────────┐  ┌─────────────────────┐  ┌───────────────────┐  │
│  │ VoiceAudioEngine     │  │ Dual-Layer Call UI  │  │ Service Worker    │  │
│  │ • Web Audio VAD      │  │ • Live Transcript   │  │ • Web Push Alerts │  │
│  │ • Barge-In Detector  │  │ • Async Grammar Card│  │ • Deep-Link Router│  │
│  │ • Waveform Canvas    │  │ • Hint Drawer       │  │   /?action=micro  │  │
│  └──────────┬───────────┘  └──────────┬──────────┘  └─────────┬─────────┘  │
└─────────────┼─────────────────────────┼───────────────────────┼────────────┘
              │ HTTP / FormData / WebRTC│                       │ Web Push
┌─────────────▼─────────────────────────▼───────────────────────▼────────────┐
│                     Node.js / Express Modular Backend                      │
│                                                                            │
│  ┌─────────────────────┐  ┌──────────────────────┐  ┌───────────────────┐  │
│  │ Voice Service       │  │ Async Grammar Service│  │ Hourly Scheduler  │  │
│  │ • Whisper-1 STT     │  │ • Filler/WPM Tracker │  │ • 5-min Tick Loop │  │
│  │ • GPT-4o-mini Coach │  │ • Inline Corrections │  │ • Quiet Hours/DND │  │
│  │ • OpenAI TTS-1      │  │ • Weakness Memory    │  │ • 4-Type Rotation │  │
│  │ • Realtime WebRTC   │  │ • Vocab Extractor    │  │ • VAPID Web Push  │  │
│  └──────────┬──────────┘  └──────────┬───────────┘  └─────────┬─────────┘  │
│             └────────────────────────┼────────────────────────┘            │
│                                      ▼                                     │
│             ┌─────────────────────────────────────────────────┐            │
│             │         SQLite Persistence (node:sqlite)        │            │
│             │  Users | NotificationPreferences | Sessions |   │            │
│             │  HourlyNotificationLogs | Transcripts |         │            │
│             │  MistakeLogs | VocabularyBank | DailyStreaks    │            │
│             └─────────────────────────────────────────────────┘            │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Core Data Flows

### A. Low-Latency Voice Turn + Barge-In + Async Grammar Correction
1. **Capture & Barge-In (`public/js/audioEngine.js`):**
   - `VoiceAudioEngine` continuously computes RMS mic energy via Web Audio API `AnalyserNode`.
   - If the AI coach is speaking (`isAiSpeaking === true`) and the user's voice exceeds threshold for ~150ms, playback is **immediately halted** (`stopAiPlayback()`) and recording starts automatically.
   - In Auto-VAD mode, 1.5s of trailing silence automatically finalizes and uploads the audio blob.
2. **Fast Conversational Path (`POST /api/sessions/:id/voice-turn`):**
   - `Whisper-1` transcribes speech verbatim (preserving Hinglish & filler words).
   - `GPT-4o-mini` generates a 2–3 sentence encouraging reply ending with an open-ended hook + 3 contextual reply hints, using the user's **Personalized Weakness Memory** from `MistakeLogs`.
   - `TTS-1` synthesizes natural MP3 speech at the user's selected accent (`US` / `UK` / `Neutral`) and speed (`0.75x` / `1.0x` / `1.25x`).
   - Client immediately renders the transcript and plays audio.
3. **Non-Blocking Async Grammar Path (`POST /api/sessions/:id/analyze-turn`):**
   - Fired in parallel right after step 2 returns so it **never adds latency to voice playback**.
   - Returns either a **"✓ Natural & Correct"** badge or `correctedSentence`, `betterAlternative`, `quickTip`, `mistakeCategory`, `wpm`, and `fillerWords`.
   - Persists recurring mistakes to `MistakeLogs` and vocabulary upgrades to `VocabularyBank`.
4. **Optional Ultra-Low-Latency WebRTC (`POST /api/realtime/session`):**
   - Issues an ephemeral OpenAI Realtime API session token for direct Speech-to-Speech WebRTC streaming with server-side VAD.

### B. Hourly Smart Notification & Micro-Practice Engine
1. **Background Worker (`src/services/notificationService.js`):**
   - Runs every 5 minutes checking `NotificationPreferences` for all active users.
   - Enforces **quiet hours** (`active_start_hour`..`active_end_hour` in user timezone), **Do-Not-Disturb**, **max_per_day fatigue cap**, and **55-minute minimum spacing**.
2. **4-Type Content Rotation:**
   - `speaking_prompt` → `mistake_fix` (pulls from `MistakeLogs`) → `word_of_hour` → `mini_quiz`.
3. **Push Delivery & One-Tap Deep Linking:**
   - Sends VAPID-signed Web Push payload to browser Service Worker (`public/sw.js`).
   - Tapping the notification navigates directly to `/?action=micro&id=<logId>`, opening the interactive Micro-Practice Modal with zero friction.
   - Completing a challenge updates `HourlyNotificationLogs.completed_at` and increments `DailyStreaks.micro_prompts_completed`.

### C. Post-Session Scorecard (`POST /api/sessions/:id/end`)
- Aggregates session transcripts, WPM, and filler counts.
- Generates Grammar Accuracy (0–100), Fluency & Confidence (0–100), Top 3 Recurring Mistakes, and New Vocabulary Learned.
- Persists summary to `Sessions`, saves new words to `VocabularyBank`, and updates `DailyStreaks`.

---

## 3. Running Locally

```bash
npm install
# Optional: copy .env.example to .env and set OPENAI_API_KEY
npm start
# Open http://localhost:3000
```
