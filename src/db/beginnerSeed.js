/**
 * Zero-Level Beginner Speaking & Confidence Seed Data
 * Focused 100% on active speaking, word building, survival words, frames & syllables.
 */

const WORD_BLOCKS_SEED = [
  {
    id: 'wb-1',
    order_index: 1,
    native_prompt: 'Mujhe paani chahiye.',
    target_sentence: 'I need water',
    jumbled_tiles: ['water', 'I', 'need'],
    encouragement: 'Shabaash! Ab isko 2 baar aaram se bolo: "I need water."'
  },
  {
    id: 'wb-2',
    order_index: 2,
    native_prompt: 'Main English seekh raha hoon.',
    target_sentence: 'I am learning English',
    jumbled_tiles: ['English', 'am', 'I', 'learning'],
    encouragement: 'Bahut badhiya! Dekha kitna easy tha!'
  },
  {
    id: 'wb-3',
    order_index: 3,
    native_prompt: 'Kya aap meri madad kar sakte hain?',
    target_sentence: 'Can you help me',
    jumbled_tiles: ['me', 'help', 'Can', 'you'],
    encouragement: 'Super polite! Real life mein bahut kaam aata hai.'
  },
  {
    id: 'wb-4',
    order_index: 4,
    native_prompt: 'Main aaj office ja raha hoon.',
    target_sentence: 'I am going to office today',
    jumbled_tiles: ['today', 'office', 'I', 'going', 'to', 'am'],
    encouragement: 'Awesome! Aapne 6 words ka full sentence bana liya!'
  },
  {
    id: 'wb-5',
    order_index: 5,
    native_prompt: 'Kripya thoda dheere boliye.',
    target_sentence: 'Please speak a little slowly',
    jumbled_tiles: ['slowly', 'Please', 'little', 'speak', 'a'],
    encouragement: 'Ye line har beginner ki superpower hai!'
  },
  {
    id: 'wb-6',
    order_index: 6,
    native_prompt: 'Aapki madad ke liye bahut dhanyavaad.',
    target_sentence: 'Thank you for your help',
    jumbled_tiles: ['help', 'your', 'Thank', 'for', 'you'],
    encouragement: 'Ekdam natural aur warm English!'
  }
];

const DAILY_SURVIVAL_WORDS_SEED = [
  // Day 1 (5 words)
  { id: 'sw-1', day_number: 1, order_index: 1, word: 'Please', native_meaning: 'Kripya (polite request ke liye)', phonetic_hint: 'Pleez', example_phrase: 'Water, please', example_meaning: 'Kripya paani dijiye' },
  { id: 'sw-2', day_number: 1, order_index: 2, word: 'Help', native_meaning: 'Madad', phonetic_hint: 'Help', example_phrase: 'Please help me', example_meaning: 'Kripya meri madad karein' },
  { id: 'sw-3', day_number: 1, order_index: 3, word: 'Water', native_meaning: 'Paani', phonetic_hint: 'Waw-ter', example_phrase: 'Cold water', example_meaning: 'Thanda paani' },
  { id: 'sw-4', day_number: 1, order_index: 4, word: 'Thank you', native_meaning: 'Dhanyavaad / Shukriya', phonetic_hint: 'Thank yoo', example_phrase: 'Thank you so much', example_meaning: 'Bahut bahut shukriya' },
  { id: 'sw-5', day_number: 1, order_index: 5, word: 'Excuse me', native_meaning: 'Maaf kijiye / Suniye', phonetic_hint: 'Eks-kyooz mee', example_phrase: 'Excuse me, sir', example_meaning: 'Suniye sir' },
  // Day 2 (5 words)
  { id: 'sw-6', day_number: 2, order_index: 1, word: 'Today', native_meaning: 'Aaj', phonetic_hint: 'Too-day', example_phrase: 'I am free today', example_meaning: 'Main aaj free hoon' },
  { id: 'sw-7', day_number: 2, order_index: 2, word: 'Tomorrow', native_meaning: 'Aane wala kal', phonetic_hint: 'Too-maw-roh', example_phrase: 'See you tomorrow', example_meaning: 'Kal milte hain' },
  { id: 'sw-8', day_number: 2, order_index: 3, word: 'Sorry', native_meaning: 'Maaf karna', phonetic_hint: 'Saw-ree', example_phrase: 'Sorry, I am late', example_meaning: 'Maaf kijiye, main late hoon' },
  { id: 'sw-9', day_number: 2, order_index: 4, word: 'Wait', native_meaning: 'Rukiye / Intezaar', phonetic_hint: 'Wayt', example_phrase: 'Please wait here', example_meaning: 'Kripya yahan rukiye' },
  { id: 'sw-10', day_number: 2, order_index: 5, word: 'Understand', native_meaning: 'Samajhna', phonetic_hint: 'Un-der-stand', example_phrase: 'I understand now', example_meaning: 'Ab main samajh gaya' }
];

const SENTENCE_FRAMES_SEED = [
  {
    id: 'sf-1',
    order_index: 1,
    frame_prefix: 'I want to',
    frame_suffix: '',
    native_hint: 'Jab aapko kuch karna hai ("Main ... chahta/chahti hoon")',
    options: [
      { text: 'learn English', meaning: 'English seekhna' },
      { text: 'drink water', meaning: 'paani peena' },
      { text: 'go home', meaning: 'ghar jaana' },
      { text: 'eat food', meaning: 'khaana khaana' },
      { text: 'sleep early', meaning: 'jaldi sona' }
    ]
  },
  {
    id: 'sf-2',
    order_index: 2,
    frame_prefix: 'I need',
    frame_suffix: '',
    native_hint: 'Jab aapko kisi cheez ki zaroorat hai ("Mujhe ... chahiye")',
    options: [
      { text: 'some water', meaning: 'thoda paani' },
      { text: 'your help', meaning: 'aapki madad' },
      { text: 'a little rest', meaning: 'thoda aaraam' },
      { text: 'five minutes', meaning: 'paanch minute' },
      { text: 'a pen', meaning: 'ek pen' }
    ]
  },
  {
    id: 'sf-3',
    order_index: 3,
    frame_prefix: 'Can I have',
    frame_suffix: '?',
    native_hint: 'Kuch politely maangne ke liye ("Kya mujhe ... mil sakta hai?")',
    options: [
      { text: 'a cup of tea', meaning: 'ek cup chai' },
      { text: 'the bill, please', meaning: 'bill please' },
      { text: 'a glass of water', meaning: 'ek glass paani' },
      { text: 'your phone number', meaning: 'aapka phone number' },
      { text: 'a moment', meaning: 'ek minute' }
    ]
  },
  {
    id: 'sf-4',
    order_index: 4,
    frame_prefix: 'I am going to',
    frame_suffix: '',
    native_hint: 'Jab aap kahin ja rahe ho ya kuch karne wale ho ("Main ... ja raha hoon")',
    options: [
      { text: 'the market', meaning: 'market' },
      { text: 'my office', meaning: 'apne office' },
      { text: 'call my friend', meaning: 'dost ko call karne' },
      { text: 'practice English', meaning: 'English practice karne' },
      { text: 'have lunch', meaning: 'lunch karne' }
    ]
  }
];

const SYLLABLE_ITEMS_SEED = [
  { id: 'syl-1', order_index: 1, word: 'Tomorrow', syllables: ['to', 'MOR', 'row'], native_meaning: 'Aane wala kal', pronunciation_tip: 'Beech wale "MOR" par thoda zor do — to-MOR-row.' },
  { id: 'syl-2', order_index: 2, word: 'Important', syllables: ['im', 'POR', 'tant'], native_meaning: 'Zaroori / Mahatvapurna', pronunciation_tip: '"POR" ko clear bolo — im-POR-tant.' },
  { id: 'syl-3', order_index: 3, word: 'Understand', syllables: ['un', 'der', 'STAND'], native_meaning: 'Samajhna', pronunciation_tip: 'Last wale "STAND" par stress aata hai — un-der-STAND.' },
  { id: 'syl-4', order_index: 4, word: 'Comfortable', syllables: ['COMF', 'ter', 'ble'], native_meaning: 'Aaraamdayak', pronunciation_tip: '"Com-for-table" nahi, smooth "COMF-ter-ble" bolo!' },
  { id: 'syl-5', order_index: 5, word: 'Together', syllables: ['to', 'GE', 'ther'], native_meaning: 'Saath mein', pronunciation_tip: 'Beech mein "GE" soft aur clear — to-GE-ther.' },
  { id: 'syl-6', order_index: 6, word: 'Vegetable', syllables: ['VEJ', 'ta', 'ble'], native_meaning: 'Sabzi', pronunciation_tip: '3 parts mein bolo: "VEJ-ta-ble" (vege-table nahi).' },
  { id: 'syl-7', order_index: 7, word: 'Interview', syllables: ['IN', 'ter', 'view'], native_meaning: 'Interview / Saakshatkar', pronunciation_tip: 'Start ke "IN" par halka zor — IN-ter-view.' },
  { id: 'syl-8', order_index: 8, word: 'Confidence', syllables: ['CON', 'fi', 'dence'], native_meaning: 'Aatmavishwas', pronunciation_tip: 'Aaram se 3 tukdon mein bolo — CON-fi-dence.' }
];

module.exports = {
  WORD_BLOCKS_SEED,
  DAILY_SURVIVAL_WORDS_SEED,
  SENTENCE_FRAMES_SEED,
  SYLLABLE_ITEMS_SEED
};
