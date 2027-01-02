import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { REPO_ROOT } from './lib/config.mjs';
import { findChrome, findFfmpeg, findPython } from './lib/runtime.mjs';

const failures = [];
let passed = 0;

function check(label, fn) {
  try {
    const detail = fn();
    passed += 1;
    console.log(`  PASS  ${label}${detail ? ` (${detail})` : ''}`);
  } catch (err) {
    failures.push({ label, error: err.message });
    console.error(`  FAIL  ${label}: ${err.message}`);
  }
}

console.log('[healthcheck] Running auto-creator-agents reliability checks...');

// 1. JSON schemas & required fields
check('config.json valid', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'config.json'), 'utf-8'));
  for (const k of ['defaultMode', 'creatorHandle', 'platforms', 'monetizationThresholds', 'affiliateFunnels', 'voices']) {
    if (!(k in cfg)) throw new Error(`Missing key "${k}"`);
  }
  return `mode=${cfg.defaultMode}`;
});

check('data/anime_roster.json valid', () => {
  const r = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data', 'anime_roster.json'), 'utf-8'));
  if (!Array.isArray(r.fighters) || r.fighters.length < 2) throw new Error('Need at least 2 fighters');
  return `${r.fighters.length} fighters`;
});

check('data/history.json valid', () => {
  const h = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data', 'history.json'), 'utf-8'));
  if (!Array.isArray(h.runs)) throw new Error('runs must be array');
  return `${h.runs.length} runs`;
});

check('data/analytics.json valid', () => {
  const a = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data', 'analytics.json'), 'utf-8'));
  if (!a.modeScores || !a.platforms) throw new Error('Missing modeScores or platforms');
  return 'ok';
});

// 2. Syntax checks on all JS & Python scripts
const agentFiles = [
  'agents/orchestrator.mjs',
  'agents/healthcheck.mjs',
  'agents/01-research-agent.mjs',
  'agents/03-video-agent.mjs',
  'agents/04-caption-assemble-agent.mjs',
  'agents/05-publish-monitor-agent.mjs',
  'agents/lib/config.mjs',
  'agents/lib/llm.mjs',
  'agents/lib/net.mjs',
  'agents/lib/runtime.mjs',
  'agents/lib/state.mjs',
];

for (const rel of agentFiles) {
  check(`node --check ${rel}`, () => {
    execFileSync(process.execPath, ['--check', path.join(REPO_ROOT, rel)], { stdio: 'pipe' });
  });
}

let pyBin = null;
check('Python runtime & py_compile', () => {
  pyBin = findPython();
  execFileSync(pyBin, ['-m', 'py_compile', path.join(REPO_ROOT, 'agents', '02-voice-audio-agent.py')], { stdio: 'pipe' });
  execFileSync(pyBin, ['-m', 'py_compile', path.join(REPO_ROOT, 'agents', '03a-hf-anime-image.py')], { stdio: 'pipe' });
  execFileSync(pyBin, ['-m', 'py_compile', path.join(REPO_ROOT, 'agents', '03b-hf-wan-video.py')], { stdio: 'pipe' });
  execFileSync(pyBin, ['-m', 'py_compile', path.join(REPO_ROOT, 'agents', '03c-kaggle-wan-video.py')], { stdio: 'pipe' });
  execFileSync(pyBin, ['-m', 'py_compile', path.join(REPO_ROOT, 'agents', '03d-agnes-video.py')], { stdio: 'pipe' });
  execFileSync(pyBin, ['-m', 'py_compile', path.join(REPO_ROOT, 'modal', 'wan22_app.py')], { stdio: 'pipe' });
  execFileSync(pyBin, ['-m', 'py_compile', path.join(REPO_ROOT, 'kaggle', 'wan22-batch.py')], { stdio: 'pipe' });
  return pyBin;
});

check('edge-tts importable', () => {
  const bin = pyBin || findPython();
  execFileSync(bin, ['-c', 'import edge_tts'], { stdio: 'pipe' });
});

check('Chrome executable found', () => findChrome());
check('FFmpeg executable found', () => findFfmpeg());

// 3. Templates contract
for (const tpl of ['templates/anime-fight.html', 'templates/ai-tools.html']) {
  check(`template ${tpl}`, () => {
    const content = fs.readFileSync(path.join(REPO_ROOT, tpl), 'utf-8');
    if (!content.includes('window.initReel')) throw new Error('Missing window.initReel');
    if (!content.includes('window.renderFrame')) throw new Error('Missing window.renderFrame');
  });
}

// 4. GitHub Actions hardening checks
for (const wf of ['.github/workflows/daily-pipeline.yml', '.github/workflows/analytics-monitor.yml']) {
  check(`workflow ${wf}`, () => {
    const content = fs.readFileSync(path.join(REPO_ROOT, wf), 'utf-8');
    if (!content.includes('concurrency:')) throw new Error('Missing concurrency guard');
    if (!content.includes('git pull --rebase')) throw new Error('Missing git pull --rebase retry guard');
    if (!content.includes('openOrUpdateAlertIssue')) throw new Error('Missing failure alert issue step');
  });
}

check('daily-pipeline cron DRY_RUN fix', () => {
  const content = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'daily-pipeline.yml'), 'utf-8');
  if (!content.includes('EVENT_NAME: ${{ github.event_name }}') || !content.includes('SECRET_DRY_RUN')) {
    throw new Error('Schedule cron DRY_RUN handling missing');
  }
});

// 5. Secret leak scan
check('no leaked API keys in repo files', () => {
  const scanTargets = [
    'config.json',
    'package.json',
    'README.md',
    'MONETIZATION_DASHBOARD.md',
    'data/anime_roster.json',
    'data/history.json',
    'data/analytics.json',
    '.github/workflows/daily-pipeline.yml',
    '.github/workflows/analytics-monitor.yml',
    ...agentFiles,
    'agents/02-voice-audio-agent.py',
  ];
  const pattern = /(AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{20,}|ghp_[0-9A-Za-z]{20,}|EAAB[0-9A-Za-z]{20,})/;
  for (const rel of scanTargets) {
    const full = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf-8');
    if (pattern.test(text)) throw new Error(`Potential secret detected in ${rel}`);
  }
  return `${scanTargets.length} files scanned`;
});

console.log(`\n[healthcheck] Summary: ${passed} passed, ${failures.length} failed.`);
if (failures.length > 0) process.exit(1);
