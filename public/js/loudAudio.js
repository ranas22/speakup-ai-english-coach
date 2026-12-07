/**
 * Crystal-Clear Louder Audio Player
 * Uses Web Audio API GainNode (1.75x boost) + DynamicsCompressorNode
 * so AI voice playback is noticeably louder and crisp on phone speakers without distortion.
 */

let sharedCtx = null;
let currentSource = null;

function getAudioContext() {
  if (!sharedCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) sharedCtx = new AudioCtx();
  }
  if (sharedCtx && sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function stopLoudAudio() {
  if (currentSource) {
    try {
      if (typeof currentSource.stop === 'function') currentSource.stop();
      if (typeof currentSource.pause === 'function') currentSource.pause();
    } catch {}
    currentSource = null;
  }
}

export async function playLoudBase64Mp3(base64, { onEnded, onError, gainLevel = 1.75 } = {}) {
  stopLoudAudio();
  if (!base64) {
    onEnded?.();
    return;
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) throw new Error('No WebAudio');

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;

    const gain = ctx.createGain();
    gain.gain.value = gainLevel;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.2;

    source.connect(gain);
    gain.connect(compressor);
    compressor.connect(ctx.destination);

    currentSource = source;
    source.onended = () => {
      if (currentSource === source) currentSource = null;
      onEnded?.();
    };
    source.start(0);
  } catch {
    // Fallback to standard HTMLAudioElement at max volume
    try {
      const audio = new Audio(`data:audio/mp3;base64,${base64}`);
      audio.volume = 1.0;
      currentSource = audio;
      audio.onended = () => {
        if (currentSource === audio) currentSource = null;
        onEnded?.();
      };
      audio.onerror = () => {
        if (currentSource === audio) currentSource = null;
        onError?.();
      };
      audio.play().catch(() => onError?.());
    } catch {
      onError?.();
    }
  }
}
