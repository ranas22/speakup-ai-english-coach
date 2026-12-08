const OpenAI = require('openai');

const ACCENT_VOICES = {
  US: { default: 'nova', alt: 'alloy', label: 'US English' },
  UK: { default: 'fable', alt: 'echo', label: 'UK English' },
  Neutral: { default: 'shimmer', alt: 'onyx', label: 'Neutral International English' }
};

const ALLOWED_VOICES = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

function hasGroqApiKey() {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().startsWith('gsk_'));
}

function hasServerApiKey() {
  return (
    hasGroqApiKey() ||
    Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY !== 'sk-your-openai-api-key-here')
  );
}

function resolveApiKey(req) {
  const headerKey = req?.headers?.['x-openai-key'];
  const apiKey = (headerKey && String(headerKey).trim()) || process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey === 'sk-your-openai-api-key-here') {
    if (hasGroqApiKey()) return process.env.GROQ_API_KEY.trim();
    const err = new Error('AI API key missing on server.');
    err.status = 401;
    throw err;
  }
  return apiKey;
}

/**
 * Smart Cost-Saving AI Client:
 * - If GROQ_API_KEY is set -> routes chat (llama-3.3-70b-versatile) & Whisper STT (whisper-large-v3-turbo)
 *   to Groq FREE tier with automatic fallback to OpenAI on any rate-limit/error!
 * - Otherwise uses OpenAI directly.
 */
function getOpenAIClient(req) {
  const openaiKey = (req?.headers?.['x-openai-key'] && String(req.headers['x-openai-key']).trim()) || process.env.OPENAI_API_KEY;
  const openaiClient =
    openaiKey && openaiKey !== 'sk-your-openai-api-key-here'
      ? new OpenAI({ apiKey: openaiKey })
      : null;

  if (!hasGroqApiKey()) {
    if (!openaiClient) {
      const err = new Error('AI API key missing on server.');
      err.status = 401;
      throw err;
    }
    return openaiClient;
  }

  const groqClient = new OpenAI({
    apiKey: process.env.GROQ_API_KEY.trim(),
    baseURL: 'https://api.groq.com/openai/v1'
  });

  // Smart proxy: Groq Free first, seamless OpenAI fallback
  return {
    chat: {
      completions: {
        create: async params => {
          try {
            return await groqClient.chat.completions.create({
              ...params,
              model: 'llama-3.3-70b-versatile'
            });
          } catch (err) {
            if (openaiClient) {
              console.warn('[AI] Groq chat fallback to OpenAI:', err.message);
              return await openaiClient.chat.completions.create(params);
            }
            throw err;
          }
        }
      }
    },
    audio: {
      transcriptions: {
        create: async params => {
          try {
            return await groqClient.audio.transcriptions.create({
              ...params,
              model: 'whisper-large-v3-turbo'
            });
          } catch (err) {
            if (openaiClient) {
              console.warn('[AI] Groq STT fallback to OpenAI:', err.message);
              return await openaiClient.audio.transcriptions.create(params);
            }
            throw err;
          }
        }
      },
      speech: {
        create: async params => {
          if (openaiClient) return await openaiClient.audio.speech.create(params);
          throw new Error('OpenAI TTS fallback unavailable (no OpenAI key).');
        }
      }
    }
  };
}

function resolveVoice(accent = 'US', voiceId = null) {
  if (voiceId && ALLOWED_VOICES.includes(voiceId)) return voiceId;
  return (ACCENT_VOICES[accent] || ACCENT_VOICES.US).default;
}

function resolveEdgeNeuralVoice(accent = 'US', voiceId = 'nova') {
  const isMale = ['echo', 'onyx', 'alloy'].includes(voiceId);
  if (accent === 'UK') return isMale ? 'en-GB-RyanNeural' : 'en-GB-SoniaNeural';
  if (accent === 'Neutral') return isMale ? 'en-IN-PrabhatNeural' : 'en-IN-NeerjaNeural';
  return isMale ? 'en-US-GuyNeural' : 'en-US-AriaNeural';
}

function resolveSpeed(speed = 1.0) {
  const num = Number(speed);
  if (Number.isNaN(num)) return 1.0;
  return Math.min(1.5, Math.max(0.55, num));
}

module.exports = {
  ACCENT_VOICES,
  ALLOWED_VOICES,
  hasGroqApiKey,
  resolveApiKey,
  getOpenAIClient,
  hasServerApiKey,
  resolveVoice,
  resolveEdgeNeuralVoice,
  resolveSpeed
};
