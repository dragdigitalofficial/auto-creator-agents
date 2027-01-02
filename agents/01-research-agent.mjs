import path from 'node:path';
import { loadConfig, parseArgs } from './lib/config.mjs';
import { generateStructuredJson } from './lib/llm.mjs';
import {
  createRunId,
  ensureRunDir,
  getRosterPath,
  readAnalytics,
  readHistory,
  readJson,
  writeJson,
} from './lib/state.mjs';

const AI_TOOL_STACKS = [
  {
    key: 'stack-research-decks-study',
    hookStyle: 'time-saved',
    title: '3 Free AI Tools That Replace 5 Hours of Work',
    hookHeadline: 'Stop Doing Work\nManually.',
    hookSub: '3 free AI tools that finish hours of work in seconds.',
    tools: [
      {
        name: 'Perplexity',
        role: 'LIVE RESEARCH',
        accent: '#38bdf8',
        query: 'Best AI SaaS tools with recurring affiliate programs',
        bullets: [
          { source: '[1] Forbes', text: 'Compare 20–40% recurring SaaS payouts' },
          { source: '[2] G2', text: 'Verified creator reviews & live pricing' },
          { source: '[3] Live Web', text: 'Direct inline citations—zero tab clutter' },
        ],
        stat: '20 TABS → 1 CITED ANSWER',
      },
      {
        name: 'Gamma',
        role: 'INSTANT DECKS',
        accent: '#a78bfa',
        query: 'Raw bullet notes → polished presentation deck',
        bullets: [
          { source: 'SLIDE 01', text: 'Creator Growth Stack' },
          { source: 'SLIDE 02', text: '3-Step AI Workflow' },
          { source: 'SLIDE 03', text: 'Monetization Roadmap' },
        ],
        stat: '1 PROMPT → FULL DECK IN 28S',
      },
      {
        name: 'NotebookLM',
        role: 'STUDY & AUDIO',
        accent: '#34d399',
        query: '48-Page PDF + 1h YouTube Video',
        bullets: [
          { source: '✓', text: 'Custom Study Guide & Briefing Doc' },
          { source: '✓', text: 'Exact Source Quotes & Timestamps' },
          { source: '✓', text: 'Podcast-Style Audio Overview' },
        ],
        stat: 'PDF + VIDEO → AUDIO BRIEFING',
      },
    ],
    script:
      'Stop wasting hours doing work AI can finish in thirty seconds. First, Perplexity. Instead of opening twenty browser tabs, ask one question and get a live, cited answer in seconds. Second, Gamma. Paste messy notes or a single prompt, and it builds a clean presentation deck automatically. Third, NotebookLM. Drop in any PDF or YouTube link, and it turns it into a custom study guide and audio summary. Save this before you lose it, and comment STACK if you want all three links sent to your DMs.',
    boundaryWords: ['Stop', 'First', 'Second', 'Third', 'Save'],
  },
  {
    key: 'stack-video-voice-automation',
    hookStyle: 'gatekeep',
    title: '3 AI Tools Behind Faceless Viral Channels',
    hookHeadline: 'Faceless Pages\nRun on This.',
    hookSub: 'The exact 3-tool stack automating viral Reels daily.',
    tools: [
      {
        name: 'Kling AI',
        role: 'CINEMATIC VIDEO',
        accent: '#38bdf8',
        query: 'Animate static anime keyframe → dynamic sword clash',
        bullets: [
          { source: '[1] I2V', text: 'Turns consistent character art into motion' },
          { source: '[2] Camera', text: 'Low-angle tracking & impact speed lines' },
          { source: '[3] 9:16', text: 'Vertical Reels framing straight out' },
        ],
        stat: 'STATIC ART → MOTION REEL',
      },
      {
        name: 'ElevenLabs',
        role: 'NEURAL VOICE',
        accent: '#a78bfa',
        query: 'Dramatic trailer narrator at fast pacing',
        bullets: [
          { source: 'VOICE 01', text: 'Deep Anime Narrator' },
          { source: 'VOICE 02', text: 'Punchy Tech Creator' },
          { source: 'SFX AI', text: 'Custom Sword & Bass Hits' },
        ],
        stat: 'SCRIPT → STUDIO VOICE IN 10S',
      },
      {
        name: 'ManyChat',
        role: 'DM FUNNEL',
        accent: '#34d399',
        query: 'Auto-send affiliate links on comment keyword',
        bullets: [
          { source: '✓', text: 'Instant DM when viewers comment keyword' },
          { source: '✓', text: 'Boosts Reel reach via comment velocity' },
          { source: '✓', text: 'Turns 0-follower views into commissions' },
        ],
        stat: 'COMMENTS → AUTOMATIC SALES',
      },
    ],
    script:
      'Nobody talks about the three AI tools powering faceless viral pages right now. First, Kling. Upload one anime or product keyframe, and it generates smooth cinematic motion for Reels. Second, ElevenLabs. Type any script and get studio-level voiceovers and custom impact sound effects in seconds. Third, ManyChat. Whenever someone comments a keyword, it automatically DMs your affiliate links on autopilot. Save this stack right now, and comment STACK to get all three links straight in your DMs.',
    boundaryWords: ['Nobody', 'First', 'Second', 'Third', 'Save'],
  },
  {
    key: 'stack-research-workflow-newsletter',
    hookStyle: 'result-first',
    title: 'Turn 1 Idea Into 30 Days of Content',
    hookHeadline: 'One Idea.\n30 Days Posted.',
    hookSub: 'How automated creator systems never run out of scripts.',
    tools: [
      {
        name: 'GitHub Actions',
        role: 'FREE CRON',
        accent: '#38bdf8',
        query: 'Daily scheduled multi-agent video factory',
        bullets: [
          { source: '[1] Cron', text: 'Runs every morning without touching your PC' },
          { source: '[2] Secrets', text: 'Stores platform API keys encrypted safely' },
          { source: '[3] Free', text: 'Public repo gets free Linux runner minutes' },
        ],
        stat: '0 MANUAL DECISIONS DAILY',
      },
      {
        name: 'Gemini API',
        role: 'SCRIPT BRAIN',
        accent: '#a78bfa',
        query: 'Pick winning hook from live analytics JSON',
        bullets: [
          { source: 'AGENT 01', text: 'Researches fresh trends daily' },
          { source: 'AGENT 02', text: 'Avoids duplicate matchups' },
          { source: 'AGENT 03', text: 'Optimizes viral CTAs' },
        ],
        stat: 'ANALYTICS → BETTER SCRIPTS',
      },
      {
        name: 'FFmpeg',
        role: 'AUTO RENDER',
        accent: '#34d399',
        query: '1080x1920 H.264 + AAC stereo pipeline',
        bullets: [
          { source: '✓', text: 'Word-synced safe-zone captions burned in' },
          { source: '✓', text: 'Balances voiceover, music bed & SFX' },
          { source: '✓', text: 'Ready for Shorts, IG & FB simultaneously' },
        ],
        stat: 'CODE → READY-TO-POST MP4',
      },
    ],
    script:
      'I turned one idea into thirty days of auto-posted videos without editing a single frame. First, GitHub Actions. It runs your content agents on a daily schedule completely free on a public repo. Second, Gemini API. It reads your analytics, skips repeated topics, and writes tighter hooks every single day. Third, FFmpeg. It renders crisp vertical video with synced captions, music, and sound effects ready for every platform. Save this blueprint, and comment STACK if you want the full setup links in your DMs.',
    boundaryWords: ['I', 'First', 'Second', 'Third', 'Save'],
  },
];

const ANIME_NICHE_TERMS = [
  'anime', 'manga', 'solo leveling', 'jujutsu', 'jjk', 'one piece', 'dragon ball',
  'demon slayer', 'bleach', 'naruto', 'chainsaw man', 'crunchyroll', 'shonen',
  'fight', 'season', 'episode', 'finale', 'hunter', 'demon', 'samurai', 'ninja',
  'kaiju', 'attack on titan', 'my hero', 'sakuga', 'mappa', 'ufotable', 'isekai',
];

const AI_NICHE_TERMS = [
  'ai', 'chatgpt', 'openai', 'gemini', 'claude', 'anthropic', 'gpt', 'llm',
  'agent', 'automation', 'kling', 'sora', 'veo', 'runway', 'midjourney',
  'perplexity', 'notebooklm', 'gamma', 'elevenlabs', 'manychat', 'copilot',
  'deepseek', 'nvidia', 'tool', 'model', 'video', 'voice', 'coding', 'app',
];

const DEBATE_TERMS = [
  'strongest', 'vs', 'versus', 'ranked', 'better', 'beats', 'top ', 'best',
  'worst', 'who ', 'fight', 'battle', 'masterpiece', '10/10', 'overrated',
  'underrated', 'outperforms', 'destroy', 'winner', 'tier',
];

const CURIOSITY_TERMS = [
  'new', 'free', 'secret', 'caught', 'returns', 'finale', 'replaces', 'stolen',
  'drops', 'viral', 'dumber', 'smarter', 'shocking', 'first', 'leak', 'breaking',
  '2026', '2027', 'forget', 'warning', 'banned', 'hack', 'spots', 'copied',
];

const MAGNET_TERMS = [
  'solo leveling', 'jujutsu', 'jjk', 'one piece', 'dragon ball', 'demon slayer',
  'crunchyroll', 'netflix', 'chatgpt', 'gemini', 'claude', 'openai', 'kling',
  'sora', 'apple', 'google', 'nvidia', 'elon musk', 'anthropic', 'ai tool',
  'ai agent', 'tesla', 'mappa',
];

const NOISE_TERMS = [
  'appetizer', 'recipe', 'weather', 'score', 'injury', 'obituary',
  'stock price', 'dividend', 'patch notes', 'horoscope', 'coupon', 'wedding',
  'funeral', 'traffic', 'lottery',
];

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&apos;|&#39;|&#x27;/gi, "'")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, '');
}

function cleanHeadline(raw) {
  let text = decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim();
  // Strip trailing publisher attribution like " - Comic Book Resources"
  text = text.replace(/\s+[-–—|]\s+[A-Za-z0-9 .,'&]{2,45}$/, '').trim();
  // Collapse fancy quotes
  text = text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  return text.slice(0, 110);
}

function extractRssTitles(xml, source, limit = 12) {
  const items = [];
  const itemMatches = [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)];
  for (const m of itemMatches.slice(0, limit)) {
    const tMatch = m[1].match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (!tMatch) continue;
    const cleaned = cleanHeadline(tMatch[1]);
    if (cleaned.length >= 12) items.push({ source, topic: cleaned });
  }
  return items;
}

function normalizeTrendKey(topic) {
  return String(topic || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);
}

function makeShortTopic(topic, maxWords = 7) {
  const trailingStopwords = new Set([
    'of', 'for', 'and', 'or', 'the', 'a', 'an', 'to', 'in', 'on', 'with',
    'at', 'by', 'as', 'from', 'that', 'is', 'are', 'but', 'into', 'over', 'about',
  ]);
  const cleaned = String(topic || '')
    .replace(/["']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').slice(0, maxWords);
  while (words.length > 2) {
    const last = words[words.length - 1].replace(/[,:;.\-–—!?]+$/, '').toLowerCase();
    if (trailingStopwords.has(last)) {
      words.pop();
    } else {
      break;
    }
  }
  let slice = words.join(' ').replace(/[,:;.\-–—!?]+$/, '').trim();
  if (slice.length > 52) {
    slice = slice.slice(0, 49).replace(/\s+\S*$/, '').replace(/[,:;.\-–—!?]+$/, '').trim();
  }
  return slice;
}

function makeTrendTag(shortTopic, fallback) {
  const up = String(shortTopic || '').toUpperCase().replace(/[^A-Z0-9 :\-&/]/g, '').trim();
  if (!up || up.length < 4) return fallback;
  const maxBody = 22;
  const body = up.length > maxBody ? up.slice(0, maxBody).replace(/\s+\S*$/, '').trim() : up;
  return `TRENDING: ${body || up.slice(0, maxBody)}`;
}

function scoreTrendVirality(item, mode, usedTrendKeys) {
  const lower = item.topic.toLowerCase();
  const key = normalizeTrendKey(item.topic);
  let score = 0;
  const reasons = [];

  if (usedTrendKeys.has(key)) {
    return { ...item, trendKey: key, viralScore: -100, reasons: ['already-used'] };
  }

  for (const bad of NOISE_TERMS) {
    if (lower.includes(bad)) {
      return { ...item, trendKey: key, viralScore: -50, reasons: [`noise:${bad}`] };
    }
  }

  const nicheTerms = mode === 'anime-fight' ? ANIME_NICHE_TERMS : AI_NICHE_TERMS;
  const nicheHit = nicheTerms.find((t) => lower.includes(t));
  if (nicheHit) {
    score += 30;
    reasons.push(`niche:${nicheHit}`);
  } else if (item.source === 'google-trends') {
    return { ...item, trendKey: key, viralScore: 0, reasons: ['off-niche'] };
  }

  const debateHit = DEBATE_TERMS.find((t) => lower.includes(t));
  if (debateHit) {
    score += 25;
    reasons.push(`debate:${debateHit.trim()}`);
  }

  const curiosityHit = CURIOSITY_TERMS.find((t) => lower.includes(t));
  if (curiosityHit) {
    score += 20;
    reasons.push(`curiosity:${curiosityHit}`);
  }

  const magnetHit = MAGNET_TERMS.find((t) => lower.includes(t));
  if (magnetHit) {
    score += 20;
    reasons.push(`magnet:${magnetHit}`);
  }

  if (item.source === 'gnews-anime' || item.source === 'gnews-ai') {
    score += 10;
  }

  return {
    ...item,
    trendKey: key,
    viralScore: Math.max(0, Math.min(100, score)),
    reasons,
  };
}

async function fetchTrendSignals() {
  const animeTrends = [];
  const techTrends = [];
  const generalTrends = [];
  const headers = { 'User-Agent': 'auto-creator-agents/1.0 (trend-research)' };

  const tasks = [
    // 1. Google News Anime Viral RSS (works reliably on GitHub Actions)
    (async () => {
      try {
        const res = await fetch(
          'https://news.google.com/rss/search?q=anime+fight+OR+anime+episode+OR+Jujutsu+Kaisen+OR+Solo+Leveling+OR+One+Piece+when:3d&hl=en-US&gl=US&ceid=US:en',
          { headers, signal: AbortSignal.timeout(4500) }
        );
        if (res.ok) animeTrends.push(...extractRssTitles(await res.text(), 'gnews-anime', 12));
      } catch {}
    })(),
    // 2. Anime News Network RSS
    (async () => {
      try {
        const res = await fetch('https://www.animenewsnetwork.com/all/rss.xml?ann-edition=us', {
          headers,
          signal: AbortSignal.timeout(4500),
        });
        if (res.ok) animeTrends.push(...extractRssTitles(await res.text(), 'ann-rss', 10));
      } catch {}
    })(),
    // 3. Google News AI Viral RSS
    (async () => {
      try {
        const res = await fetch(
          'https://news.google.com/rss/search?q=AI+tool+OR+ChatGPT+OR+Gemini+OR+Claude+OR+AI+video+when:2d&hl=en-US&gl=US&ceid=US:en',
          { headers, signal: AbortSignal.timeout(4500) }
        );
        if (res.ok) techTrends.push(...extractRssTitles(await res.text(), 'gnews-ai', 12));
      } catch {}
    })(),
    // 4. Hacker News front page
    (async () => {
      try {
        const res = await fetch('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=15', {
          headers,
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          const data = await res.json();
          for (const hit of data?.hits || []) {
            if (hit?.title) techTrends.push({ source: 'hackernews', topic: cleanHeadline(hit.title) });
          }
        }
      } catch {}
    })(),
    // 5. Google Trends US Daily RSS (strictly niche-filtered during scoring)
    (async () => {
      try {
        const res = await fetch('https://trends.google.com/trending/rss?geo=US', {
          headers,
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) generalTrends.push(...extractRssTitles(await res.text(), 'google-trends', 10));
      } catch {}
    })(),
  ];

  await Promise.all(tasks);

  const all = [
    ...animeTrends.slice(0, 6).map((x) => x.topic),
    ...techTrends.slice(0, 6).map((x) => x.topic),
    ...generalTrends.slice(0, 4).map((x) => x.topic),
  ].slice(0, 14);

  return { animeTrends, techTrends, generalTrends, all };
}

function selectViralTrend(mode, trendBundle, historyRuns) {
  const usedTrendKeys = new Set(
    historyRuns
      .map((r) => normalizeTrendKey(r.trendTopic || r.trendInspiration?.topic || ''))
      .filter(Boolean)
  );

  const pool =
    mode === 'anime-fight'
      ? [...trendBundle.animeTrends, ...trendBundle.generalTrends]
      : [...trendBundle.techTrends, ...trendBundle.generalTrends];

  const scored = pool
    .map((item) => scoreTrendVirality(item, mode, usedTrendKeys))
    .filter((item) => item.viralScore >= 50)
    .sort((a, b) => b.viralScore - a.viralScore);

  const winner = scored[0];
  if (winner) {
    const shortTopic = makeShortTopic(winner.topic, 7);
    const fallbackTag = mode === 'anime-fight' ? 'ORIGINAL ANIME DUEL' : '30-SECOND AI STACK';
    return {
      source: winner.source,
      topic: winner.topic,
      shortTopic,
      trendTag: makeTrendTag(shortTopic, fallbackTag),
      viralScore: winner.viralScore,
      reasons: winner.reasons,
      topCandidates: scored.slice(0, 3).map((x) => `${x.topic} (score=${x.viralScore})`),
    };
  }

  // Evergreen high-viral fallback only when live feeds are unreachable or all gated out
  if (mode === 'anime-fight') {
    return {
      source: 'evergreen-viral',
      topic: 'Strongest Anime Fight Debates — Original Crossover Duel',
      shortTopic: 'Strongest Anime Fight Debates',
      trendTag: 'ORIGINAL ANIME DUEL',
      viralScore: 55,
      reasons: ['evergreen-fallback'],
      topCandidates: [],
    };
  }
  return {
    source: 'evergreen-viral',
    topic: 'AI Tools Replacing Hours of Daily Creator Work',
    shortTopic: 'AI Tools Replacing Busywork',
    trendTag: '30-SECOND AI STACK',
    viralScore: 55,
    reasons: ['evergreen-fallback'],
    topCandidates: [],
  };
}

function chooseMode(requestedMode, analytics, history) {
  if (requestedMode === 'anime-fight' || requestedMode === 'ai-tools') {
    return requestedMode;
  }

  const runs = history?.runs || [];
  const scores = analytics?.modeScores || {};
  const aScore = scores['anime-fight']?.score ?? 1.0;
  const tScore = scores['ai-tools']?.score ?? 1.0;

  // Alternate cleanly before analytics accumulate
  if (runs.length === 0) return 'anime-fight';
  if ((scores['anime-fight']?.runs || 0) === 0) return 'anime-fight';
  if ((scores['ai-tools']?.runs || 0) === 0) return 'ai-tools';

  // Keep daily 2-slot cadence balanced: evening UTC slot (>=17) favors ai-tools if underrepresented today
  const today = new Date().toISOString().slice(0, 10);
  const utcHour = new Date().getUTCHours();
  const todayRuns = runs.filter((r) => String(r.createdAt || '').startsWith(today));
  const todayAnime = todayRuns.filter((r) => r.mode === 'anime-fight').length;
  const todayTools = todayRuns.filter((r) => r.mode === 'ai-tools').length;
  if (utcHour >= 17 && todayTools <= todayAnime) return 'ai-tools';
  if (utcHour < 17 && todayAnime <= todayTools) return 'anime-fight';

  // Epsilon-greedy: 80% exploit winning mode, 20% explore alternate
  const explore = Math.random() < 0.2;
  const winner = aScore >= tScore ? 'anime-fight' : 'ai-tools';
  const runnerUp = winner === 'anime-fight' ? 'ai-tools' : 'anime-fight';
  return explore ? runnerUp : winner;
}

function pickFighterPair(roster, historyRuns) {
  const fighters = roster.fighters || [];
  const allPairs = [];
  for (let i = 0; i < fighters.length; i++) {
    for (let j = i + 1; j < fighters.length; j++) {
      const a = fighters[i];
      const b = fighters[j];
      allPairs.push([a, b, `${a.id}-vs-${b.id}`]);
    }
  }
  const usedKeys = new Set(historyRuns.map((r) => r.topicKey).filter(Boolean));
  const fresh = allPairs.find(([, , key]) => !usedKeys.has(key));
  if (fresh) return [fresh[0], fresh[1], fresh[2], null];

  const animeCount = historyRuns.filter((r) => r.mode === 'anime-fight').length;
  const cycle = Math.floor(animeCount / Math.max(1, allPairs.length)) + 1;
  const chosen = allPairs[animeCount % Math.max(1, allPairs.length)];
  return [chosen[0], chosen[1], `${chosen[2]}-s${cycle}`, `Season ${cycle} Rematch`];
}

function pickToolStack(historyRuns) {
  const usedKeys = new Set(historyRuns.map((r) => r.topicKey).filter(Boolean));
  const fresh = AI_TOOL_STACKS.find((s) => !usedKeys.has(s.key));
  if (fresh) return { ...fresh, cycleLabel: null };

  const toolCount = historyRuns.filter((r) => r.mode === 'ai-tools').length;
  const cycle = Math.floor(toolCount / AI_TOOL_STACKS.length) + 1;
  const chosen = AI_TOOL_STACKS[toolCount % AI_TOOL_STACKS.length];
  return { ...chosen, key: `${chosen.key}-s${cycle}`, cycleLabel: `Edition ${cycle}` };
}

function isValidLlmScript(script, title, requiredWords) {
  if (typeof script !== 'string') return false;
  const trimmed = script.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount < 30 || wordCount > 140) return false;
  if (title !== undefined && (typeof title !== 'string' || title.trim().length < 5)) return false;
  const lower = trimmed.toLowerCase();
  return requiredWords.every((w) => lower.includes(w.toLowerCase()));
}

function buildAnimeFallbackBrief({ runId, fighterA, fighterB, topicKey, config, trends, roster }) {
  const voiceCfg = config.voices['anime-fight'];
  const funnel = config.affiliateFunnels['anime-fight'];
  const styleLock = roster.styleLock;

  const isKairoRenji = fighterA.id === 'kairo' && fighterB.id === 'renji';

  const script = isKairoRenji
    ? `Watch Kairo step straight through the flames. ` +
      `First, he rips open a void crater across Tokyo. ` +
      `Next, Renji vaults the overpass in shadow feathers. ` +
      `Look, his crimson eyes ignite. ` +
      `Now, a forty-foot flame titan slams down! ` +
      `Clash! Void versus Crimson Flame — who takes round two?`
    : `Watch ${fighterA.name} step through the smoke against ${fighterB.name}. ` +
      `First, ${fighterA.name} unleashes ${fighterA.ability}. ` +
      `Next, ${fighterB.name} dodges across the neon overpass. ` +
      `Look, his eyes ignite with raw power. ` +
      `Now, ${fighterB.name} summons a colossal ${fighterB.weapon}! ` +
      `Clash! Who takes round two? Comment below!`;

  const scenes = isKairoRenji
    ? [
        {
          id: 'hook',
          boundaryWord: 'Watch',
          badge: 'KAIRO',
          headline: `${fighterA.name} VS ${fighterB.name}`,
          subtext: `${fighterA.title} vs ${fighterB.title}`,
          accentColor: fighterA.accent,
          secondaryColor: fighterB.accent,
          seedImage: 'shot-1.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Medium front 3D cinematic shot of ${fighterA.visual} walking calmly straight toward the camera out of roaring volumetric orange flames and swirling sparks on a rain-slicked Tokyo night street, orange backlight, cool blue reflections on his wet coat.`,
          motionPrompt: 'Smooth slow push-in camera as the silver-haired 3D anime fighter walks calmly forward out of roaring flames, hair and wet black coat swaying in hot wind, glowing embers rising, crisp 3D CGI anime animation, 24fps.',
        },
        {
          id: 'attack',
          boundaryWord: 'First',
          badge: fighterA.ability.toUpperCase(),
          headline: fighterA.name,
          subtext: fighterA.ability,
          accentColor: fighterA.accent,
          secondaryColor: fighterB.accent,
          seedImage: 'shot-2.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Extreme high-angle bird's-eye 3D view of a neon-lit rain-wet Tokyo crosswalk at night, ${fighterA.visual} standing in the center extending one arm toward a blinding cyan-blue volumetric energy sphere tearing up asphalt and bending streetlights inward, debris suspended midair.`,
          motionPrompt: 'Dynamic fast zoom-out from overhead, the cyan-blue 3D energy sphere violently pulses and implodes, cracking asphalt chunks and street debris swirl inward with glowing electric arcs, explosive 3D anime CGI sakuga action.',
        },
        {
          id: 'dodge',
          boundaryWord: 'Next',
          badge: fighterB.name,
          headline: fighterB.name,
          subtext: fighterB.title,
          accentColor: fighterB.accent,
          secondaryColor: fighterA.accent,
          seedImage: 'shot-3.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Dramatic diagonal high-angle 3D shot of ${fighterB.visual} crouching and skidding to a halt atop a wet steel pedestrian overpass at night, dozens of 3D black shadow crows and glowing red embers bursting around him, cyan explosion glowing in the street far below.`,
          motionPrompt: 'Fast sweeping camera pan tracking the black-haired 3D fighter skidding across the wet steel overpass, dark crimson-trimmed cloak whipping violently in wind, black crows and red sparks scatter upward, fluid 3D anime action.',
        },
        {
          id: 'ignite',
          boundaryWord: 'Look',
          badge: 'IGNITION',
          headline: fighterB.name,
          subtext: 'EYES IGNITE',
          accentColor: fighterB.accent,
          secondaryColor: '#ea580c',
          seedImage: 'shot-4.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Extreme 3D cinematic close-up on the face of ${fighterB.visual}, glowing crimson-red eyes igniting with sharp luminous geometric rings, fiery red-orange volumetric aura reflecting on sculpted skin against a blurred dark Tokyo night cityscape.`,
          motionPrompt: 'Intense rapid zoom-in toward his glowing crimson 3D eyes as bright red energy flares outward like lightning, strands of long black hair whipping across his face, fiery aura rippling behind him, crisp 3D anime close-up.',
        },
        {
          id: 'titan',
          boundaryWord: 'Now',
          badge: 'BOSS FORM',
          headline: 'FLAME TITAN',
          subtext: fighterB.ability,
          accentColor: '#ea580c',
          secondaryColor: fighterA.accent,
          seedImage: 'shot-5.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Epic wide 3D scale-contrast shot on a shattered wet neon avenue at night: tiny ${fighterA.visual} standing calmly in the bottom-left street crackling with cyan lightning, facing a colossal 40-foot blazing orange-red 3D skeletal samurai spirit rising above the overpass on the right with ${fighterB.name} floating inside its chest, winding back a massive flaming fist.`,
          motionPrompt: 'Sweeping low-angle dramatic 3D camera arc, the colossal blazing crimson skeletal samurai titan roars with fire trails and swings its massive flaming fist downward toward the cyan-glowing fighter below, shockwaves shaking sparks and shattered glass.',
        },
        {
          id: 'clash',
          boundaryWord: 'Clash',
          badge: 'FINAL CLASH',
          headline: 'WHO WINS?',
          subtext: 'VOID VS CRIMSON FLAME',
          accentColor: fighterA.accent,
          secondaryColor: fighterB.accent,
          seedImage: 'shot-6.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Massive 3D anime clash explosion filling a night Tokyo intersection between wet glass skyscrapers: blinding cyan volumetric lightning colliding head-on with a towering wave of crimson-orange fire, billowing backlit 3D smoke clouds, white-hot impact flash dead-center, floating shattered concrete.`,
          motionPrompt: 'Explosive shockwave camera shake, blinding cyan and crimson volumetric energy erupts outward in fast speed ramp, billowing red-backlit 3D smoke clouds and glowing embers blast straight toward the camera, epic 3D anime climax.',
        },
      ]
    : [
        {
          id: 'hook',
          boundaryWord: 'Watch',
          badge: fighterA.name,
          headline: `${fighterA.name} VS ${fighterB.name}`,
          subtext: `${fighterA.title} vs ${fighterB.title}`,
          accentColor: fighterA.accent,
          secondaryColor: fighterB.accent,
          seedImage: 'shot-1.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Medium front 3D cinematic shot of ${fighterA.visual} walking calmly straight toward the camera out of roaring volumetric energy and swirling sparks on a rain-slicked Tokyo night street.`,
          motionPrompt: `Smooth slow push-in 3D camera as ${fighterA.name} walks forward calmly, hair and coat swaying in wind, glowing embers rising, crisp 3D anime CGI animation.`,
        },
        {
          id: 'attack',
          boundaryWord: 'First',
          badge: fighterA.ability.toUpperCase(),
          headline: fighterA.name,
          subtext: fighterA.ability,
          accentColor: fighterA.accent,
          secondaryColor: fighterB.accent,
          seedImage: 'shot-2.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Extreme high-angle bird's-eye 3D shot over a neon Tokyo intersection: ${fighterA.visual} unleashing ${fighterA.ability} tearing up asphalt and levitating debris with volumetric energy.`,
          motionPrompt: `Fast dramatic overhead zoom-out as ${fighterA.ability} pulses and rips up concrete chunks with glowing shockwave arcs, fluid 3D anime CGI fight.`,
        },
        {
          id: 'dodge',
          boundaryWord: 'Next',
          badge: fighterB.name,
          headline: fighterB.name,
          subtext: fighterB.title,
          accentColor: fighterB.accent,
          secondaryColor: fighterA.accent,
          seedImage: 'shot-3.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Dynamic diagonal 3D shot of ${fighterB.visual} dodging and skidding atop a wet steel pedestrian overpass at night as ${fighterA.name}'s blast lights up the street below.`,
          motionPrompt: `Fast sweeping 3D camera pan tracking ${fighterB.name} skidding across the wet steel overpass, cloak whipping violently in wind, sparks scattering upward.`,
        },
        {
          id: 'ignite',
          boundaryWord: 'Look',
          badge: 'IGNITION',
          headline: fighterB.name,
          subtext: 'POWER AWAKENED',
          accentColor: fighterB.accent,
          secondaryColor: fighterA.accent,
          seedImage: 'shot-4.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Extreme 3D cinematic close-up on the fierce face of ${fighterB.visual}, eyes igniting with blazing energy rings against a dark neon Tokyo night bokeh.`,
          motionPrompt: `Intense rapid 3D zoom-in on glowing eyes as energy flares outward, hair whipping dramatically across face, volumetric aura rippling.`,
        },
        {
          id: 'titan',
          boundaryWord: 'Now',
          badge: 'FINAL FORM',
          headline: fighterB.weapon.toUpperCase(),
          subtext: fighterB.ability,
          accentColor: fighterB.accent,
          secondaryColor: fighterA.accent,
          seedImage: 'shot-5.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Epic wide scale-contrast 3D boss-fight shot on a shattered wet neon street: ${fighterA.visual} on the left facing ${fighterB.visual} rising with a colossal blazing 40-foot spirit avatar of ${fighterB.weapon} winding back a strike.`,
          motionPrompt: `Sweeping low-angle 3D camera arc as the colossal energy avatar roars and swings downward toward ${fighterA.name}, wind shockwaves shattering glass and sparks.`,
        },
        {
          id: 'clash',
          boundaryWord: 'Clash',
          badge: 'FINAL CLASH',
          headline: 'WHO WINS?',
          subtext: `${fighterA.ability} × ${fighterB.ability}`,
          accentColor: fighterA.accent,
          secondaryColor: fighterB.accent,
          seedImage: 'shot-6.png',
          transitionToNext: false,
          visualPrompt: `${styleLock}. Massive 3D anime clash explosion between wet Tokyo skyscrapers: ${fighterA.name}'s ${fighterA.ability} colliding head-on with ${fighterB.name}'s ${fighterB.ability}, billowing backlit smoke, white-hot impact flash dead-center.`,
          motionPrompt: `Explosive 3D shockwave camera shake, colliding beams erupt outward with speed ramp, backlit smoke clouds and glowing debris blasting toward camera.`,
        },
      ];

  return {
    runId,
    createdAt: new Date().toISOString(),
    mode: 'anime-fight',
    hookStyle: 'vs-debate',
    title: `${fighterA.name} vs ${fighterB.name} | 3D Anime Fight`,
    topicKey,
    script,
    voice: voiceCfg.voice,
    rate: voiceCfg.rate,
    ctaKeyword: funnel.keyword,
    affiliateOffer: funnel.offerTitle,
    trendSignals: trends,
    fighters: { a: fighterA, b: fighterB },
    scenes,
  };
}

function buildToolsFallbackBrief({ runId, stack, config, trends }) {
  const voiceCfg = config.voices['ai-tools'];
  const funnel = config.affiliateFunnels['ai-tools'];

  return {
    runId,
    createdAt: new Date().toISOString(),
    mode: 'ai-tools',
    hookStyle: stack.hookStyle,
    title: stack.title,
    topicKey: stack.key,
    hookHeadline: stack.hookHeadline,
    hookSub: stack.hookSub,
    script: stack.script,
    voice: voiceCfg.voice,
    rate: voiceCfg.rate,
    ctaKeyword: funnel.keyword,
    affiliateOffer: funnel.offerTitle,
    trendSignals: trends,
    tools: stack.tools,
    scenes: [
      {
        id: 'hook',
        boundaryWord: stack.boundaryWords[0],
        badge: '30-SECOND AI STACK',
        headline: stack.hookHeadline,
        subtext: stack.hookSub,
        accentColor: '#38bdf8',
        visualPrompt: 'Minimalist dark creator desk at night, moody indigo-amber glow, clean center negative space, zero text.',
        motionPrompt: 'Slow smooth Ken Burns push-in.',
      },
      {
        id: 'tool-1',
        boundaryWord: stack.boundaryWords[1],
        badge: `01 / ${stack.tools[0].role}`,
        headline: stack.tools[0].name,
        subtext: stack.tools[0].stat,
        accentColor: stack.tools[0].accent,
        visualPrompt: 'Minimalist dark architectural smoked glass background, cyan edge light, zero text.',
        motionPrompt: 'Subtle glass sheen sweep.',
      },
      {
        id: 'tool-2',
        boundaryWord: stack.boundaryWords[2],
        badge: `02 / ${stack.tools[1].role}`,
        headline: stack.tools[1].name,
        subtext: stack.tools[1].stat,
        accentColor: stack.tools[1].accent,
        visualPrompt: 'Minimalist dark architectural smoked glass background, violet edge light, zero text.',
        motionPrompt: 'Subtle glass sheen sweep.',
      },
      {
        id: 'tool-3',
        boundaryWord: stack.boundaryWords[3],
        badge: `03 / ${stack.tools[2].role}`,
        headline: stack.tools[2].name,
        subtext: stack.tools[2].stat,
        accentColor: stack.tools[2].accent,
        visualPrompt: 'Minimalist dark architectural smoked glass background, emerald edge light, zero text.',
        motionPrompt: 'Subtle glass sheen sweep.',
      },
      {
        id: 'cta',
        boundaryWord: stack.boundaryWords[4],
        badge: 'GET ALL 3 LINKS',
        headline: `Comment "${funnel.keyword}"\nfor the links.`,
        subtext: 'Sent straight to your DMs',
        accentColor: '#a3e635',
        visualPrompt: 'Moody dark desk evening shot with matte black smartphone in bottom corner, warm bokeh, dark negative space.',
        motionPrompt: 'Slow subtle zoom out.',
      },
    ],
  };
}

async function main() {
  const args = parseArgs();
  const config = loadConfig();
  const history = readHistory();
  const analytics = readAnalytics();
  const roster = readJson(getRosterPath(), { styleLock: '', fighters: [] });

  const requestedMode = args.mode || config.defaultMode || 'auto';
  const mode = chooseMode(requestedMode, analytics, history);
  const runId = args['run-id'] || createRunId(mode);
  const runDir = args['run-dir'] ? path.resolve(args['run-dir']) : ensureRunDir(runId);

  const historyRuns = history.runs || [];
  const trendBundle = await fetchTrendSignals();
  const trends = trendBundle.all;
  const trendInspiration = selectViralTrend(mode, trendBundle, historyRuns);

  console.log(`[agent-1:research] Mode=${mode} (requested=${requestedMode}) | Feeds: anime=${trendBundle.animeTrends.length}, tech=${trendBundle.techTrends.length}, google=${trendBundle.generalTrends.length}`);
  console.log(`[agent-1:research] Selected Viral Trend [${trendInspiration.source}] score=${trendInspiration.viralScore}/100 (${trendInspiration.reasons.join(', ')}): ${trendInspiration.topic}`);
  console.log(`[agent-1:research] Badge Tag: ${trendInspiration.trendTag}`);

  let brief = null;

  if (mode === 'anime-fight') {
    const [fighterA, fighterB, topicKey, cycleLabel] = pickFighterPair(roster, historyRuns);
    brief = buildAnimeFallbackBrief({ runId, fighterA, fighterB, topicKey, config, trends, roster });
    brief.viralScore = trendInspiration.viralScore;
    brief.viralReasons = trendInspiration.reasons;
    brief.trendTag = trendInspiration.trendTag;
    brief.trendInspiration = {
      source: trendInspiration.source,
      topic: trendInspiration.topic,
      shortTopic: trendInspiration.shortTopic,
      viralScore: trendInspiration.viralScore,
      reasons: trendInspiration.reasons,
    };
    brief.scenes[0].badge = trendInspiration.trendTag;
    // Keep anime fight opening hook fast and pure (trend context stays in brief.trendInspiration & social caption)

    if (cycleLabel) {
      brief.title = `${fighterA.name} vs ${fighterB.name} (${cycleLabel}) | Anime Fight Duel`;
    }

    // Autonomous GitHub 3D Anime Script & 6-Shot Storyboard Agent (Gemini)
    const llm = await generateStructuredJson(
      'You are a 3D anime fight director writing punchy 15-17 second 6-shot vertical Reels/Shorts scripts and camera motion prompts. Return strict JSON.',
      `Current trending anime vibe (subtle inspiration only, do NOT quote headlines): "${trendInspiration.topic}"

Fighters:
- Fighter A: ${fighterA.name} (${fighterA.title}, ${fighterA.weapon}, ${fighterA.ability}) — ${fighterA.visual}
- Fighter B: ${fighterB.name} (${fighterB.title}, ${fighterB.weapon}, ${fighterB.ability}) — ${fighterB.visual}

Write a razor-sharp 6-beat narration (36 to 48 words total, fast 15-17s) with these exact starting beat words in order:
1. "Watch" (Hook: Fighter A walks calmly through fire/smoke)
2. "First" (Attack: overhead void/energy strike tearing up Tokyo street)
3. "Next" (Dodge: Fighter B vaults/skids across overpass with particles)
4. "Look" (Beat-drop setup: extreme close-up, glowing eyes ignite)
5. "Now" (Money shot: colossal 40-ft spirit/titan avatar swings down)
6. "Clash" (Climax: massive energy collision, ending with "Who takes round two?")
Zero marketing pitches (no AI/workflow/prompt/DM mentions) and zero copyrighted anime names.
Return JSON: {"title": string, "script": string, "shots": [{"id": "hook"|"attack"|"dodge"|"ignite"|"titan"|"clash", "visualPrompt": string, "motionPrompt": string}]}`,
    );
    if (isValidLlmScript(llm?.data?.script, llm?.data?.title, ['watch', 'first', 'then'.replace('then', 'next'), 'look', 'now', 'clash'])) {
      const llmWords = llm.data.script.trim().split(/\s+/).filter(Boolean).length;
      if (llmWords >= 32 && llmWords <= 60 && !/\b(ai|workflow|prompt|dm|dms)\b/i.test(llm.data.script)) {
        brief.script = llm.data.script.trim();
        brief.scenes[0].boundaryWord = 'Watch';
        brief.title = String(llm.data.title).trim().slice(0, 95);
        brief.llmProvider = llm.provider;
        // Apply custom Gemini 6-shot 3D storyboard prompts for future matchups (preserve bespoke kairo-vs-renji prompts)
        if (topicKey !== 'kairo-vs-renji' && Array.isArray(llm?.data?.shots) && llm.data.shots.length === 6) {
          for (let sIdx = 0; sIdx < 6; sIdx++) {
            const shot = llm.data.shots[sIdx];
            if (shot?.visualPrompt && shot?.motionPrompt) {
              brief.scenes[sIdx].visualPrompt = `${roster.styleLock}. ${String(shot.visualPrompt).trim()}`;
              brief.scenes[sIdx].motionPrompt = String(shot.motionPrompt).trim();
            }
          }
        }
        console.log(`[agent-1:research] Script & 6-shot storyboard enhanced by ${llm.provider} (${llm.model})`);
      }
    }
  } else {
    const stack = pickToolStack(historyRuns);
    brief = buildToolsFallbackBrief({ runId, stack, config, trends });
    brief.viralScore = trendInspiration.viralScore;
    brief.viralReasons = trendInspiration.reasons;
    brief.trendTag = trendInspiration.trendTag;
    brief.trendInspiration = {
      source: trendInspiration.source,
      topic: trendInspiration.topic,
      shortTopic: trendInspiration.shortTopic,
      viralScore: trendInspiration.viralScore,
      reasons: trendInspiration.reasons,
    };
    brief.scenes[0].badge = trendInspiration.trendTag;
    const leadHook = `Breaking in AI today: ${trendInspiration.shortTopic}. `;
    brief.script = leadHook + brief.script;
    brief.scenes[0].boundaryWord = 'Breaking';

    if (stack.cycleLabel) {
      brief.title = `${stack.title} (${stack.cycleLabel})`;
    }

    const llm = await generateStructuredJson(
      'You recreate today\'s #1 viral AI/tech trend into a punchy 24-32 second faceless Reel narration script. Return strict JSON.',
      `Top viral AI trends today:\n${(trendInspiration.topCandidates.length ? trendInspiration.topCandidates : [trendInspiration.topic]).join('\n')}\n\nRecreate a fresh original Reel inspired by "${trendInspiration.topic}", keeping the 3 tools (${stack.tools.map((t) => t.name).join(', ')}) and keeping the exact starting words for each beat (${['Breaking', ...stack.boundaryWords.slice(1)].join(', ')}).
CTA keyword: ${brief.ctaKeyword}
Return JSON: {"title": string, "script": string}`,
    );
    if (isValidLlmScript(llm?.data?.script, llm?.data?.title, ['breaking', ...stack.boundaryWords.slice(1)])) {
      brief.script = llm.data.script.trim();
      brief.title = String(llm.data.title).trim().slice(0, 95);
      brief.llmProvider = llm.provider;
      console.log(`[agent-1:research] Script enhanced by ${llm.provider} (${llm.model})`);
    }
  }

  const outPath = path.join(runDir, 'brief.json');
  writeJson(outPath, brief);
  console.log(`[agent-1:research] Wrote ${outPath}`);
  console.log(`[agent-1:research] RunDir=${runDir}`);
}

main().catch((err) => {
  console.error('[agent-1:research] FAILED:', err);
  process.exit(1);
});
