import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { TEMPLATES_DIR, loadConfig, parseArgs } from './lib/config.mjs';
import { findChrome, findFfmpeg } from './lib/runtime.mjs';
import { readJson, writeJson } from './lib/state.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function startStaticServer(templatePath, runDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      if (reqPath === '/template.html') {
        fs.readFile(templatePath, (err, data) => {
          if (err) {
            res.writeHead(404);
            res.end('Template not found');
            return;
          }
          res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
          res.end(data);
        });
        return;
      }

      const safeRel = path.normalize(decodeURIComponent(reqPath)).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(runDir, safeRel);
      if (!filePath.startsWith(runDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function writeFrame(stream, buffer) {
  return new Promise((resolve, reject) => {
    const onErr = (err) => { cleanup(); reject(err); };
    const onDrain = () => { cleanup(); resolve(); };
    const cleanup = () => { stream.off('error', onErr); stream.off('drain', onDrain); };
    stream.on('error', onErr);
    if (stream.write(buffer)) {
      cleanup();
      resolve();
    } else {
      stream.once('drain', onDrain);
    }
  });
}

function buildMetadata(brief, config) {
  const funnel = config.affiliateFunnels[brief.mode] || config.affiliateFunnels['ai-tools'];
  const kw = brief.ctaKeyword || funnel.keyword;
  const trendLead =
    brief.viralScore >= 50 && brief.trendInspiration?.shortTopic
      ? `🔥 Trending today: ${brief.trendInspiration.shortTopic}\n\n`
      : '';

  if (brief.mode === 'anime-fight') {
    const fa = brief.fighters.a;
    const fb = brief.fighters.b;
    const ytTitle = `${fa.name} vs ${fb.name} — Original AI Anime Duel! Who Wins? #Shorts`.slice(0, 98);
    return {
      runId: brief.runId,
      mode: brief.mode,
      viralScore: brief.viralScore ?? null,
      trendTopic: brief.trendInspiration?.topic || null,
      generatedAt: new Date().toISOString(),
      youtube: {
        title: ytTitle,
        description:
          trendLead +
          `${fa.name} (${fa.title} — ${fa.ability}) collides with ${fb.name} (${fb.title} — ${fb.ability}) in this 100% original AI-assisted anime duel!\n\n` +
          `⚡ Want the exact AI workflow & prompts?\n${funnel.offerTitle}: ${funnel.linkPlaceholder}\n\n` +
          `Comment who takes Part 2 below!\n\n#Shorts #Anime #AIAnime #AnimeFight #OriginalAnime`,
        tags: ['shorts', 'anime', 'ai anime', 'anime fight', 'original anime', fa.name.toLowerCase(), fb.name.toLowerCase()],
        pinnedComment: `Who wins Part 2: ${fa.name} or ${fb.name}? 👇\nAI workflow & prompt stack: ${funnel.linkPlaceholder}`,
      },
      instagram: {
        caption:
          trendLead +
          `Who actually wins: ${fa.name} (${fa.title}) vs ${fb.name} (${fb.title})? ⚡🔥\n\n` +
          `100% original anime duel made with our automated AI pipeline.\n\n` +
          `Comment "${kw}" and I'll DM you the exact workflow & prompts 👇\n\n` +
          `#anime #aianime #animefight #originalanime #animeedit #aicreator #reels`,
        hashtags: ['#anime', '#aianime', '#animefight', '#originalanime', '#animeedit', '#aicreator', '#reels'],
        manychatKeyword: kw,
        manychatDm: funnel.dmTemplate,
      },
      facebook: {
        description:
          trendLead +
          `${fa.name} vs ${fb.name} — Original AI Anime Duel!\n\n` +
          `Drop your vote in the comments for Part 2! Comment "${kw}" to get the AI tools we used.\n\n#Anime #AIAnime #Reels`,
      },
    };
  }

  const toolsList = (brief.tools || []).map((t, i) => `${i + 1}. ${t.name} — ${t.role}`).join('\n');
  const ytTitle = `${brief.title} #Shorts`.slice(0, 98);
  return {
    runId: brief.runId,
    mode: brief.mode,
    viralScore: brief.viralScore ?? null,
    trendTopic: brief.trendInspiration?.topic || null,
    generatedAt: new Date().toISOString(),
    youtube: {
      title: ytTitle,
      description:
        trendLead +
        `${brief.title}\n\n${toolsList}\n\n⚡ Get all links & workflow:\n${funnel.linkPlaceholder}\n\n#Shorts #AITools #Productivity #TechHacks #AIWorkflows`,
      tags: ['shorts', 'ai tools', 'productivity', 'automation', 'tech hacks'],
      pinnedComment: `All 3 tool links here 👇 ${funnel.linkPlaceholder}\nWhich one are you testing first?`,
    },
    instagram: {
      caption:
        trendLead +
        `${brief.title} ⚡\n\n${toolsList}\n\nComment "${kw}" and I'll send all 3 links straight to your DMs 👇\n\nSave this before it gets buried.\n\n#aitools #productivityhacks #aistack #techtools #aiworkflows #automation #reels`,
      hashtags: ['#aitools', '#productivityhacks', '#aistack', '#techtools', '#aiworkflows', '#automation', '#reels'],
      manychatKeyword: kw,
      manychatDm: funnel.dmTemplate,
    },
    facebook: {
      description:
        trendLead +
        `${brief.title}\n\n${toolsList}\n\nComment "${kw}" for all 3 links!\n\n#AITools #TechHacks #Reels`,
    },
  };
}

async function main() {
  const args = parseArgs();
  if (!args['run-dir']) throw new Error('Missing --run-dir <path>');
  const skipRender = Boolean(args['skip-render']);

  const config = loadConfig();
  const runDir = path.resolve(args['run-dir']);
  const brief = readJson(path.join(runDir, 'brief.json'));
  const visuals = readJson(path.join(runDir, 'visuals.json'));
  const timings = readJson(path.join(runDir, 'timings.json'));

  const metadata = buildMetadata(brief, config);
  writeJson(path.join(runDir, 'metadata.json'), metadata);
  console.log(`[agent-4:assemble] Wrote ${path.join(runDir, 'metadata.json')}`);

  if (skipRender) {
    console.log('[agent-4:assemble] --skip-render enabled; skipping Chrome/FFmpeg render.');
    return;
  }

  const templateFile = brief.mode === 'anime-fight' ? 'anime-fight.html' : 'ai-tools.html';
  const templatePath = path.join(TEMPLATES_DIR, templateFile);
  const qaDir = path.join(runDir, 'qa');
  fs.mkdirSync(qaDir, { recursive: true });

  const voPath = path.join(runDir, 'voiceover.mp3');
  const musicPath = path.join(runDir, 'music.wav');
  const sfxPath = path.join(runDir, 'sfx.wav');
  const outMp4 = path.join(runDir, 'final.mp4');

  const chromePath = findChrome();
  const ffmpegPath = findFfmpeg();
  const fps = timings.fps || config.fps || 30;
  const totalFrames = Math.ceil(timings.duration * fps);
  const musicVol = brief.mode === 'anime-fight' ? '0.16' : '0.14';

  const { server, port } = await startStaticServer(templatePath, runDir);
  let browser;
  try {
    console.log(`[agent-4:assemble] Chrome=${chromePath} | Template=${templateFile}`);
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--autoplay-policy=no-user-gesture-required',
      ],
    });

    const page = await browser.newPage();
    page.on('pageerror', (err) => {
      console.error('[agent-4:assemble] Page runtime error:', err.message);
    });
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
    await page.goto(`http://127.0.0.1:${port}/template.html`, { waitUntil: 'domcontentloaded' });

    await page.evaluate((payload) => window.initReel(payload), { brief, timings, visuals, config });

    await page.evaluate(async () => {
      const imgs = Array.from(document.querySelectorAll('img'));
      await Promise.all(
        imgs.map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise((res) => {
            img.addEventListener('load', res, { once: true });
            img.addEventListener('error', res, { once: true });
          });
        })
      );
      await Promise.race([document.fonts.ready, new Promise((res) => setTimeout(res, 3000))]);
    });

    // Save 5 QA midpoint screenshots
    for (let i = 0; i < timings.scenes.length; i++) {
      const sc = timings.scenes[i];
      const midT = (sc.start + sc.end) / 2;
      await page.evaluate((t) => window.renderFrame(t), midT);
      const qaPath = path.join(qaDir, `scene-${i + 1}.png`);
      await page.screenshot({ path: qaPath, type: 'png' });
      console.log(`  QA frame: ${qaPath} (t=${midT.toFixed(2)}s)`);
    }

    const ffmpegArgs = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(fps),
      '-i', 'pipe:0',
      '-i', voPath,
      '-i', musicPath,
      '-i', sfxPath,
      '-filter_complex',
      `[1:a]volume=1.18[vo];[2:a]volume=${musicVol}[mus];[3:a]volume=0.45[sfx];[vo][mus][sfx]amix=inputs=3:duration=longest:dropout_transition=0:normalize=0[aout]`,
      '-map', '0:v:0',
      '-map', '[aout]',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-crf', '18',
      '-preset', 'veryfast',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '48000',
      '-ac', '2',
      '-shortest',
      '-movflags', '+faststart',
      outMp4,
    ];

    console.log(`[agent-4:assemble] Encoding ${totalFrames} frames -> ${outMp4}`);
    const ff = spawn(ffmpegPath, ffmpegArgs, { stdio: ['pipe', 'inherit', 'pipe'] });
    ff.stdin.on('error', (err) => {
      console.warn(`[agent-4:assemble] FFmpeg stdin error: ${err.message}`);
    });
    let ffStderr = '';
    ff.stderr.on('data', (c) => { ffStderr += c.toString(); });
    const ffDone = new Promise((resolve, reject) => {
      ff.on('error', reject);
      ff.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg exited with code ${code}\n${ffStderr}`));
      });
    });

    for (let f = 0; f < totalFrames; f++) {
      await page.evaluate((t) => window.renderFrame(t), f / fps);
      const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
      await writeFrame(ff.stdin, buf);
      if ((f + 1) % 150 === 0 || f + 1 === totalFrames) {
        console.log(`  Frame ${f + 1}/${totalFrames} (${Math.round(((f + 1) / totalFrames) * 100)}%)`);
      }
    }

    ff.stdin.end();
    await ffDone;
    const stat = fs.existsSync(outMp4) ? fs.statSync(outMp4) : null;
    if (!stat || stat.size < 200_000) {
      throw new Error(`Rendered video is missing or too small (${stat?.size || 0} bytes): ${outMp4}`);
    }
    console.log(`[agent-4:assemble] Render complete: ${outMp4} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error('[agent-4:assemble] FAILED:', err);
  process.exit(1);
});
