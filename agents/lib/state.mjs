import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, RUNS_DIR } from './config.mjs';

export function readJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (err) {
    if (fallback !== null) return fallback;
    throw err;
  }
}

export function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

export function getHistoryPath() {
  return path.join(DATA_DIR, 'history.json');
}

export function getAnalyticsPath() {
  return path.join(DATA_DIR, 'analytics.json');
}

export function getRosterPath() {
  return path.join(DATA_DIR, 'anime_roster.json');
}

export function readHistory() {
  return readJson(getHistoryPath(), { runs: [] });
}

export function writeHistory(history) {
  writeJson(getHistoryPath(), history);
}

export function readAnalytics() {
  return readJson(getAnalyticsPath(), {
    updatedAt: null,
    modeScores: {
      'anime-fight': { runs: 0, totalViews: 0, totalEngagements: 0, score: 1.0 },
      'ai-tools': { runs: 0, totalViews: 0, totalEngagements: 0, score: 1.0 },
    },
    hookScores: {},
    platforms: {
      youtube: { connected: false, subscribers: 0, shortsViews90d: 0, watchHours365d: 0, videosTracked: 0 },
      instagram: { connected: false, followers: 0, totalPlays: 0, totalLikes: 0, totalComments: 0, reelsTracked: 0 },
      facebook: { connected: false, followers: 0, totalPlays: 0, reelsTracked: 0 },
    },
    recommendations: [],
  });
}

export function writeAnalytics(analytics) {
  writeJson(getAnalyticsPath(), analytics);
}

export function createRunId(mode) {
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const tag = mode === 'anime-fight' ? 'anime' : mode === 'ai-tools' ? 'tools' : 'auto';
  return `${stamp}-${tag}`;
}

export function ensureRunDir(runId) {
  const dir = path.join(RUNS_DIR, runId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
