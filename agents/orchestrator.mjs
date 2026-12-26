import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { REPO_ROOT, loadConfig, parseArgs } from './lib/config.mjs';
import { findPython } from './lib/runtime.mjs';
import { createRunId, ensureRunDir, writeJson } from './lib/state.mjs';

function runStep(label, cmd, args, status) {
  console.log(`\n=== ${label} ===`);
  const startedAt = new Date().toISOString();
  execFileSync(cmd, args, {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    env: process.env,
  });
  status.completedSteps.push({ label, startedAt, finishedAt: new Date().toISOString() });
}

function main() {
  const args = parseArgs();
  const config = loadConfig();
  const mode = args.mode || config.defaultMode || 'auto';
  const dryRun = Boolean(args['dry-run']) || config.dryRunEnv === true;
  const skipRender = Boolean(args['skip-render']);

  const runId = args['run-id'] || createRunId(mode);
  const runDir = ensureRunDir(runId);
  const statusPath = path.join(runDir, 'status.json');
  const pythonBin = findPython();
  const nodeBin = process.execPath;

  const status = {
    runId,
    requestedMode: mode,
    dryRun,
    skipRender,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    status: 'running',
    completedSteps: [],
    error: null,
  };
  writeJson(statusPath, status);

  console.log(`[orchestrator] Starting 5-Agent Pipeline`);
  console.log(`[orchestrator] RunId=${runId} | Mode=${mode} | DryRun=${dryRun} | SkipRender=${skipRender}`);
  console.log(`[orchestrator] RunDir=${runDir}`);

  try {
    // Agent 1: Research & Decision
    runStep('Agent 1: Research & Decision', nodeBin, [
      path.join('agents', '01-research-agent.mjs'),
      '--mode', mode,
      '--run-id', runId,
      '--run-dir', runDir,
    ], status);
    writeJson(statusPath, status);

    // Agent 2: Voiceover, Music & SFX
    runStep('Agent 2: Voiceover & Audio', pythonBin, [
      path.join('agents', '02-voice-audio-agent.py'),
      '--run-dir', runDir,
    ], status);
    writeJson(statusPath, status);

    // Agent 3: Video & Keyframe Assets
    runStep('Agent 3: Video & Visual Assets', nodeBin, [
      path.join('agents', '03-video-agent.mjs'),
      '--run-dir', runDir,
    ], status);
    writeJson(statusPath, status);

    // Agent 4: Captions, Multi-Platform Metadata & MP4 Assembly
    const assembleArgs = [path.join('agents', '04-caption-assemble-agent.mjs'), '--run-dir', runDir];
    if (skipRender) assembleArgs.push('--skip-render');
    runStep('Agent 4: Captions & Video Assembly', nodeBin, assembleArgs, status);
    writeJson(statusPath, status);

    // Agent 5a: Multi-Platform Publisher (YT Shorts, IG Reels, FB Reels)
    const pubArgs = [path.join('agents', '05-publish-monitor-agent.mjs'), 'publish', '--run-dir', runDir];
    if (dryRun) pubArgs.push('--dry-run');
    runStep('Agent 5: Publisher', nodeBin, pubArgs, status);
    writeJson(statusPath, status);

    // Agent 5b: Live Analytics & Monetization Monitor
    runStep('Agent 5: Monetization Monitor', nodeBin, [
      path.join('agents', '05-publish-monitor-agent.mjs'),
      'monitor',
    ], status);

    status.status = 'success';
    status.finishedAt = new Date().toISOString();
    writeJson(statusPath, status);

    console.log(`\n[orchestrator] ✅ Pipeline complete: ${runDir}`);
  } catch (err) {
    status.status = 'failed';
    status.finishedAt = new Date().toISOString();
    status.error = err.message;
    writeJson(statusPath, status);
    throw err;
  }
}

try {
  main();
} catch (err) {
  console.error('[orchestrator] FAILED:', err.message);
  process.exit(1);
}
