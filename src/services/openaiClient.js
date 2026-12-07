const OpenAI = require('openai');

const ACCENT_VOICES = {
  US: { default: 'nova', alt: 'alloy', label: 'US English' },
  UK: { default: 'fable', alt: 'echo', label: 'UK English' },
  Neutral: { default: 'shimmer', alt: 'onyx', label: 'Neutral International English' }
};

const ALLOWED_VOICES = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

function resolveApiKey(req) {
  const headerKey = req?.headers?.['x-openai-key'];
  const apiKey = (headerKey && String(headerKey).trim()) || process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey === 'sk-your-openai-api-key-here') {
    const err = new Error('OpenAI API key missing. Add your key in Settings or set OPENAI_API_KEY in .env.');
    err.status = 401;
    throw err;
  }
  return apiKey;
}

function getOpenAIClient(req) {
  return new OpenAI({ apiKey: resolveApiKey(req) });
}

function hasServerApiKey() {
  return Boolean(
    process.env.OPENAI_API_KEY &&
    process.env.OPENAI_API_KEY !== 'sk-your-openai-api-key-here'
  );
}

function resolveVoice(accent = 'US', voiceId = null) {
  if (voiceId && ALLOWED_VOICES.includes(voiceId)) return voiceId;
  return (ACCENT_VOICES[accent] || ACCENT_VOICES.US).default;
}

function resolveSpeed(speed = 1.0) {
  const num = Number(speed);
  if (Number.isNaN(num)) return 1.0;
  return Math.min(1.5, Math.max(0.65, num));
}

module.exports = {
  ACCENT_VOICES,
  ALLOWED_VOICES,
  resolveApiKey,
  getOpenAIClient,
  hasServerApiKey,
  resolveVoice,
  resolveSpeed
};
