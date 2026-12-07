/**
 * Modular Audio Engine
 * - Live Animated Audio Waveform Visualizer (Canvas)
 * - Real-time Voice Activity Detection (VAD)
 * - Instant Barge-In Interruption (stops AI audio immediately when user speaks)
 * - Mute / Unmute handling & graceful mic error handling
 */

export class VoiceAudioEngine {
  constructor({ canvasEl, onSpeechEnd, onBargeIn, onStateChange, onError }) {
    this.canvasEl = canvasEl;
    this.ctx = canvasEl ? canvasEl.getContext('2d') : null;
    this.onSpeechEnd = onSpeechEnd;
    this.onBargeIn = onBargeIn;
    this.onStateChange = onStateChange;
    this.onError = onError;

    this.stream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.dataArray = null;
    this.mediaRecorder = null;
    this.chunks = [];

    this.currentAiAudio = null;
    this.isAiSpeaking = false;
    this.isRecording = false;
    this.isMuted = false;
    this.handsFreeVad = true; // Auto-VAD + Barge-in enabled by default
    this.isProcessing = false;

    this.recordStartTime = 0;
    this.silenceStartTime = 0;
    this.bargeInFrames = 0;
    this.rafId = null;
  }

  getSupportedMimeType() {
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (const t of types) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) return t;
    }
    return '';
  }

  async initMic() {
    if (this.stream) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 128;
      source.connect(this.analyser);
      this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      this.startRenderLoop();
      return true;
    } catch (err) {
      this.onError?.('Microphone permission denied or unavailable. Please allow mic access or use typing/hints.');
      return false;
    }
  }

  setMuted(muted) {
    this.isMuted = Boolean(muted);
    if (this.stream) {
      this.stream.getAudioTracks().forEach(t => {
        t.enabled = !this.isMuted;
      });
    }
    if (this.isMuted && this.isRecording) {
      this.stopRecording(false);
    }
    this.onStateChange?.(this.isMuted ? 'muted' : 'idle');
  }

  setHandsFree(enabled) {
    this.handsFreeVad = Boolean(enabled);
  }

  setProcessing(flag) {
    this.isProcessing = Boolean(flag);
    this.onStateChange?.(flag ? 'thinking' : 'idle');
  }

  stopAiPlayback() {
    if (this.currentAiAudio) {
      this.currentAiAudio.pause();
      this.currentAiAudio.currentTime = 0;
      this.currentAiAudio = null;
    }
    this.isAiSpeaking = false;
  }

  playAiAudio(base64Mp3) {
    this.stopAiPlayback();
    if (!base64Mp3) {
      this.onStateChange?.('idle');
      return;
    }

    const audio = new Audio(`data:audio/mp3;base64,${base64Mp3}`);
    this.currentAiAudio = audio;
    this.isAiSpeaking = true;
    this.bargeInFrames = 0;
    this.onStateChange?.('ai_speaking');

    audio.onended = () => {
      this.isAiSpeaking = false;
      this.currentAiAudio = null;
      this.onStateChange?.('idle');
    };
    audio.onerror = () => {
      this.isAiSpeaking = false;
      this.currentAiAudio = null;
      this.onStateChange?.('idle');
    };

    audio.play().catch(() => {
      // Autoplay blocked on mobile before user gesture
      this.isAiSpeaking = false;
      this.onStateChange?.('idle');
    });
  }

  async startRecording() {
    if (this.isMuted || this.isRecording || this.isProcessing) return;
    const ready = await this.initMic();
    if (!ready) return;

    if (this.audioCtx?.state === 'suspended') {
      await this.audioCtx.resume();
    }

    // Barge-in if AI was speaking
    if (this.isAiSpeaking) {
      this.stopAiPlayback();
      this.onBargeIn?.();
    }

    const mimeType = this.getSupportedMimeType();
    this.chunks = [];
    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);

    this.mediaRecorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };

    this.recordStartTime = Date.now();
    this.silenceStartTime = 0;
    this.isRecording = true;
    this.onStateChange?.('listening');
    this.mediaRecorder.start(200);
  }

  stopRecording(shouldEmit = true) {
    if (!this.isRecording || !this.mediaRecorder) return;
    const durationSec = Math.max(0.5, (Date.now() - this.recordStartTime) / 1000);
    this.isRecording = false;
    this.silenceStartTime = 0;

    const recorder = this.mediaRecorder;
    recorder.onstop = () => {
      if (!shouldEmit) return;
      const blob = new Blob(this.chunks, { type: recorder.mimeType || 'audio/webm' });
      if (blob.size < 600 || durationSec < 0.6) {
        this.onError?.('Recording too short—please speak a bit longer.');
        this.onStateChange?.('idle');
        return;
      }
      this.onSpeechEnd?.(blob, durationSec);
    };

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  }

  computeRmsLevel() {
    if (!this.analyser || !this.dataArray || this.isMuted) return 0;
    this.analyser.getByteTimeDomainData(this.dataArray);
    let sum = 0;
    for (let i = 0; i < this.dataArray.length; i++) {
      const normalized = (this.dataArray[i] - 128) / 128;
      sum += normalized * normalized;
    }
    return Math.sqrt(sum / this.dataArray.length);
  }

  startRenderLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);

    const tick = () => {
      const rms = this.computeRmsLevel();
      const now = Date.now();

      // 1. Barge-In Detection while AI is speaking
      if (this.isAiSpeaking && !this.isMuted && !this.isRecording && !this.isProcessing && this.handsFreeVad) {
        if (rms > 0.085) {
          this.bargeInFrames += 1;
          if (this.bargeInFrames >= 9) {
            // ~150ms sustained user voice -> immediate barge-in!
            this.bargeInFrames = 0;
            this.startRecording();
          }
        } else {
          this.bargeInFrames = Math.max(0, this.bargeInFrames - 1);
        }
      }

      // 2. Auto-VAD Silence Detection to auto-send utterance in hands-free mode
      if (this.isRecording && this.handsFreeVad) {
        const elapsed = now - this.recordStartTime;
        if (elapsed > 1400) {
          if (rms < 0.028) {
            if (!this.silenceStartTime) this.silenceStartTime = now;
            if (now - this.silenceStartTime > 1500) {
              this.stopRecording(true);
            }
          } else {
            this.silenceStartTime = 0;
          }
        }
        // Max 45s safety cap per turn
        if (elapsed > 45000) {
          this.stopRecording(true);
        }
      }

      // 3. Draw Animated Waveform Bars
      this.drawWaveform(rms);
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  drawWaveform(rms) {
    if (!this.ctx || !this.canvasEl) return;
    const { width, height } = this.canvasEl;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);

    const bars = 28;
    const gap = 5;
    const barW = (width - gap * (bars - 1)) / bars;
    const t = Date.now() / 180;

    for (let i = 0; i < bars; i++) {
      let amp = 0.08;
      if (this.isRecording && !this.isMuted) {
        const wave = Math.sin(t + i * 0.45) * 0.5 + 0.5;
        amp = Math.min(1, 0.14 + rms * 6.5 * (0.45 + wave * 0.55));
      } else if (this.isAiSpeaking) {
        amp = 0.18 + Math.abs(Math.sin(t * 1.3 + i * 0.55)) * 0.58;
      } else if (this.isProcessing) {
        amp = 0.12 + Math.abs(Math.sin(t * 0.8 + i * 0.35)) * 0.25;
      }

      const barH = Math.max(6, amp * (height - 10));
      const x = i * (barW + gap);
      const y = (height - barH) / 2;

      ctx.fillStyle = this.isRecording
        ? '#ef4444'
        : this.isAiSpeaking
        ? '#10b981'
        : this.isProcessing
        ? '#f59e0b'
        : 'rgba(129, 140, 248, 0.45)';

      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, 4);
      ctx.fill();
    }
  }

  destroy() {
    this.stopAiPlayback();
    this.stopRecording(false);
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
