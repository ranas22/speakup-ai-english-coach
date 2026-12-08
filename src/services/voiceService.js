const OpenAI = require('openai');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const { resolveVoice, resolveEdgeNeuralVoice, resolveSpeed } = require('./openaiClient');
const {
  buildConversationalCoachPrompt,
  buildShadowingEvaluatorPrompt
} = require('./prompts');

const STARTER_MESSAGES = {
  free_talk: {
    movies: {
      reply: "Hey! I love talking about movies and shows. What's the last movie or web series you watched that you really enjoyed?",
      hints: ['I recently watched a great thriller on Netflix.', 'My favorite movie is 3 Idiots because it is inspiring.', 'I mostly watch action and comedy movies on weekends.']
    },
    tech: {
      reply: "Hi there! Tech is moving so fast these days. What's one app or gadget you use every single day that you couldn't live without?",
      hints: ['I use my smartphone all day for learning and work.', 'Honestly, AI tools have made my daily tasks much easier.', 'I really enjoy exploring new apps and tech videos.']
    },
    travel: {
      reply: "Hello! Imagine you could pack your bags tomorrow and fly anywhere in the world. Where would you go first and why?",
      hints: ['I would love to visit Goa or the mountains to relax.', 'My dream destination is Switzerland because of the scenery.', 'I enjoy traveling with friends and trying local food.']
    },
    news: {
      reply: "Hey! Good to see you today. Has anything interesting caught your attention in the news or around your city this week?",
      hints: ['I saw a lot of news about AI and new startups lately.', 'The weather in my city has been really pleasant this week.', 'I have been busy with work, so I only read quick headlines.']
    },
    daily: {
      reply: "Hey! Welcome back to your speaking practice. How is your day going so far, and what's been the highlight?",
      hints: ['My day is going pretty well so far, thank you!', 'It has been a busy day, but I made time to practice English.', 'Nothing too crazy—just work and a bit of relaxing.']
    }
  },
  roleplay: {
    job_interview: {
      reply: "Hello and welcome! Thanks for joining today's interview. To kick things off, could you briefly tell me about yourself and what excites you about this role?",
      hints: ['Thank you for having me. I am a motivated learner with strong skills in...', 'I have been working on building real projects and improving my communication.', 'I am excited about this role because I love solving practical problems.']
    },
    office_standup: {
      reply: "Good morning! Let's do our quick daily standup. What did you finish yesterday, and what's on your plate for today?",
      hints: ['Yesterday I wrapped up my main task, and today I am starting testing.', 'I am currently working on the new feature and should finish by evening.', 'I hit a small blocker with the API, so I might need 10 minutes of help.']
    },
    travel_airport: {
      reply: "Good afternoon! Welcome to the check-in counter. May I see your passport and ticket, and are you checking in any bags today?",
      hints: ['Here is my passport. I have one suitcase to check in.', 'I am only carrying hand luggage today. Could I get a window seat?', 'Sure, here you go. Could you tell me which gate my flight departs from?']
    },
    restaurant_hotel: {
      reply: "Good evening and welcome! Do you have a reservation with us tonight, or would you like a table for how many?",
      hints: ['Hi, I would like a table for two near the window, please.', 'Yes, I booked a table under my name for 8 PM.', 'Could you recommend your most popular dish on the menu?']
    },
    doctor: {
      reply: "Hello, please have a seat. I'm glad you came in today—what symptoms have you been experiencing lately?",
      hints: ['I have had a mild fever and headache since yesterday evening.', 'I am feeling very tired lately and having trouble sleeping well.', 'I have a sore throat and a slight cough for the past two days.']
    }
  },
  guided_lesson: {
    workplace_idioms: {
      reply: "Welcome to your 5-minute lesson! Phrase 1 is 'on the same page', meaning everyone agrees and understands the plan—like 'Let's have a quick call to make sure we're on the same page.' Can you try using 'on the same page' in your own sentence?",
      hints: ['Before we start the project, let us get on the same page.', 'My manager and I are on the same page about the deadline.', 'I always confirm details so the team stays on the same page.']
    },
    daily_expressions: {
      reply: "Let's learn 3 natural phrases in 5 minutes! Phrase 1 is 'call it a day', which means to stop working because you've done enough—like 'I'm tired, let's call it a day.' How would you use 'call it a day' in a sentence?",
      hints: ['After studying for three hours, I decided to call it a day.', 'It is already 7 PM, so let us call it a day.', 'Once I finish this email, I will call it a day.']
    },
    confident_connectors: {
      reply: "Ready to sound smoother in 5 minutes? Connector 1 is 'from my perspective', a confident way to share your opinion—like 'From my perspective, daily practice beats long study sessions.' Can you share an opinion using 'from my perspective'?",
      hints: ['From my perspective, speaking out loud is the best way to learn.', 'From my perspective, remote work saves a lot of time.', 'From my perspective, consistency matters more than perfection.']
    }
  },
  shadowing: {
    intonation: {
      reply: "Welcome to Shadowing Mode! Listen carefully to my rhythm and repeat this exact sentence: 'I'm really looking forward to catching up with you this weekend.'",
      hints: ["I'm really looking forward to catching up with you this weekend."],
      targetSentence: "I'm really looking forward to catching up with you this weekend."
    }
  },
  ai_call: {
    daily_friend: {
      reply: "Hey! So glad you picked up the call! How's your day going so far—anything fun or stressful happening?",
      hints: ['Hey! My day is going pretty smoothly so far.', 'Honestly, it has been a busy day, glad to take a break.', 'Pretty good! I am just relaxing and practicing my English.']
    },
    confidence: {
      reply: "Hey! Welcome to our confidence call. Remember, mistakes are totally okay here—what's one situation where you wish you spoke English more boldly?",
      hints: ['I usually feel nervous when speaking in office meetings.', 'I want to speak smoothly without pausing to translate in my head.', 'Talking to strangers or interviewers makes me hesitate a little.']
    },
    business: {
      reply: "Hi! Thanks for hopping on this quick business call. Tell me about a project, business idea, or goal you're excited about right now.",
      hints: ['I am currently building a new project to solve a real problem.', 'I want to grow my career and communicate better with clients.', 'Right now my focus is on improving my skills and networking.']
    },
    interview_call: {
      reply: "Hello! Thanks for taking my screening call today. Before we dive in, could you give me a quick 30-second intro about yourself?",
      hints: ['Hi, thanks for calling! I am passionate about technology and learning.', 'Sure, I have been working on hands-on projects and love solving challenges.', 'I am looking for an opportunity where I can grow and contribute.']
    },
    relationships: {
      reply: "Hey friend! Good to hear your voice. Tell me—what makes someone a truly great friend in your opinion?",
      hints: ['I think trust and honesty are the most important qualities.', 'A great friend listens without judging and supports you.', 'Someone you can be yourself around, even in tough times.']
    },
    storytelling: {
      reply: "Hey! Let's practice storytelling on this call. Think of a funny or unforgettable moment from your life—how did it start?",
      hints: ['One of my favorite memories was a spontaneous trip with friends.', 'Something hilarious happened to me last year during college.', 'I still remember the first time I achieved something really hard.']
    }
  }
};

function getStarterForSession(mode, scenario) {
  const modeBucket = STARTER_MESSAGES[mode] || STARTER_MESSAGES.free_talk;
  return modeBucket[scenario] || Object.values(modeBucket)[0];
}

async function transcribeAudio(openai, fileBuffer, mimeType = 'audio/webm') {
  const ext = mimeType.includes('mp4') ? 'm4a'
    : mimeType.includes('ogg') ? 'ogg'
    : mimeType.includes('wav') ? 'wav'
    : 'webm';

  const audioFile = await OpenAI.toFile(fileBuffer, `utterance.${ext}`, { type: mimeType });
  const result = await openai.audio.transcriptions.create({
    file: audioFile,
    model: 'whisper-1',
    prompt: 'Verbatim transcription of an English learner (possibly with Indian accent or occasional Hinglish words). Preserve natural filler words like um, uh, ah, like, basically, actually.'
  });
  return (result.text || '').trim();
}

async function synthesizeWithFreeEdgeTts({ text, accent = 'US', voiceId = 'nova', speed = 1.0 }) {
  const edgeVoice = resolveEdgeNeuralVoice(accent, voiceId);
  const clamped = resolveSpeed(speed);
  const ratePct = Math.round((clamped - 1.0) * 100);
  const rateStr = `${ratePct >= 0 ? '+' : ''}${ratePct}%`;

  const tts = new MsEdgeTTS();
  await tts.setMetadata(edgeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(String(text).slice(0, 1500), { rate: rateStr });
  const chunks = [];
  for await (const chunk of audioStream) {
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  if (buffer.length < 200) throw new Error('Empty Edge TTS audio');
  return buffer.toString('base64');
}

async function synthesizeSpeech(openai, { text, accent = 'US', voiceId = null, speed = 1.0 }) {
  if (!text || !String(text).trim()) return null;

  // 1. FREE Microsoft Edge Neural TTS first (saves ~70% of OpenAI bill, natural US/UK/IN Female & Male voices!)
  try {
    return await synthesizeWithFreeEdgeTts({ text, accent, voiceId: voiceId || 'nova', speed });
  } catch (err) {
    console.warn('[TTS] Free Edge TTS fallback to OpenAI TTS:', err.message);
  }

  // 2. Automatic OpenAI TTS fallback
  const voice = resolveVoice(accent, voiceId);
  const ttsSpeed = resolveSpeed(speed);

  const response = await openai.audio.speech.create({
    model: 'tts-1',
    voice,
    speed: ttsSpeed,
    input: String(text).slice(0, 1500),
    response_format: 'mp3'
  });

  const buffer = Buffer.from(await response.arrayBuffer());
  return buffer.toString('base64');
}

async function generateCoachReply(openai, { userText, history = [], mode, scenario, level, accent, voiceId, speed, weaknesses }) {
  const systemPrompt = buildConversationalCoachPrompt({ mode, scenario, level, accent, weaknesses });
  const recentHistory = history.slice(-12).map(m => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: String(m.content || '')
  }));

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.7,
    max_tokens: 220,
    messages: [
      { role: 'system', content: systemPrompt },
      ...recentHistory,
      { role: 'user', content: userText }
    ]
  });

  let parsed = {};
  try {
    parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
  } catch {
    parsed = {};
  }

  const reply = parsed.reply || "That's really interesting! Could you tell me a bit more about that?";
  const hints = Array.isArray(parsed.hints) && parsed.hints.length > 0
    ? parsed.hints.slice(0, 3)
    : ['Sure, let me explain a bit more.', 'I really enjoy it because...', 'Actually, it started recently.'];

  const audioBase64 = await synthesizeSpeech(openai, { text: reply, accent, voiceId, speed });
  return { reply, hints, audioBase64 };
}

async function evaluateShadowingTurn(openai, { targetSentence, userSpoken, accent, voiceId, speed }) {
  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.4,
    messages: [
      { role: 'system', content: buildShadowingEvaluatorPrompt() },
      { role: 'user', content: `TARGET: "${targetSentence}"\nUSER SPOKEN: "${userSpoken}"` }
    ]
  });

  let evalData = {};
  try {
    evalData = JSON.parse(completion.choices[0]?.message?.content || '{}');
  } catch {
    evalData = {
      accuracyScore: 80,
      rhythmTip: 'Try linking words smoothly without long pauses.',
      missedOrChangedWords: [],
      encouragement: 'Great effort! Your clarity is improving.',
      nextSentence: 'Could you let me know what time works best for you tomorrow?'
    };
  }

  const nextSentence = evalData.nextSentence || 'Could you let me know what time works best for you tomorrow?';
  const spokenFeedback = `${evalData.encouragement} Now repeat after me: ${nextSentence}`;
  const audioBase64 = await synthesizeSpeech(openai, { text: spokenFeedback, accent, voiceId, speed });

  return {
    ...evalData,
    nextSentence,
    reply: spokenFeedback,
    hints: [nextSentence],
    audioBase64
  };
}

/**
 * OpenAI Realtime WebRTC ephemeral session token (for ultra-low-latency direct Speech-to-Speech)
 */
async function createRealtimeSessionToken(apiKey, { mode, scenario, level, accent, voiceId, weaknesses }) {
  const instructions = buildConversationalCoachPrompt({ mode, scenario, level, accent, weaknesses })
    + '\nIMPORTANT: In Realtime voice mode, speak your reply directly as plain natural speech (NOT JSON).';

  const voice = resolveVoice(accent, voiceId);
  const res = await fetch('https://api.openai.com/v1/realtime/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'gpt-4o-realtime-preview-2024-12-17',
      voice,
      instructions,
      input_audio_transcription: { model: 'whisper-1' },
      turn_detection: {
        type: 'server_vad',
        threshold: 0.5,
        prefix_padding_ms: 300,
        silence_duration_ms: 550
      }
    })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || 'Could not create OpenAI Realtime WebRTC session.');
  }
  return data;
}

module.exports = {
  getStarterForSession,
  transcribeAudio,
  synthesizeSpeech,
  generateCoachReply,
  evaluateShadowingTurn,
  createRealtimeSessionToken
};
