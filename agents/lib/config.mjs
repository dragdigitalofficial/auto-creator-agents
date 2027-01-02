import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '..', '..');
export const DATA_DIR = path.join(REPO_ROOT, 'data');
export const RUNS_DIR = path.join(REPO_ROOT, 'runs');
export const TEMPLATES_DIR = path.join(REPO_ROOT, 'templates');

export function loadConfig() {
  const cfgPath = path.join(REPO_ROOT, 'config.json');
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));

  const envDryRun = process.env.DRY_RUN;
  const dryRun =
    envDryRun === undefined || envDryRun === ''
      ? undefined
      : ['1', 'true', 'yes'].includes(envDryRun.toLowerCase());

  return {
    ...raw,
    creatorHandle: process.env.CREATOR_HANDLE || raw.creatorHandle || '@helmvideos',
    fbPageId: process.env.FB_PAGE_ID || raw.fbPageId || null,
    kaggleUsername: process.env.KAGGLE_USERNAME || raw.kaggleUsername || 'dragdigital',
    videoAdapter: process.env.VIDEO_ADAPTER || raw.videoAdapter || 'auto',
    dryRunEnv: dryRun,
  };
}

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        out[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          out[token.slice(2)] = next;
          i++;
        } else {
          out[token.slice(2)] = true;
        }
      }
    } else {
      out._.push(token);
    }
  }
  return out;
}
