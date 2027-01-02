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

function tryHfWanVideo(imagePath, motionPrompt, outMp4, config) {
  const workerPath = path.join(REPO_ROOT, 'agents', '03b-hf-wan-video.py');
  const pythonBin = findPython();
  const spaces = Array.isArray(config.hfWanSpaces) && config.hfWanSpaces.length > 0
    ? config.hfWanSpaces.join(',')
    : 'prithivMLmods/Wan2.2-Fast,Saravutw/WAN2.2_I2V_LIGHTNING_4-8step_custom,Ridinthatjawn/Wan_2.2_I2V_14B_Custom_Lora';
  try {
    const stdout = execFileSync(
      pythonBin,
      [
        workerPath,
        '--image', imagePath,
        '--prompt', motionPrompt,
        '--out', outMp4,
        '--duration', '3.8',
        '--spaces', spaces,
      ],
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
    const msg = (err.stderr || err.message || '').toString().trim().split(/\r?\n/).slice(-2).join(' | ');
    console.warn(`[agent-3:video] hf-wan fallback: ${msg}`);
    return null;
  }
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
  const requestedAdapter = args.adapter || config.videoAdapter || 'auto';
  const adapter =
    requestedAdapter === 'auto'
      ? (process.env.HF_TOKEN && brief.mode === 'anime-fight' ? 'hf-wan' : 'local-motion')
      : requestedAdapter;
  const maxHfClips = Number(process.env.HF_MAX_CLIPS_PER_RUN || config.hfMaxClipsPerRun || 4);
  let hfClipsUsed = 0;
  const seedAnimeDir = path.join(DATA_DIR, 'seed-assets', 'anime');

  console.log(`[agent-3:video] Mode=${brief.mode} | Adapter=${adapter} (requested=${requestedAdapter}) | Scenes=${brief.scenes.length} | HF_MAX=${maxHfClips}`);

  const results = [];
  for (let i = 0; i < brief.scenes.length; i++) {
    const sc = brief.scenes[i];
    const sceneImgPng = path.join(assetsDir, `scene-${i + 1}.png`);
    const sceneSvg = path.join(assetsDir, `scene-${i + 1}.svg`);
    let resolvedRel = null;
    let assetType = 'image';
    let source = 'svg-fallback';

    // 1. Acquire keyframe image
    const generated = await tryGeminiImage(sc.visualPrompt, sceneImgPng);
    if (generated) {
      resolvedRel = `assets/scene-${i + 1}.png`;
      source = 'gemini-image';
    } else if (brief.mode === 'anime-fight' && process.env.HF_TOKEN && brief.topicKey !== 'kaze-vs-ren') {
      const usedImgSpace = tryHfAnimeImage(sc.visualPrompt, sceneImgPng);
      if (usedImgSpace) {
        resolvedRel = `assets/scene-${i + 1}.png`;
        source = `hf-img:${usedImgSpace}`;
      }
    }
    if (!resolvedRel && brief.mode === 'anime-fight') {
      const seedName = sc.seedImage || 'scene-1-staredown.png';
      const candidate = path.join(seedAnimeDir, seedName);
      if (fs.existsSync(candidate)) {
        fs.copyFileSync(candidate, sceneImgPng);
        resolvedRel = `assets/scene-${i + 1}.png`;
        source = `seed:${seedName}`;
      }
    }

    if (!resolvedRel) {
      // Deterministic crisp dark-editorial SVG backdrop (works 100% offline in CI)
      const svg = makeEditorialSvg(sc.accentColor || '#38bdf8', sc.secondaryColor || '#34d399', i);
      fs.writeFileSync(sceneSvg, svg, 'utf-8');
      resolvedRel = `assets/scene-${i + 1}.svg`;
      source = 'editorial-svg';
    }

    // 2. Check inbox drop-in clips first (manual Kling/PixVerse/Kaggle MP4s), then AI video adapters
    let videoRel = null;
    const absImage = path.join(runDir, resolvedRel);
    const outClip = path.join(assetsDir, `scene-${i + 1}.mp4`);
    const inboxSrc = tryInboxClip(brief.mode, i + 1, outClip);

    if (inboxSrc) {
      videoRel = `assets/scene-${i + 1}.mp4`;
      assetType = 'video';
      source += `+inbox:${inboxSrc}`;
    } else if (adapter === 'hf-wan' && resolvedRel.endsWith('.png') && hfClipsUsed < maxHfClips) {
      const usedSpace = tryHfWanVideo(absImage, sc.motionPrompt, outClip, config);
      if (usedSpace) {
        hfClipsUsed += 1;
        videoRel = `assets/scene-${i + 1}.mp4`;
        assetType = 'video';
        source += `+hf-wan:${usedSpace}`;
      }
    } else if (adapter === 'fal-kling' && resolvedRel.endsWith('.png')) {
      const ok = await tryFalKlingVideo(absImage, sc.motionPrompt, outClip);
      if (ok) {
        videoRel = `assets/scene-${i + 1}.mp4`;
        assetType = 'video';
        source += '+fal-kling';
      }
    } else if (adapter === 'gemini-veo' && resolvedRel.endsWith('.png')) {
      const ok = await tryGeminiVeoVideo(absImage, sc.motionPrompt, outClip);
      if (ok) {
        videoRel = `assets/scene-${i + 1}.mp4`;
        assetType = 'video';
        source += '+gemini-veo';
      }
    }

    results.push({
      id: sc.id,
      index: i + 1,
      type: assetType,
      image: resolvedRel,
      video: videoRel,
      source,
      visualPrompt: sc.visualPrompt,
      motionPrompt: sc.motionPrompt,
    });
    console.log(`  scene-${i + 1} (${sc.id}): ${videoRel || resolvedRel} [${source}]`);
  }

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
