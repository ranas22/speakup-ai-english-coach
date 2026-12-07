/**
 * Structured Curriculum Seed: 5 Thematic Modules × 3 Bite-Sized Speaking Lessons (15 Lessons)
 * Every lesson has all 4 guided stages:
 *   1. learn_phrases (3-4 phrases + usage examples + Hinglish explanation)
 *   2. listen_repeat (warm-up pronunciation & mouth familiarity)
 *   3. complete_speak (guided fill-in-the-blank / sentence starter prompts)
 *   4. mini_conversation (3-4 topic-focused voice Q&A turns + on-screen Hint Reply Cards)
 */

const MODULES_SEED = [
  {
    id: 'mod-1',
    slug: 'everyday-survival',
    order_index: 1,
    title: 'Module 1: Everyday & Survival English',
    subtitle: 'Greetings, introductions, daily routine & asking for help',
    icon: '☀️',
    color: '#4f46e5',
    difficulty: 'beginner',
    lessons: [
      {
        id: 'les-1-1',
        order_index: 1,
        title: 'Warm Greetings & Self-Introduction',
        description: 'Introduce yourself naturally without sounding memorized or robotic.',
        duration_minutes: 5,
        difficulty: 'beginner',
        xp_reward: 50,
        phrases: [
          { phrase: "Hi! Nice to meet you. I'm [Name].", example: "Hi! Nice to meet you. I'm Rahul, and I'm from Delhi.", hinglish: '"Myself Rahul" galat hota hai — hamesha "I am Rahul" ya "My name is Rahul" bolo!' },
          { phrase: "How's your day going so far?", example: "Hey Priya, how's your day going so far?", hinglish: '"How are you?" se zyada natural aur friendly lagta hai.' },
          { phrase: "I'm currently working as a...", example: "I'm currently working as a software developer.", hinglish: 'Apna kaam ya padhai batane ka clean tarika.' },
          { phrase: "In my free time, I really enjoy...", example: "In my free time, I really enjoy watching movies and learning new skills.", hinglish: '"My hobby is..." ki jagah ye zyada fluent sound karta hai.' }
        ],
        repeatSentences: [
          "Hi, nice to meet you! My name is Rahul and I'm glad to be here.",
          "How's your day going so far? Mine has been pretty good.",
          "In my free time, I enjoy listening to music and practicing English."
        ],
        guidedPrompts: [
          { starter: "Hi! I'm ___ and I live in ___.", hint: "Say your name and city clearly in one smooth breath." },
          { starter: "Currently, I am working on / studying ___.", hint: "Share what you do daily." },
          { starter: "In my free time, I really enjoy ___ because ___.", hint: "Add 'because...' to speak a longer sentence!" }
        ],
        miniConversation: {
          openingQuestion: "Hi there! Nice to meet you. Could you introduce yourself in two simple sentences?",
          hints: [
            "Hi! Nice to meet you. I'm Rahul and I'm from India.",
            "Hello! My name is ... and I'm currently improving my spoken English.",
            "Nice to meet you too! I work in tech and love learning new things."
          ],
          questions: [
            "Awesome! And how's your day going so far?",
            "That's nice to hear. What do you usually enjoy doing in your free time?",
            "Sounds fun! What's one goal you want to achieve this month?"
          ]
        }
      },
      {
        id: 'les-1-2',
        order_index: 2,
        title: 'Talking About Your Daily Routine',
        description: 'Describe your morning, work, and evening habits smoothly using present tense.',
        duration_minutes: 6,
        difficulty: 'beginner',
        xp_reward: 50,
        phrases: [
          { phrase: "I usually wake up around...", example: "I usually wake up around 7 AM and freshen up.", hinglish: 'Daily habits ke liye simple present ("I wake up", "I go") use karo, "I am waking" nahi.' },
          { phrase: "After that, I get ready and...", example: "After that, I get ready and have a quick breakfast.", hinglish: 'Ek kaam ke baad dusra batane ke liye "After that" mast connector hai.' },
          { phrase: "In the evening, I like to unwind by...", example: "In the evening, I like to unwind by going for a short walk.", hinglish: '"Unwind" ka matlab hai din bhar ki thakaan ke baad relax karna.' }
        ],
        repeatSentences: [
          "I usually wake up around seven and start my day with a cup of tea.",
          "After that, I check my messages and plan my tasks for the day.",
          "In the evening, I like to unwind by walking or talking to friends."
        ],
        guidedPrompts: [
          { starter: "On a normal day, I usually wake up around ___ and then I ___.", hint: "Use simple present tense." },
          { starter: "During the afternoon, I mostly spend my time ___.", hint: "Talk about work, study, or lunch." },
          { starter: "Before going to bed, I like to unwind by ___.", hint: "Mention your evening relaxation habit." }
        ],
        miniConversation: {
          openingQuestion: "Let's talk about your routine! What time do you usually wake up, and what's the first thing you do?",
          hints: [
            "I usually wake up around 7 AM and drink warm water.",
            "I wake up at 8 AM and check my phone first.",
            "I try to wake up early around 6:30 and go for a walk."
          ],
          questions: [
            "Nice start! What keeps you busiest during the day?",
            "How do you usually unwind in the evening after a long day?",
            "Is there one new daily habit you'd like to start soon?"
          ]
        }
      },
      {
        id: 'les-1-3',
        order_index: 3,
        title: 'Asking for Help & Directions Politely',
        description: 'Ask strangers, staff, or colleagues for help with polite, natural phrasing.',
        duration_minutes: 5,
        difficulty: 'beginner',
        xp_reward: 60,
        phrases: [
          { phrase: "Excuse me, could you help me with...?", example: "Excuse me, could you help me find the nearest metro station?", hinglish: '"Tell me where is..." rude lagta hai; "Excuse me, could you help me..." bahut polite hai!' },
          { phrase: "Could you please repeat that a bit slower?", example: "Sorry, I didn't catch that. Could you please repeat that a bit slower?", hinglish: 'Agar koi tez English bole to bina ghabraye ye bol do.' },
          { phrase: "I really appreciate your help!", example: "Thank you so much, I really appreciate your help!", hinglish: 'Simple "thanks" ka polished aur warm version.' }
        ],
        repeatSentences: [
          "Excuse me, could you tell me how to get to the nearest metro station?",
          "Sorry, I didn't catch that. Could you please say it a bit slower?",
          "Thank you so much for explaining—I really appreciate your help!"
        ],
        guidedPrompts: [
          { starter: "Excuse me, could you help me find ___?", hint: "Ask for a place like a pharmacy, ATM, or bus stop." },
          { starter: "I'm a bit lost—is ___ within walking distance from here?", hint: "Practice asking about distance." },
          { starter: "Sorry, could you please repeat ___ a little slower?", hint: "Practice politely asking for repetition." }
        ],
        miniConversation: {
          openingQuestion: "Imagine you're in a new city looking for a good cafe or metro station. How would you politely ask me for directions?",
          hints: [
            "Excuse me, could you help me find the nearest metro station?",
            "Hi! Could you tell me if there is a good cafe nearby?",
            "Excuse me, I'm new here—how do I get to the city center?"
          ],
          questions: [
            "Sure! Go straight for two blocks and turn left at the signal. Did that make sense, or should I repeat it?",
            "No problem at all! Would you like to walk there or take an auto?",
            "You're very welcome! Anything else I can help you with?"
          ]
        }
      }
    ]
  },
  {
    id: 'mod-2',
    slug: 'hinglish-to-natural',
    order_index: 2,
    title: 'Module 2: Hindi/Hinglish to Natural English',
    subtitle: 'Translate common Indian thoughts into crisp, polite, natural English',
    icon: '🔄',
    color: '#059669',
    difficulty: 'beginner',
    lessons: [
      {
        id: 'les-2-1',
        order_index: 1,
        title: 'Fixing Common Direct Translations',
        description: 'Replace literal Hindi-to-English habits with natural native phrasing.',
        duration_minutes: 6,
        difficulty: 'beginner',
        xp_reward: 60,
        phrases: [
          { phrase: "In my view / I think... (NOT 'According to me')", example: "In my view, daily practice works better than cramming.", hinglish: '"Mere hisaab se" ko "According to me" mat bolo — "In my view" ya "I think" bolo!' },
          { phrase: "I'll get back to you (NOT 'revert back')", example: "Let me check the details and I'll get back to you by 5 PM.", hinglish: '"Revert back" redundant hota hai — "get back to you" ya "reply" use karo.' },
          { phrase: "Yesterday I went to... (NOT 'Yesterday I had gone')", example: "Yesterday I went to the market with my brother.", hinglish: 'Simple kal ki baat ke liye "I went" use karo, "I had gone" nahi.' }
        ],
        repeatSentences: [
          "In my view, speaking for ten minutes daily builds real confidence.",
          "Let me check my schedule and I will get back to you shortly.",
          "Yesterday I went out for dinner with my close friends."
        ],
        guidedPrompts: [
          { starter: "In my view, the best way to learn English is ___.", hint: "Use 'In my view' instead of 'According to me'." },
          { starter: "Yesterday, I went to ___ and I really enjoyed ___.", hint: "Use simple past tense ('went', 'enjoyed')." },
          { starter: "I'll check that right away and get back to you by ___.", hint: "Give a polite time commitment." }
        ],
        miniConversation: {
          openingQuestion: "What's your view—is it better to study English alone or practice speaking with someone?",
          hints: [
            "In my view, practicing speaking with someone helps much faster.",
            "I think combining both self-study and speaking is the best approach.",
            "In my opinion, talking aloud removes hesitation."
          ],
          questions: [
            "Great point! By the way, what did you do yesterday evening?",
            "Sounds nice! If a friend asks you for a favor and you need time to check, what will you say?",
            "Super natural! What's one Hinglish phrase you often struggle to say in English?"
          ]
        }
      },
      {
        id: 'les-2-2',
        order_index: 2,
        title: 'Polite Requests Without Sounding Rude',
        description: 'Turn direct commands into warm, polite requests.',
        duration_minutes: 5,
        difficulty: 'beginner',
        xp_reward: 60,
        phrases: [
          { phrase: "Would you mind + -ing...?", example: "Would you mind sharing that document with me?", hinglish: '"Send me the file" ki jagah "Would you mind sharing..." bahut classy lagta hai.' },
          { phrase: "Could I possibly...?", example: "Could I possibly take tomorrow afternoon off?", hinglish: 'Permission ya favor maangne ka sabse soft tarika.' },
          { phrase: "Whenever you get a moment...", example: "Could you take a look at this whenever you get a moment?", hinglish: 'Bina pressure dale kisi ko yaad dilana.' }
        ],
        repeatSentences: [
          "Would you mind sending me the notes whenever you get a moment?",
          "Could I possibly reschedule our call to four o'clock?",
          "If it's not too much trouble, could you double-check this for me?"
        ],
        guidedPrompts: [
          { starter: "Would you mind helping me with ___ whenever you get a moment?", hint: "Practice soft workplace/friend requests." },
          { starter: "Could I possibly borrow your ___ for ___?", hint: "Ask politely to borrow something." },
          { starter: "Could you please ___? I would really appreciate it.", hint: "Add appreciation at the end." }
        ],
        miniConversation: {
          openingQuestion: "Suppose I have a presentation file you need urgently, but you want to ask politely. How would you ask me?",
          hints: [
            "Hi! Would you mind sharing the presentation file whenever you get a moment?",
            "Could you please send me the presentation? I need it for the meeting.",
            "If it's not too much trouble, could you share those slides with me?"
          ],
          questions: [
            "Of course, sending it now! Now suppose you need to move our 3 PM meeting to 5 PM—how will you ask?",
            "Sure, 5 PM works! How would you thank me politely?",
            "Awesome! Notice how polite and confident that sounded?"
          ]
        }
      },
      {
        id: 'les-2-3',
        order_index: 3,
        title: 'Expressing Feelings, Mood & Reactions',
        description: 'Move beyond "good/bad" and express real emotions clearly.',
        duration_minutes: 6,
        difficulty: 'intermediate',
        xp_reward: 65,
        phrases: [
          { phrase: "I'm really looking forward to...", example: "I'm really looking forward to the weekend trip!", hinglish: 'Kisi cheez ka excited hokar intezaar karna.' },
          { phrase: "To be honest, I'm feeling a bit overwhelmed.", example: "To be honest, I'm feeling a bit overwhelmed with all these tasks.", hinglish: '"Bahut tension / load ho gaya hai" ko naturally bolne ka tarika.' },
          { phrase: "That's such a relief!", example: "Oh, the issue is fixed? That's such a relief!", hinglish: '"Jaan mein jaan aayi / chalo acha hua!" ka exact English.' }
        ],
        repeatSentences: [
          "I'm really looking forward to catching up with everyone this weekend.",
          "To be honest, I felt a bit overwhelmed earlier, but I'm fine now.",
          "That's such a relief—I was worried we might miss the deadline!"
        ],
        guidedPrompts: [
          { starter: "This week, I'm really looking forward to ___.", hint: "Share something exciting coming up." },
          { starter: "Sometimes I feel a bit overwhelmed when ___.", hint: "Express stress honestly and calmly." },
          { starter: "It was such a relief when ___ finally happened.", hint: "Describe a moment when a worry ended." }
        ],
        miniConversation: {
          openingQuestion: "Hey! Honestly speaking, how have you been feeling this week—energized, tired, or a bit overwhelmed?",
          hints: [
            "To be honest, I've been feeling a bit busy, but mostly positive.",
            "I'm feeling pretty energized because I'm making progress on my goals.",
            "Earlier I felt overwhelmed, but now I'm much more relaxed."
          ],
          questions: [
            "I totally get that! What's one thing you're really looking forward to soon?",
            "Nice! Can you remember a recent moment when you thought, 'That's such a relief!'?",
            "Great job expressing your feelings so naturally!"
          ]
        }
      }
    ]
  },
  {
    id: 'mod-3',
    slug: 'workplace-office',
    order_index: 3,
    title: 'Module 3: Workplace & Office Communication',
    subtitle: 'Standup updates, meetings, smart questions & explaining delays',
    icon: '💼',
    color: '#0284c7',
    difficulty: 'intermediate',
    lessons: [
      {
        id: 'les-3-1',
        order_index: 1,
        title: 'Crisp Daily Standup Updates',
        description: 'Give clear, confident 30-second work updates in office calls.',
        duration_minutes: 6,
        difficulty: 'intermediate',
        xp_reward: 70,
        phrases: [
          { phrase: "Yesterday, I wrapped up...", example: "Yesterday, I wrapped up the login screen and tested it.", hinglish: '"Wrapped up" matlab kaam successfully finish kar diya.' },
          { phrase: "Today, my main focus is...", example: "Today, my main focus is fixing the API integration.", hinglish: 'Clear batata hai ki aaj aap kis cheez par kaam kar rahe ho.' },
          { phrase: "No blockers on my end right now.", example: "Everything is on track—no blockers on my end right now.", hinglish: 'Standup end karne ka sabse professional sentence.' }
        ],
        repeatSentences: [
          "Good morning everyone! Yesterday I wrapped up the user dashboard.",
          "Today my main focus is testing the payment flow and fixing minor bugs.",
          "Everything is moving smoothly with no blockers on my end."
        ],
        guidedPrompts: [
          { starter: "Yesterday, I wrapped up ___ and shared it with ___.", hint: "Give a quick past update." },
          { starter: "Today, my main focus is ___.", hint: "State your top priority clearly." },
          { starter: "Right now, I have no blockers / I need quick help with ___.", hint: "Close your standup cleanly." }
        ],
        miniConversation: {
          openingQuestion: "Good morning! We're starting our daily standup. Could you share your quick update for yesterday and today?",
          hints: [
            "Good morning! Yesterday I wrapped up my main task, and today my focus is testing.",
            "Hi team! Yesterday I worked on the report, and today I'll finish the final review.",
            "Morning! Everything is on track and there are no blockers on my end."
          ],
          questions: [
            "Thanks for the clear update! Do you expect to finish today's task by end of day?",
            "Got it. Is there anything you need from the team to stay on track?",
            "Awesome—let's catch up if anything comes up!"
          ]
        }
      },
      {
        id: 'les-3-2',
        order_index: 2,
        title: 'Asking Smart Questions in Meetings',
        description: 'Speak up confidently in group meetings and clarify requirements.',
        duration_minutes: 6,
        difficulty: 'intermediate',
        xp_reward: 70,
        phrases: [
          { phrase: "Just to make sure we're on the same page...", example: "Just to make sure we're on the same page, is Friday the final deadline?", hinglish: 'Confusion door karne ka sabse smart aur polite tarika.' },
          { phrase: "Could I jump in with a quick question?", example: "Sorry to interrupt—could I jump in with a quick question?", hinglish: 'Meeting mein beech mein bolne ka professional tarika.' },
          { phrase: "Could you walk us through...?", example: "Could you walk us through the next steps briefly?", hinglish: '"Explain karo" bolne ka zyada corporate aur smooth version.' }
        ],
        repeatSentences: [
          "Could I jump in with a quick question before we move on?",
          "Just to make sure we're on the same page, who owns this task?",
          "Could you walk us through the timeline one more time?"
        ],
        guidedPrompts: [
          { starter: "Could I jump in with a quick question about ___?", hint: "Practice interrupting politely." },
          { starter: "Just to make sure we're on the same page, should we ___?", hint: "Confirm a decision." },
          { starter: "Could you walk us through how ___ will work?", hint: "Ask for a clear explanation." }
        ],
        miniConversation: {
          openingQuestion: "We're planning to launch the new feature next Monday with a smaller scope. Any questions before we wrap up?",
          hints: [
            "Could I jump in with a quick question about the testing timeline?",
            "Just to make sure we're on the same page, which features are included in Monday's launch?",
            "Could you walk us through the priorities for this week?"
          ],
          questions: [
            "Great question! We'll finish testing by Thursday evening. Does that timeline feel realistic to you?",
            "Makes sense. Would you like to share a quick recap note after this call?",
            "Brilliant—you handled that meeting like a pro!"
          ]
        }
      },
      {
        id: 'les-3-3',
        order_index: 3,
        title: 'Explaining Delays & Blockers Professionally',
        description: 'Communicate delays honestly without sounding defensive or nervous.',
        duration_minutes: 6,
        difficulty: 'intermediate',
        xp_reward: 75,
        phrases: [
          { phrase: "I wanted to give you an early heads-up...", example: "I wanted to give you an early heads-up that this task may take an extra day.", hinglish: 'Last minute surprise dene ke bajay pehle inform karna ("heads-up").' },
          { phrase: "We ran into an unexpected issue with...", example: "We ran into an unexpected issue with the server setup.", hinglish: '"Problem aa gayi" bolne ka calm aur professional way.' },
          { phrase: "Here's my plan to get it back on track...", example: "Here's my plan to get it back on track by tomorrow afternoon.", hinglish: 'Sirf problem nahi, solution bhi saath mein batana.' }
        ],
        repeatSentences: [
          "I wanted to give you an early heads-up about a slight delay.",
          "We ran into an unexpected issue with the data import this morning.",
          "Here's my plan to get everything back on track by tomorrow noon."
        ],
        guidedPrompts: [
          { starter: "I wanted to give you an early heads-up that ___ might be delayed by ___.", hint: "Be clear and calm." },
          { starter: "We ran into an unexpected issue with ___, so I am currently ___.", hint: "Explain cause + action." },
          { starter: "To get this back on track, I will ___ by ___.", hint: "Give a realistic new ETA." }
        ],
        miniConversation: {
          openingQuestion: "Hey! Checking in on the client report that was due at 4 PM today—are we still on track?",
          hints: [
            "I wanted to give you an early heads-up that it will take two extra hours.",
            "We ran into an unexpected issue with the numbers, so I'm double-checking them now.",
            "Here's my plan: I'll finish verifying and send it to you by 6 PM."
          ],
          questions: [
            "Thanks for letting me know early! What caused the hiccup?",
            "Understood. Is 6 PM a solid commitment, or do you need any help?",
            "Appreciate the transparency—keep me posted!"
          ]
        }
      }
    ]
  },
  {
    id: 'mod-4',
    slug: 'confidence-opinions',
    order_index: 4,
    title: 'Module 4: Confidence & Opinion Building',
    subtitle: 'Agreeing/disagreeing politely, storytelling & describing experiences',
    icon: '🔥',
    color: '#7c3aed',
    difficulty: 'intermediate',
    lessons: [
      {
        id: 'les-4-1',
        order_index: 1,
        title: 'Agreeing & Disagreeing Politely',
        description: 'Share strong opinions respectfully in debates and discussions.',
        duration_minutes: 6,
        difficulty: 'intermediate',
        xp_reward: 75,
        phrases: [
          { phrase: "I see where you're coming from, however...", example: "I see where you're coming from, however I think balance is key.", hinglish: '"You are wrong" bolne ke bajay pehle unka point acknowledge karo!' },
          { phrase: "That's a fair point, and I'd also add...", example: "That's a fair point, and I'd also add that consistency matters most.", hinglish: 'Agree karke apna smart point jodne ka tarika.' },
          { phrase: "From my perspective...", example: "From my perspective, remote work boosts productivity.", hinglish: 'Confidently apna nazariya rakhna.' }
        ],
        repeatSentences: [
          "I see where you're coming from, however I look at it slightly differently.",
          "That's a really fair point, and I'd also add one more thing.",
          "From my perspective, practical experience teaches more than theory."
        ],
        guidedPrompts: [
          { starter: "From my perspective, social media is helpful because ___, however ___.", hint: "Show both sides smoothly." },
          { starter: "I see where you're coming from, however I feel that ___.", hint: "Practice polite disagreement." },
          { starter: "That's a fair point, and I'd also add that ___.", hint: "Build on an idea." }
        ],
        miniConversation: {
          openingQuestion: "Let's debate! Some people say working from an office is always better than working from home. What's your perspective?",
          hints: [
            "I see where you're coming from, however remote work saves commuting time.",
            "From my perspective, a hybrid model gives the best of both worlds.",
            "That's a fair point, and I'd also add that team bonding is easier in person."
          ],
          questions: [
            "Interesting! What if a manager feels people get distracted at home—how would you respond politely?",
            "Well said! Do you think AI tools will replace jobs or create new ones?",
            "You sound super clear and persuasive!"
          ]
        }
      },
      {
        id: 'les-4-2',
        order_index: 2,
        title: 'Telling Short Engaging Stories',
        description: 'Narrate past memories with smooth transitions and past tense.',
        duration_minutes: 6,
        difficulty: 'intermediate',
        xp_reward: 75,
        phrases: [
          { phrase: "I still remember the time when...", example: "I still remember the time when we missed our train by two minutes!", hinglish: 'Koi purana kissa shuru karne ka mast hook.' },
          { phrase: "All of a sudden...", example: "All of a sudden, it started pouring rain without warning.", hinglish: '"Achanak se" bolne ka engaging tarika.' },
          { phrase: "Looking back, it taught me...", example: "Looking back, it taught me to always stay calm under pressure.", hinglish: 'Story ko meaningful ending dena.' }
        ],
        repeatSentences: [
          "I still remember the time when I gave my very first presentation.",
          "All of a sudden, the power went out right in the middle of our trip.",
          "Looking back, it was funny and taught me a valuable lesson."
        ],
        guidedPrompts: [
          { starter: "I still remember the time when I went to ___ with ___.", hint: "Set the scene in past tense." },
          { starter: "Everything was going fine, and then all of a sudden ___.", hint: "Add the twist or main moment." },
          { starter: "Looking back, that moment taught me ___.", hint: "Wrap up with a takeaway." }
        ],
        miniConversation: {
          openingQuestion: "Tell me a short story! What's a memorable trip, funny moment, or challenge you still remember?",
          hints: [
            "I still remember the time when my friends and I went on a spontaneous trip.",
            "Last year I had a funny experience during a college event.",
            "I remember being super nervous before my first interview."
          ],
          questions: [
            "Ooh, what happened next? Was there any unexpected twist?",
            "Haha, how did you handle it in that moment?",
            "Looking back, what did that experience teach you?"
          ]
        }
      },
      {
        id: 'les-4-3',
        order_index: 3,
        title: 'Describing Experiences, Movies & Food',
        description: 'Use vivid adjectives instead of repeating "very good" or "nice".',
        duration_minutes: 5,
        difficulty: 'intermediate',
        xp_reward: 70,
        phrases: [
          { phrase: "What really stood out to me was...", example: "What really stood out to me was the background music and acting.", hinglish: '"Mujhe sabse zyada pasand aaya" ka fluent version.' },
          { phrase: "It totally exceeded my expectations.", example: "The little cafe looked simple, but the food totally exceeded my expectations.", hinglish: 'Umeed se kahin zyada acha nikalna.' },
          { phrase: "I'd definitely recommend it to anyone who...", example: "I'd definitely recommend it to anyone who loves thrillers.", hinglish: 'Recommendation dene ka crisp tarika.' }
        ],
        repeatSentences: [
          "What really stood out to me was how inspiring the story felt.",
          "Honestly, the restaurant totally exceeded my expectations.",
          "I'd definitely recommend this movie to anyone who enjoys comedy."
        ],
        guidedPrompts: [
          { starter: "Recently I watched / tried ___, and what really stood out to me was ___.", hint: "Pick a movie, app, or dish." },
          { starter: "At first I wasn't sure, but it totally exceeded my expectations because ___.", hint: "Explain why it surprised you." },
          { starter: "I'd definitely recommend it to anyone who ___.", hint: "Say who would enjoy it." }
        ],
        miniConversation: {
          openingQuestion: "Have you watched a great movie, web series, or eaten amazing food recently? Tell me about it!",
          hints: [
            "I recently watched a great movie and what really stood out was the ending.",
            "I tried a new restaurant last weekend and it totally exceeded my expectations.",
            "I've been watching an interesting series that I'd definitely recommend."
          ],
          questions: [
            "Sounds awesome! What really stood out to you the most?",
            "Who would you recommend it to?",
            "Great descriptive vocabulary—you avoided saying just 'good'!"
          ]
        }
      }
    ]
  },
  {
    id: 'mod-5',
    slug: 'interviews-real-life',
    order_index: 5,
    title: 'Module 5: Interviews & Real-Life Scenarios',
    subtitle: 'Self-introduction, strengths/weaknesses, travel & shopping',
    icon: '🎯',
    color: '#db2777',
    difficulty: 'advanced',
    lessons: [
      {
        id: 'les-5-1',
        order_index: 1,
        title: 'Winning Interview Self-Introduction',
        description: 'Deliver a crisp 45-second "Tell me about yourself" answer.',
        duration_minutes: 7,
        difficulty: 'intermediate',
        xp_reward: 85,
        phrases: [
          { phrase: "I have a strong background in...", example: "I have a strong background in building web apps and solving user problems.", hinglish: 'Present + Past skill summary ek line mein.' },
          { phrase: "Recently, I've been focusing on...", example: "Recently, I've been focusing on AI tools and full-stack development.", hinglish: 'Dikhata hai ki aap actively grow kar rahe ho.' },
          { phrase: "What excites me about this role is...", example: "What excites me about this role is the chance to work on real-world impact.", hinglish: 'Interview intro ko job se connect karna.' }
        ],
        repeatSentences: [
          "Thank you for having me. I have a strong background in problem-solving and technology.",
          "Recently, I've been focusing on building practical projects and sharpening my communication.",
          "What excites me about this role is the opportunity to learn and contribute fast."
        ],
        guidedPrompts: [
          { starter: "Hi, I'm ___, and I have a strong background in ___.", hint: "Start confident and warm." },
          { starter: "Recently, I've been focusing on ___ where I achieved / built ___.", hint: "Mention 1 concrete project or win." },
          { starter: "What excites me about this opportunity is ___.", hint: "Connect your goals to the role." }
        ],
        miniConversation: {
          openingQuestion: "Welcome to the interview! To start off, could you tell me a little about yourself?",
          hints: [
            "Thank you for having me! I have a strong background in... and recently I've been focusing on...",
            "Sure! I'm passionate about learning and recently built a real project that...",
            "What excites me about this role is the chance to grow and deliver value."
          ],
          questions: [
            "That was a very structured intro! Can you tell me about one project you're most proud of?",
            "Impressive! Why are you looking for this next step in your career?",
            "Well done—calm, clear, and interview-ready!"
          ]
        }
      },
      {
        id: 'les-5-2',
        order_index: 2,
        title: 'Strengths & Weaknesses Like a Pro',
        description: 'Answer tricky HR behavioral questions honestly and strategically.',
        duration_minutes: 6,
        difficulty: 'advanced',
        xp_reward: 90,
        phrases: [
          { phrase: "One of my biggest strengths is...", example: "One of my biggest strengths is staying calm and breaking big problems into small steps.", hinglish: 'Strength ke saath hamesha ek real example do.' },
          { phrase: "An area I'm actively improving is...", example: "An area I'm actively improving is public speaking, so I practice aloud every day.", hinglish: '"My weakness is..." se zyada positive lagta hai "An area I am actively improving is..."!' },
          { phrase: "To overcome this, I started...", example: "To overcome this, I started using checklists and setting daily priorities.", hinglish: 'Growth mindset dikhata hai.' }
        ],
        repeatSentences: [
          "One of my biggest strengths is staying calm and organized under tight deadlines.",
          "An area I'm actively improving is speaking concisely during group meetings.",
          "To overcome this, I started preparing three bullet points before every call."
        ],
        guidedPrompts: [
          { starter: "One of my biggest strengths is ___, for example when I ___.", hint: "Give a strength + quick proof." },
          { starter: "An area I'm actively improving is ___.", hint: "Pick a real, honest skill." },
          { starter: "To overcome this, I started ___ and it has really helped.", hint: "Show the action you're taking." }
        ],
        miniConversation: {
          openingQuestion: "In interviews, HR always asks this: what would you say is your biggest strength?",
          hints: [
            "One of my biggest strengths is consistency and learning new tools quickly.",
            "I'm really good at staying calm under pressure and solving tricky problems.",
            "My biggest strength is collaborating well with teammates."
          ],
          questions: [
            "Great! And what's one weakness or area you're currently working to improve?",
            "Love that you shared how you're improving it! How do you handle constructive feedback?",
            "That's an A+ behavioral interview answer!"
          ]
        }
      },
      {
        id: 'les-5-3',
        order_index: 3,
        title: 'Travel, Airport & Shopping Fluency',
        description: 'Handle check-ins, hotel requests, and shopping conversations effortlessly.',
        duration_minutes: 5,
        difficulty: 'beginner',
        xp_reward: 70,
        phrases: [
          { phrase: "Could I get a window seat if available?", example: "Hi, I'm checking in for flight AI-202. Could I get a window seat if available?", hinglish: 'Airport check-in par polite preference bolna.' },
          { phrase: "Do you have this in another size / color?", example: "Excuse me, I like this jacket—do you have it in medium?", hinglish: 'Shopping ke time natural question.' },
          { phrase: "Could I check the final bill, please?", example: "Everything was great! Could I check the final bill, please?", hinglish: 'Restaurant ya hotel checkout ke liye.' }
        ],
        repeatSentences: [
          "Hi, I have a flight to Mumbai—could I get a window seat if available?",
          "Excuse me, do you have this shirt in a larger size or darker color?",
          "Thank you, everything was wonderful. Could we get the bill, please?"
        ],
        guidedPrompts: [
          { starter: "Hi, I'm checking in for my flight to ___. Could I get ___?", hint: "Practice airport check-in." },
          { starter: "Excuse me, I really like this ___. Do you have it in ___?", hint: "Practice shopping." },
          { starter: "Could I check ___? Also, do you accept card or UPI?", hint: "Practice checkout." }
        ],
        miniConversation: {
          openingQuestion: "Welcome to the check-in desk! May I have your destination and seat preference today?",
          hints: [
            "Hi! I'm flying to Bengaluru. Could I get a window seat if available?",
            "Hello! I have one suitcase to check in, and an aisle seat would be great.",
            "Sure, here is my boarding pass. Which gate does the flight leave from?"
          ],
          questions: [
            "Window seat 14A is yours! Are you checking in any bags today?",
            "All set—Gate 12! Now imagine you're at a shop and like a pair of shoes—how will you ask for your size?",
            "Smooth and confident! You're ready for real-world travel!"
          ]
        }
      }
    ]
  }
];

module.exports = { MODULES_SEED };
