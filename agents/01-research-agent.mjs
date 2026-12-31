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

async function fetchTrendSignals() {
  const animeTrends = [];
  const techTrends = [];
  const generalTrends = [];
  const headers = { 'User-Agent': 'auto-creator-agents/1.0 (trend-research)' };

  // 1. Hacker News front page (AI/tech trends)
  try {
    const res = await fetch('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=8', {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json();
      for (const hit of data?.hits || []) {
        if (hit?.title) techTrends.push({ source: 'hackernews', topic: String(hit.title).slice(0, 80) });
      }
    }
  } catch {
    // offline or blocked
  }

  // 2. Reddit r/anime hot posts
  try {
    const res = await fetch('https://www.reddit.com/r/anime/hot.json?limit=8', {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json();
      for (const child of data?.data?.children || []) {
        const t = child?.data?.title;
        if (t && !child?.data?.stickied) animeTrends.push({ source: 'r/anime', topic: String(t).slice(0, 80) });
      }
    }
  } catch {
    // offline or blocked
  }

  // 3. Reddit r/artificial hot posts
  try {
    const res = await fetch('https://www.reddit.com/r/artificial/hot.json?limit=8', {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json();
      for (const child of data?.data?.children || []) {
        const t = child?.data?.title;
        if (t && !child?.data?.stickied) techTrends.push({ source: 'r/artificial', topic: String(t).slice(0, 80) });
      }
    }
  } catch {
    // offline or blocked
  }

  // 4. Google Trends US Daily RSS
  try {
    const res = await fetch('https://trends.google.com/trending/rss?geo=US', {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const xml = await res.text();
      const matches = [...xml.matchAll(/<title>([^<]+)<\/title>/g)].slice(1, 7);
      for (const m of matches) generalTrends.push({ source: 'google-trends', topic: m[1].trim().slice(0, 80) });
    }
  } catch {
    // offline or blocked
  }

  const all = [
    ...animeTrends.slice(0, 4).map((x) => x.topic),
    ...techTrends.slice(0, 4).map((x) => x.topic),
    ...generalTrends.slice(0, 4).map((x) => x.topic),
  ].slice(0, 12);

  return { animeTrends, techTrends, generalTrends, all };
}

function pickTrendInspiration(mode, trendBundle) {
  if (mode === 'anime-fight') {
    return (
      trendBundle.animeTrends[0] ||
      trendBundle.generalTrends[0] ||
      { source: 'evergreen', topic: 'Viral high-stakes anime battle edits & VS debates' }
    );
  }
  return (
    trendBundle.techTrends[0] ||
    trendBundle.generalTrends[0] ||
    { source: 'evergreen', topic: 'AI tools automating daily creator workflows' }
  );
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
  if (wordCount < 40 || wordCount > 140) return false;
  if (title !== undefined && (typeof title !== 'string' || title.trim().length < 5)) return false;
  const lower = trimmed.toLowerCase();
  return requiredWords.every((w) => lower.includes(w.toLowerCase()));
}

function buildAnimeFallbackBrief({ runId, fighterA, fighterB, topicKey, config, trends, roster }) {
  const voiceCfg = config.voices['anime-fight'];
  const funnel = config.affiliateFunnels['anime-fight'];
  const styleLock = roster.styleLock;

  const script =
    `Who actually wins when ${fighterA.name} faces ${fighterB.name}? ` +
    `First, ${fighterA.name}, the ${fighterA.title}. He draws his ${fighterA.weapon} and unleashes ${fighterA.ability}, slicing through the night air in pure violet fire. ` +
    `Then ${fighterB.name}, the ${fighterB.title}, locks in. With ${fighterB.weapon}, he triggers ${fighterB.ability}, shattering the street beneath him in crackling lightning. ` +
    `Clash! Shadow steel meets raw voltage in a shockwave that tears the skyline apart. ` +
    `Comment who takes Part Two, and comment ${funnel.keyword} if you want the exact AI workflow and prompts sent to your DMs.`;

  return {
    runId,
    createdAt: new Date().toISOString(),
    mode: 'anime-fight',
    hookStyle: 'vs-debate',
    title: `${fighterA.name} vs ${fighterB.name} | Original AI Anime Duel`,
    topicKey,
    script,
    voice: voiceCfg.voice,
    rate: voiceCfg.rate,
    ctaKeyword: funnel.keyword,
    affiliateOffer: funnel.offerTitle,
    trendSignals: trends,
    fighters: { a: fighterA, b: fighterB },
    scenes: [
      {
        id: 'staredown',
        boundaryWord: 'Who',
        badge: 'ORIGINAL ANIME DUEL',
        headline: `${fighterA.name} VS ${fighterB.name}`,
        subtext: `${fighterA.title} meets ${fighterB.title}`,
        accentColor: fighterA.accent,
        secondaryColor: fighterB.accent,
        seedImage: 'scene-1-staredown.png',
        visualPrompt: `${styleLock}. Wide vertical standoff at night in a rain-slicked neon cyber-shrine alley: on the left ${fighterA.visual}; on the right ${fighterB.visual}.`,
        motionPrompt: 'Slow tense push-in camera, drifting rain and glowing embers, swirling cloak physics, subtle lightning flicker, 2D cel-shaded anime.',
      },
      {
        id: 'fighter-a',
        boundaryWord: 'First',
        badge: `CHALLENGER 01 • ${fighterA.title.toUpperCase()}`,
        headline: fighterA.name,
        subtext: `${fighterA.weapon} • ${fighterA.ability}`,
        accentColor: fighterA.accent,
        secondaryColor: fighterA.secondary,
        seedImage: fighterA.seedImage || 'scene-2-ronin.png',
        visualPrompt: `${styleLock}. Intense medium action shot of ${fighterA.visual}, dramatic low angle, glowing energy burst.`,
        motionPrompt: 'Rapid camera snap-in, weapon unsheathed in one explosive flash, swirling dark ink aura, anime speed lines, impact frame.',
      },
      {
        id: 'fighter-b',
        boundaryWord: 'Then',
        badge: `CHALLENGER 02 • ${fighterB.title.toUpperCase()}`,
        headline: fighterB.name,
        subtext: `${fighterB.weapon} • ${fighterB.ability}`,
        accentColor: fighterB.accent,
        secondaryColor: fighterB.secondary,
        seedImage: fighterB.seedImage || 'scene-3-monk.png',
        visualPrompt: `${styleLock}. Dynamic floating action shot of ${fighterB.visual}, concrete cracking beneath from shockwave energy.`,
        motionPrompt: 'High-speed vertical rush, electric arcs bursting outward, debris levitating upward, bright anime energy flare.',
      },
      {
        id: 'clash',
        boundaryWord: 'Clash',
        badge: 'FINAL IMPACT',
        headline: 'ULTIMATE CLASH',
        subtext: `${fighterA.ability} × ${fighterB.ability}`,
        accentColor: '#f43f5e',
        secondaryColor: '#38bdf8',
        seedImage: 'scene-4-clash.png',
        visualPrompt: `${styleLock}. Explosive mid-air climax clash between ${fighterA.name}'s ${fighterA.ability} and ${fighterB.name}'s ${fighterB.ability}, brilliant white shockwave ring in center, flying neon sparks and shattered debris.`,
        motionPrompt: 'Sudden 1-frame black-and-white impact flash, violent camera shake, expanding spherical shockwave, hyper-fast anime sakuga particles.',
      },
      {
        id: 'cta',
        boundaryWord: 'Comment',
        badge: 'PART 2 VOTING OPEN',
        headline: 'WHO WINS?',
        subtext: `Comment "${funnel.keyword}" for the AI workflow`,
        accentColor: '#a3e635',
        secondaryColor: '#38bdf8',
        seedImage: 'scene-1-staredown.png',
        visualPrompt: `${styleLock}. Moody aftermath silhouette of both fighters facing off across glowing embers and mist, generous dark negative space in center.`,
        motionPrompt: 'Dramatic slow pull-back with floating embers and pulsing glow.',
      },
    ],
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
  const trendInspiration = pickTrendInspiration(mode, trendBundle);

  console.log(`[agent-1:research] Mode=${mode} (requested=${requestedMode}) | Trends fetched=${trends.length} (anime=${trendBundle.animeTrends.length}, tech=${trendBundle.techTrends.length}, google=${trendBundle.generalTrends.length})`);
  console.log(`[agent-1:research] Inspiration [${trendInspiration.source}]: ${trendInspiration.topic}`);

  let brief = null;

  if (mode === 'anime-fight') {
    const [fighterA, fighterB, topicKey, cycleLabel] = pickFighterPair(roster, historyRuns);
    brief = buildAnimeFallbackBrief({ runId, fighterA, fighterB, topicKey, config, trends, roster });
    brief.trendInspiration = trendInspiration;
    if (cycleLabel) {
      brief.title = `${fighterA.name} vs ${fighterB.name} (${cycleLabel}) | Original AI Anime Duel`;
    }

    // Optional LLM script upgrade when API key is configured
    const llm = await generateStructuredJson(
      'You recreate trending short-form themes into fresh, 100% original copyright-safe 22-30 second vertical anime battle narration scripts for Reels/Shorts. Return strict JSON.',
      `Inspired by today's trending signal (${trendInspiration.source}: "${trendInspiration.topic}"), create an original recreated AI anime duel script between ${fighterA.name} (${fighterA.title}, ${fighterA.weapon}, ${fighterA.ability}) and ${fighterB.name} (${fighterB.title}, ${fighterB.weapon}, ${fighterB.ability}).
Constraints:
- 70 to 90 words total.
- Must contain exact transition words in order: start with "Who", then "First", then "Then", then "Clash", then "Comment".
- End with a CTA telling viewers to comment ${brief.ctaKeyword} for the AI workflow.
- Zero copyrighted anime character names (keep it 100% original & monetizable).
Return JSON: {"title": string, "script": string}`,
    );
    if (isValidLlmScript(llm?.data?.script, llm?.data?.title, ['who', 'first', 'then', 'clash', 'comment'])) {
      brief.script = llm.data.script.trim();
      brief.title = String(llm.data.title).trim().slice(0, 95);
      brief.llmProvider = llm.provider;
      console.log(`[agent-1:research] Script enhanced by ${llm.provider} (${llm.model})`);
    }
  } else {
    const stack = pickToolStack(historyRuns);
    brief = buildToolsFallbackBrief({ runId, stack, config, trends });
    brief.trendInspiration = trendInspiration;
    if (stack.cycleLabel) {
      brief.title = `${stack.title} (${stack.cycleLabel})`;
    }

    const llm = await generateStructuredJson(
      'You recreate trending AI/tech topics into fresh, punchy 24-32 second faceless Reel narration scripts. Return strict JSON.',
      `Recreate a fresh original Reel inspired by today's trending topic (${trendInspiration.source}: "${trendInspiration.topic}"), keeping the 3 tools (${stack.tools.map((t) => t.name).join(', ')}) and keeping the exact starting words for each beat (${stack.boundaryWords.join(', ')}).
Additional trend context: ${trends.join(' | ') || 'AI productivity & automation'}
CTA keyword: ${brief.ctaKeyword}
Return JSON: {"title": string, "script": string}`,
    );
    if (isValidLlmScript(llm?.data?.script, llm?.data?.title, stack.boundaryWords)) {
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
