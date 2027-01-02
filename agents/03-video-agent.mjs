import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DATA_DIR, REPO_ROOT, loadConfig, parseArgs } from './lib/config.mjs';
import { findPython } from './lib/runtime.mjs';
import { readJson, writeJson } from './lib/state.mjs';

function makeEditorialSvg(accentHex, secondaryHex, seedIndex) {
  const cx = seedIndex % 2 === 0 ? '25%' : '75%';
  const cy = seedIndex % 2 === 0 ? '28%' : '72%';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs>
    <radialGradient id="g1" cx="${cx}" cy="${cy}" r="65%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.32"/>
      <stop offset="65%" stop-color="#0b1020" stop-opacity="0.1"/>
      <stop offset="100%" stop-color="#05070e" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g2" cx="${seedIndex % 2 === 0 ? '82%' : '18%'}" cy="76%" r="55%">
      <stop offset="0%" stop-color="${secondaryHex}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#05070e" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1080" height="1920" fill="#07090f"/>
  <rect width="1080" height="1920" fill="url(#g1)"/>
  <rect width="1080" height="1920" fill="url(#g2)"/>
  <g stroke="rgba(255,255,255,0.035)" stroke-width="1">
    ${Array.from({ length: 18 }, (_, i) => `<line x1="${i * 64}" y1="0" x2="${i * 64}" y2="1920"/>`).join('')}
    ${Array.from({ length: 30 }, (_, i) => `<line x1="0" y1="${i * 64}" x2="1080" y2="${i * 64}"/>`).join('')}
  </g>
</svg>`;
}

async function tryGeminiImage(prompt, outPath) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || process.env.ENABLE_AI_IMAGES !== '1') return false;
  const model = process.env.GEMINI_IMAGE_MODEL || 'imagen-3.0-generate-002';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predict?key=${encodeURIComponent(apiKey)}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio: '9:16' },
      }),
    });
    if (!res.ok) {
      console.warn(`[agent-3:video] Gemini Image API HTTP ${res.status}; falling back.`);
      return false;
    }
    const data = await res.json();
    const b64 = data?.predictions?.[0]?.bytesBase64Encoded;
    if (!b64) return false;
    fs.writeFileSync(outPath, Buffer.from(b64, 'base64'));
    return true;
  } catch (err) {
    console.warn(`[agent-3:video] Gemini Image error: ${err.message}; falling back.`);
    return false;
  }
}

async function tryFalKlingVideo(imagePath, motionPrompt, outMp4) {
  const falKey = process.env.FAL_KEY;
  if (!falKey) {
    console.warn('[agent-3:video] FAL_KEY missing; falling back to local-motion.');
    return false;
  }
  try {
    const imageBytes = fs.readFileSync(imagePath);
    const dataUrl = `data:image/png;base64,${imageBytes.toString('base64')}`;
    const res = await fetch('https://fal.run/fal-ai/kling-video/v1.6/standard/image-to-video', {
      method: 'POST',
      headers: {
        Authorization: `Key ${falKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(180000),
      body: JSON.stringify({
        prompt: motionPrompt,
        image_url: dataUrl,
        duration: '5',
        aspect_ratio: '9:16',
      }),
    });
    if (!res.ok) {
      console.warn(`[agent-3:video] Fal Kling returned HTTP ${res.status}; falling back.`);
      return false;
    }
    const data = await res.json();
    const videoUrl = data?.video?.url;
    if (!videoUrl) return false;
    const vidRes = await fetch(videoUrl, { signal: AbortSignal.timeout(60000) });
    if (!vidRes.ok) return false;
    fs.writeFileSync(outMp4, Buffer.from(await vidRes.arrayBuffer()));
    return true;
  } catch (err) {
    console.warn(`[agent-3:video] Fal Kling error: ${err.message}; falling back.`);
    return false;
  }
}

async function tryGeminiVeoVideo(imagePath, motionPrompt, outMp4) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('[agent-3:video] GEMINI_API_KEY missing for gemini-veo; falling back to local-motion.');
    return false;
  }
  const model = process.env.GEMINI_VIDEO_MODEL || 'veo-2.0-generate-001';
  const startUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predictLongRunning?key=${encodeURIComponent(apiKey)}`;
  try {
    const b64 = fs.readFileSync(imagePath).toString('base64');
    const res = await fetch(startUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        instances: [{ prompt: motionPrompt, image: { bytesBase64Encoded: b64, mimeType: 'image/png' } }],
        parameters: { aspectRatio: '9:16', durationSeconds: 5 },
      }),
    });
    if (!res.ok) {
      console.warn(`[agent-3:video] Gemini Veo start HTTP ${res.status}; falling back.`);
      return false;
    }
    const op = await res.json();
    const opName = op?.name;
    if (!opName) return false;

    const pollUrl = `https://generativelanguage.googleapis.com/v1beta/${opName}?key=${encodeURIComponent(apiKey)}`;
    for (let attempt = 0; attempt < 24; attempt++) {
      await new Promise((r) => setTimeout(r, 5000));
      const pRes = await fetch(pollUrl, { signal: AbortSignal.timeout(20000) });
      if (!pRes.ok) continue;
      const pData = await pRes.json();
      if (pData?.done) {
        const uri = pData?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
        if (!uri) return false;
        const sep = uri.includes('?') ? '&' : '?';
        const dl = await fetch(`${uri}${sep}key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(60000) });
        if (!dl.ok) return false;
        fs.writeFileSync(outMp4, Buffer.from(await dl.arrayBuffer()));
        return true;
      }
    }
    return false;
  } catch (err) {
    console.warn(`[agent-3:video] Gemini Veo error: ${err.message}; falling back.`);
    return false;
  }
}

function tryHfAnimeImage(visualPrompt, outPng) {
  if (!process.env.HF_TOKEN) return null;
  const workerPath = path.join(REPO_ROOT, 'agents', '03a-hf-anime-image.py');
  const pythonBin = findPython();
  try {
    const stdout = execFileSync(
      pythonBin,
      [workerPath, '--prompt', visualPrompt, '--out', outPng],
      {
        cwd: REPO_ROOT,
        env: process.env,
        timeout: 150000,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const okLine = stdout.split(/\r?\n/).find((l) => l.startsWith('OK:'));
    if (fs.existsSync(outPng) && fs.statSync(outPng).size > 30_000) {
      return okLine ? okLine.slice(3).trim() : 'hf-anime-img';
    }
    return null;
  } catch (err) {
    const msg = (err.stderr || err.message || '').toString().trim().split(/\r?\n/).slice(-2).join(' | ');
    console.warn(`[agent-3:video] hf-anime-img fallback: ${msg}`);
    return null;
  }
}

function tryAgnesVideo(motionPrompt, outMp4, seedImageName = null) {
  const hasKey = Boolean(process.env.AGNES_API_KEY || process.env.AGNES_API_KEY_2 || process.env.AGNES_API_KEY_3);
  if (!hasKey) return null;
  const workerPath = path.join(REPO_ROOT, 'agents', '03d-agnes-video.py');
  const pythonBin = findPython();
  const args = [workerPath, '--prompt', motionPrompt, '--out', outMp4, '--duration', '4'];
  const repoSlug = process.env.GITHUB_REPOSITORY || 'dragdigitalofficial/auto-creator-agents';
  if (seedImageName) {
    args.push('--first-frame-url', `https://raw.githubusercontent.com/${repoSlug}/main/data/seed-assets/anime/${seedImageName}`);
  }
  try {
    const stdout = execFileSync(pythonBin, args, {
      cwd: REPO_ROOT,
      env: process.env,
      timeout: 360000,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const okLine = stdout.split(/\r?\n/).find((l) => l.startsWith('OK:'));
    if (fs.existsSync(outMp4) && fs.statSync(outMp4).size > 50_000) {
      return okLine ? okLine.slice(3).trim() : 'agnes-2.5-flash';
    }
    return null;
  } catch (err) {
    const msg = (err.stderr || err.message || '').toString().trim().split(/\r?\n/).slice(-4).join(' | ');
    console.warn(`[agent-3:video] Agnes fallback: ${msg}`);
    return null;
  }
}

function tryHfWanVideo(imagePath, motionPrompt, outMp4, config, lastImagePath = null) {
  const workerPath = path.join(REPO_ROOT, 'agents', '03b-hf-wan-video.py');
  const pythonBin = findPython();
  const spaces = Array.isArray(config.hfWanSpaces) && config.hfWanSpaces.length > 0
    ? config.hfWanSpaces.join(',')
    : 'Saravutw/WAN2.2_I2V_LIGHTNING_4-8step_custom,prithivMLmods/Wan2.2-Fast,prashant-AI-ML/Wan-2.2-pro-Superb';
  const args = [
    workerPath,
    '--image', imagePath,
    '--prompt', motionPrompt,
    '--out', outMp4,
    '--duration', '3.0',
    '--spaces', spaces,
  ];
  if (lastImagePath && fs.existsSync(lastImagePath)) {
    args.push('--last-image', lastImagePath);
  }
  try {
    const stdout = execFileSync(
      pythonBin,
      args,
      {
        cwd: REPO_ROOT,
        env: process.env,
        timeout: 240000,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const okLine = stdout.split(/\r?\n/).find((l) => l.startsWith('OK:'));
    if (fs.existsSync(outMp4) && fs.statSync(outMp4).size > 50_000) {
      return okLine ? okLine.slice(3).trim() : 'hf-wan';
    }
    return null;
  } catch (err) {
    const msg = (err.stderr || err.message || '').toString().trim().split(/\r?\n/).slice(-6).join(' | ');
    console.warn(`[agent-3:video] hf-wan fallback: ${msg}`);
    return null;
  }
}

async function tryModalVideo(imagePath, lastImagePath, motionPrompt, outMp4) {
  const url = (process.env.MODAL_VIDEO_URL || '').trim();
  if (!url) return false;
  try {
    const body = {
      image_b64: fs.readFileSync(imagePath).toString('base64'),
      prompt: motionPrompt,
      width: 704,
      height: 1280,
      num_frames: 65,
      steps: 28,
    };
    if (lastImagePath && fs.existsSync(lastImagePath)) {
      body.last_image_b64 = fs.readFileSync(lastImagePath).toString('base64');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.MODAL_AUTH_TOKEN) {
      body.token = process.env.MODAL_AUTH_TOKEN;
      headers.Authorization = `Bearer ${process.env.MODAL_AUTH_TOKEN}`;
    }
    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(240000),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.warn(`[agent-3:video] Modal endpoint HTTP ${res.status}; falling back.`);
      return false;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 50_000) {
      console.warn(`[agent-3:video] Modal video too small (${buf.length} bytes); falling back.`);
      return false;
    }
    fs.writeFileSync(outMp4, buf);
    return true;
  } catch (err) {
    console.warn(`[agent-3:video] Modal endpoint error: ${err.message}; falling back.`);
    return false;
  }
}

function tryKaggleWanBatch(missingItems, runDir, config) {
  const key = (process.env.KAGGLE_API_TOKEN || process.env.KAGGLE_KEY || '').trim();
  if (!key || missingItems.length === 0) return new Set();
  const workerPath = path.join(REPO_ROOT, 'agents', '03c-kaggle-wan-video.py');
  const pythonBin = findPython();
  const tmpDir = path.join(runDir, 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const manifestPath = path.join(tmpDir, 'kaggle-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(missingItems, null, 2), 'utf-8');
  const username = (process.env.KAGGLE_USERNAME || config.kaggleUsername || 'dragdigital').trim();

  try {
    console.log(`[agent-3:video] Launching Kaggle free T4 GPU batch for ${missingItems.length} scene(s) (${username})...`);
    const stdout = execFileSync(
      pythonBin,
      [workerPath, '--manifest', manifestPath, '--username', username, '--timeout', '960'],
      {
        cwd: REPO_ROOT,
        env: process.env,
        timeout: 1_050_000,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const okLine = stdout.split(/\r?\n/).find((l) => l.startsWith('OK:kaggle:'));
    console.log(`[agent-3:video] Kaggle batch result: ${okLine || 'completed'}`);
  } catch (err) {
    const msg = (err.stderr || err.message || '').toString().trim().split(/\r?\n/).slice(-20).join(' | ');
    console.warn(`[agent-3:video] Kaggle batch fallback: ${msg}`);
  }

  const completed = new Set();
  for (const item of missingItems) {
    if (fs.existsSync(item.out) && fs.statSync(item.out).size > 50_000) {
      completed.add(item.index);
    }
  }
  return completed;
}

function tryInboxClip(mode, sceneIndex, outMp4) {
  const candidates = [
    path.join(REPO_ROOT, 'inbox', mode, `scene-${sceneIndex}.mp4`),
    path.join(REPO_ROOT, 'inbox', `scene-${sceneIndex}.mp4`),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).size > 50_000) {
      fs.copyFileSync(cand, outMp4);
      return path.relative(REPO_ROOT, cand).replace(/\\/g, '/');
    }
  }
  return null;
}

async function main() {
  const args = parseArgs();
  if (!args['run-dir']) {
    throw new Error('Missing --run-dir <path>');
  }
  const config = loadConfig();
  const runDir = path.resolve(args['run-dir']);
  const assetsDir = path.join(runDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  const brief = readJson(path.join(runDir, 'brief.json'));
  const hasAgnesKeys = Boolean(process.env.AGNES_API_KEY || process.env.AGNES_API_KEY_2 || process.env.AGNES_API_KEY_3);
  const hasHfTokens = Boolean(process.env.HF_TOKEN || process.env.HF_TOKEN_2 || process.env.HF_TOKEN_3);
  const hasKaggleKey = Boolean(process.env.KAGGLE_KEY || process.env.KAGGLE_API_TOKEN);
  const hasModalUrl = Boolean(process.env.MODAL_VIDEO_URL);
  const requestedAdapter = args.adapter || config.videoAdapter || 'auto';
  const adapter =
    requestedAdapter === 'auto'
      ? (brief.mode === 'anime-fight' && (hasAgnesKeys || hasModalUrl || hasHfTokens || hasKaggleKey) ? 'hf-wan' : 'local-motion')
      : requestedAdapter;
  const maxHfClips = Number(process.env.HF_MAX_CLIPS_PER_RUN || config.hfMaxClipsPerRun || 6);
  let hfClipsUsed = 0;
  const seedAnimeDir = path.join(DATA_DIR, 'seed-assets', 'anime');

  console.log(`[agent-3:video] Mode=${brief.mode} | Adapter=${adapter} (requested=${requestedAdapter}) | Scenes=${brief.scenes.length} | Agnes=${hasAgnesKeys} HF=${hasHfTokens} Modal=${hasModalUrl} Kaggle=${hasKaggleKey}`);

  // Pass 1: Acquire all keyframes first
  const prepared = [];
  for (let i = 0; i < brief.scenes.length; i++) {
    const sc = brief.scenes[i];
    const sceneImgPng = path.join(assetsDir, `scene-${i + 1}.png`);
    const sceneSvg = path.join(assetsDir, `scene-${i + 1}.svg`);
    let resolvedRel = null;
    let source = 'svg-fallback';
    const isBespoke = brief.topicKey === 'kairo-vs-renji' || brief.topicKey === 'kaze-vs-ren';
    const seedName = sc.seedImage || 'scene-1-staredown.png';
    const seedCandidate = path.join(seedAnimeDir, seedName);

    const generated = await tryGeminiImage(sc.visualPrompt, sceneImgPng);
    if (generated) {
      resolvedRel = `assets/scene-${i + 1}.png`;
      source = 'gemini-image';
    } else if (brief.mode === 'anime-fight' && isBespoke && fs.existsSync(seedCandidate)) {
      fs.copyFileSync(seedCandidate, sceneImgPng);
      resolvedRel = `assets/scene-${i + 1}.png`;
      source = `seed:${seedName}`;
    } else if (brief.mode === 'anime-fight' && hasHfTokens) {
      const usedImgSpace = tryHfAnimeImage(sc.visualPrompt, sceneImgPng);
      if (usedImgSpace) {
        resolvedRel = `assets/scene-${i + 1}.png`;
        source = `hf-img:${usedImgSpace}`;
      }
    }
    if (!resolvedRel && brief.mode === 'anime-fight') {
      const fallbackPath = fs.existsSync(seedCandidate)
        ? seedCandidate
        : path.join(seedAnimeDir, 'scene-4-clash.png');
      if (fs.existsSync(fallbackPath)) {
        fs.copyFileSync(fallbackPath, sceneImgPng);
        resolvedRel = `assets/scene-${i + 1}.png`;
        source = `seed:${path.basename(fallbackPath)}`;
      }
    }
    if (!resolvedRel) {
      const svg = makeEditorialSvg(sc.accentColor || '#38bdf8', sc.secondaryColor || '#34d399', i);
      fs.writeFileSync(sceneSvg, svg, 'utf-8');
      resolvedRel = `assets/scene-${i + 1}.svg`;
      source = 'editorial-svg';
    }

    prepared.push({
      sc,
      index: i + 1,
      resolvedRel,
      absImage: path.join(runDir, resolvedRel),
      outClip: path.join(assetsDir, `scene-${i + 1}.mp4`),
      source,
      videoRel: null,
      assetType: 'image',
    });
  }

  // Pass 2: 5-tier free GPU video waterfall (inbox -> Modal -> HF Start->End Frame -> Fal/Veo)
  const missingForKaggle = [];
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    const nextItem = prepared[i + 1];
    const lastImagePath =
      item.sc.transitionToNext && nextItem && nextItem.resolvedRel.endsWith('.png')
        ? nextItem.absImage
        : null;

    const inboxSrc = tryInboxClip(brief.mode, item.index, item.outClip);
    if (inboxSrc) {
      item.videoRel = `assets/scene-${item.index}.mp4`;
      item.assetType = 'video';
      item.source += `+inbox:${inboxSrc}`;
      continue;
    }

    if (adapter !== 'local-motion' && hasAgnesKeys && brief.mode === 'anime-fight') {
      const seedName = item.source.startsWith('seed:') ? item.source.slice(5) : null;
      const agnesOk = tryAgnesVideo(item.sc.motionPrompt, item.outClip, seedName);
      if (agnesOk) {
        item.videoRel = `assets/scene-${item.index}.mp4`;
        item.assetType = 'video';
        item.source += `+agnes:${agnesOk}`;
        continue;
      }
    }

    if (adapter !== 'local-motion' && hasModalUrl && item.resolvedRel.endsWith('.png')) {
      const okModal = await tryModalVideo(item.absImage, lastImagePath, item.sc.motionPrompt, item.outClip);
      if (okModal) {
        item.videoRel = `assets/scene-${item.index}.mp4`;
        item.assetType = 'video';
        item.source += '+modal-wan22';
        continue;
      }
    }

    if (adapter === 'hf-wan' && hasHfTokens && item.resolvedRel.endsWith('.png') && hfClipsUsed < maxHfClips) {
      const usedSpace = tryHfWanVideo(item.absImage, item.sc.motionPrompt, item.outClip, config, lastImagePath);
      if (usedSpace) {
        hfClipsUsed += 1;
        item.videoRel = `assets/scene-${item.index}.mp4`;
        item.assetType = 'video';
        item.source += `+hf-wan:${usedSpace}${lastImagePath ? '+s2e' : ''}`;
        continue;
      }
    } else if (adapter === 'fal-kling' && item.resolvedRel.endsWith('.png')) {
      const ok = await tryFalKlingVideo(item.absImage, item.sc.motionPrompt, item.outClip);
      if (ok) {
        item.videoRel = `assets/scene-${item.index}.mp4`;
        item.assetType = 'video';
        item.source += '+fal-kling';
        continue;
      }
    } else if (adapter === 'gemini-veo' && item.resolvedRel.endsWith('.png')) {
      const ok = await tryGeminiVeoVideo(item.absImage, item.sc.motionPrompt, item.outClip);
      if (ok) {
        item.videoRel = `assets/scene-${item.index}.mp4`;
        item.assetType = 'video';
        item.source += '+gemini-veo';
        continue;
      }
    }

    if (brief.mode === 'anime-fight' && item.resolvedRel.endsWith('.png') && adapter !== 'local-motion') {
      missingForKaggle.push({
        index: item.index,
        image: item.absImage,
        prompt: item.sc.motionPrompt,
        out: item.outClip,
      });
    }
  }

  // Pass 2b: Single batched Kaggle Free T4 GPU job for any remaining scenes
  if (hasKaggleKey && missingForKaggle.length > 0 && adapter !== 'local-motion') {
    const doneIndices = tryKaggleWanBatch(missingForKaggle, runDir, config);
    for (const item of prepared) {
      if (doneIndices.has(item.index)) {
        item.videoRel = `assets/scene-${item.index}.mp4`;
        item.assetType = 'video';
        item.source += '+kaggle-t4-wan22';
      }
    }
  }

  const results = prepared.map((item) => {
    console.log(`  scene-${item.index} (${item.sc.id}): ${item.videoRel || item.resolvedRel} [${item.source}]`);
    return {
      id: item.sc.id,
      index: item.index,
      type: item.assetType,
      image: item.resolvedRel,
      video: item.videoRel,
      source: item.source,
      visualPrompt: item.sc.visualPrompt,
      motionPrompt: item.sc.motionPrompt,
    };
  });

  const visuals = {
    runId: brief.runId,
    mode: brief.mode,
    adapterUsed: adapter,
    scenes: results,
  };
  writeJson(path.join(runDir, 'visuals.json'), visuals);
  console.log(`[agent-3:video] Wrote ${path.join(runDir, 'visuals.json')}`);
}

main().catch((err) => {
  console.error('[agent-3:video] FAILED:', err);
  process.exit(1);
});
