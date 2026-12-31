import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, loadConfig, parseArgs } from './lib/config.mjs';
import { fetchWithRetry, openOrUpdateAlertIssue, readSafeErrorBody, redactSecrets } from './lib/net.mjs';
import { readAnalytics, readHistory, readJson, writeAnalytics, writeHistory, writeJson } from './lib/state.mjs';

function pctBar(val, target, width = 16) {
  const ratio = target > 0 ? Math.max(0, Math.min(1, val / target)) : 0;
  const filled = Math.round(ratio * width);
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${(ratio * 100).toFixed(1)}%`;
}

function isTokenExpiredHint(status, bodyText) {
  if (status === 401) return true;
  if (!bodyText) return false;
  return /invalid_grant|expired|code"?\s*:\s*190|oauth/i.test(bodyText);
}

async function uploadToGitHubRelease(runId, mp4Path) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo || !fs.existsSync(mp4Path)) {
    return { url: null, reason: 'GITHUB_TOKEN or GITHUB_REPOSITORY missing' };
  }

  const tag = `run-${runId}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'auto-creator-agents',
  };

  let release;
  const getRes = await fetchWithRetry(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, { headers }, { retries: 2, timeoutMs: 20000 });
  if (getRes.ok) {
    release = await getRes.json();
  } else {
    const createRes = await fetchWithRetry(
      `https://api.github.com/repos/${repo}/releases`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tag_name: tag,
          name: `Auto Run ${runId}`,
          body: 'Automated short-form video asset hosted for Meta Graph API publishing.',
          draft: false,
          prerelease: false,
        }),
      },
      { retries: 3, timeoutMs: 30000 }
    );
    if (!createRes.ok) {
      const detail = await readSafeErrorBody(createRes);
      return { url: null, reason: `GitHub release create failed: HTTP ${createRes.status} ${detail}` };
    }
    release = await createRes.json();
  }

  const uploadUrl = release.upload_url.replace('{?name,label}', `?name=final.mp4`);
  const bytes = fs.readFileSync(mp4Path);
  const upRes = await fetchWithRetry(
    uploadUrl,
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'video/mp4',
        'Content-Length': String(bytes.length),
      },
      body: bytes,
    },
    { retries: 2, timeoutMs: 120000 }
  );

  if (!upRes.ok) {
    const existing = (release.assets || []).find((a) => a.name === 'final.mp4');
    if (existing?.browser_download_url) return { url: existing.browser_download_url, reason: 'reused-existing' };
    const detail = await readSafeErrorBody(upRes);
    return { url: null, reason: `GitHub asset upload failed: HTTP ${upRes.status} ${detail}` };
  }
  const asset = await upRes.json();
  return { url: asset.browser_download_url, reason: 'uploaded' };
}

async function getYouTubeAccessToken() {
  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;

  const res = await fetchWithRetry(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    },
    { retries: 3, timeoutMs: 25000 }
  );
  if (!res.ok) {
    const body = await readSafeErrorBody(res);
    throw new Error(`YouTube OAuth token refresh failed: HTTP ${res.status} (${body})`);
  }
  const data = await res.json();
  return data.access_token;
}

async function publishYouTube(mp4Path, metadata, config, dryRun) {
  const missing = ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN'].filter((k) => !process.env[k]);
  if (dryRun || missing.length > 0) {
    return { status: 'dry-run', id: null, note: dryRun ? 'DRY_RUN=true' : `Missing secrets: ${missing.join(', ')}` };
  }
  const token = await getYouTubeAccessToken();
  const bytes = fs.readFileSync(mp4Path);
  const privacy = process.env.YOUTUBE_PRIVACY || config.platforms?.youtube?.privacyDefault || 'public';

  const initRes = await fetchWithRetry(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'video/mp4',
        'X-Upload-Content-Length': String(bytes.length),
      },
      body: JSON.stringify({
        snippet: {
          title: metadata.youtube.title,
          description: metadata.youtube.description,
          tags: metadata.youtube.tags,
          categoryId: '24',
        },
        status: {
          privacyStatus: privacy,
          selfDeclaredMadeForKids: false,
        },
      }),
    },
    { retries: 3, timeoutMs: 30000 }
  );
  if (!initRes.ok) {
    const body = await readSafeErrorBody(initRes);
    throw new Error(`YouTube resumable init failed: HTTP ${initRes.status} (${body})`);
  }
  const location = initRes.headers.get('location');
  if (!location) throw new Error('YouTube resumable init missing Location header');

  const upRes = await fetchWithRetry(
    location,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length) },
      body: bytes,
    },
    { retries: 2, timeoutMs: 120000 }
  );
  if (!upRes.ok) {
    const body = await readSafeErrorBody(upRes);
    throw new Error(`YouTube binary upload failed: HTTP ${upRes.status} (${body})`);
  }
  const data = await upRes.json();
  return { status: 'published', id: data.id, url: `https://youtube.com/shorts/${data.id}` };
}

async function resolveMetaContext(config = {}) {
  const userToken = process.env.META_ACCESS_TOKEN || null;
  let pageId = process.env.FB_PAGE_ID || config.fbPageId || null;
  let igUserId = process.env.IG_USER_ID || null;
  let pageToken = userToken;
  let pageName = null;
  const alerts = [];

  if (!userToken) {
    return { userToken: null, pageToken: null, pageId, igUserId, pageName, alerts };
  }

  const encToken = encodeURIComponent(userToken);

  // Safe identity & permission diagnostics (never logs tokens)
  try {
    const meRes = await fetchWithRetry(
      `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encToken}`,
      {},
      { retries: 2, timeoutMs: 20000 }
    );
    if (meRes.ok) {
      const me = await meRes.json();
      console.log(`[agent-5:meta] Token identity: id=${me.id || 'unknown'} | name="${me.name || 'unknown'}"`);
    } else {
      const body = await readSafeErrorBody(meRes);
      console.warn(`[agent-5:meta] /me check HTTP ${meRes.status}: ${body}`);
    }
  } catch (err) {
    console.warn(`[agent-5:meta] /me check error: ${redactSecrets(err.message)}`);
  }

  try {
    const permRes = await fetchWithRetry(
      `https://graph.facebook.com/v21.0/me/permissions?access_token=${encToken}`,
      {},
      { retries: 2, timeoutMs: 20000 }
    );
    if (permRes.ok) {
      const permData = await permRes.json();
      const granted = (Array.isArray(permData.data) ? permData.data : [])
        .filter((p) => p.status === 'granted')
        .map((p) => p.permission);
      console.log(`[agent-5:meta] Granted permissions (${granted.length}): ${granted.join(', ') || 'NONE'}`);
    } else {
      const body = await readSafeErrorBody(permRes);
      console.warn(`[agent-5:meta] /me/permissions HTTP ${permRes.status}: ${body}`);
    }
  } catch (err) {
    console.warn(`[agent-5:meta] /me/permissions error: ${redactSecrets(err.message)}`);
  }

  const applyPages = (pages, sourceLabel) => {
    const summary = pages.map((p) => `${p.id}("${p.name || ''}", ig=${p.instagram_business_account?.id || p.connected_instagram_account?.id || 'none'})`).join(', ');
    console.log(`[agent-5:meta] ${sourceLabel} returned ${pages.length} page(s)${summary ? `: ${summary}` : ''}`);
    const matched = (pageId && pages.find((p) => String(p.id) === String(pageId))) || pages[0] || null;
    if (matched) {
      if (pageId && String(matched.id) !== String(pageId)) {
        console.log(`[agent-5:meta] Replacing configured FB_PAGE_ID=${pageId} with Graph API Page ID=${matched.id}`);
      }
      pageId = String(matched.id);
      pageName = matched.name || null;
      if (matched.access_token) pageToken = matched.access_token;
      const discoveredIg = matched.instagram_business_account?.id || matched.connected_instagram_account?.id || null;
      if (!igUserId && discoveredIg) {
        igUserId = String(discoveredIg);
        console.log(`[agent-5:meta] Auto-discovered IG_USER_ID=${igUserId} from Page "${pageName || pageId}"`);
      }
      return true;
    }
    return false;
  };

  let foundFromList = false;
  try {
    const accRes = await fetchWithRetry(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,instagram_business_account,connected_instagram_account&access_token=${encToken}`,
      {},
      { retries: 2, timeoutMs: 25000 }
    );
    if (accRes.ok) {
      const acc = await accRes.json();
      const pages = Array.isArray(acc.data) ? acc.data : [];
      foundFromList = applyPages(pages, '/me/accounts');
    } else {
      const body = await readSafeErrorBody(accRes);
      const hint = isTokenExpiredHint(accRes.status, body) ? ' (META_ACCESS_TOKEN expired/invalid — rotate token!)' : '';
      alerts.push(`Meta /me/accounts HTTP ${accRes.status}${hint}: ${body}`);
    }
  } catch (err) {
    alerts.push(`Meta /me/accounts error: ${redactSecrets(err.message)}`);
  }

  // System User fallback: /me/assigned_pages
  if (!foundFromList) {
    try {
      const apRes = await fetchWithRetry(
        `https://graph.facebook.com/v21.0/me/assigned_pages?fields=id,name,access_token,instagram_business_account,connected_instagram_account&access_token=${encToken}`,
        {},
        { retries: 2, timeoutMs: 25000 }
      );
      if (apRes.ok) {
        const ap = await apRes.json();
        const pages = Array.isArray(ap.data) ? ap.data : [];
        foundFromList = applyPages(pages, '/me/assigned_pages');
      } else {
        const body = await readSafeErrorBody(apRes);
        console.warn(`[agent-5:meta] /me/assigned_pages HTTP ${apRes.status}: ${body}`);
      }
    } catch (err) {
      console.warn(`[agent-5:meta] /me/assigned_pages error: ${redactSecrets(err.message)}`);
    }
  }

  // Fallback directly by FB_PAGE_ID if pageToken or igUserId is still missing
  if (pageId && (!igUserId || pageToken === userToken)) {
    try {
      const pRes = await fetchWithRetry(
        `https://graph.facebook.com/v21.0/${pageId}?fields=id,name,access_token,instagram_business_account,connected_instagram_account&access_token=${encToken}`,
        {},
        { retries: 2, timeoutMs: 25000 }
      );
      if (pRes.ok) {
        const p = await pRes.json();
        if (!pageName && p.name) pageName = p.name;
        if (p.access_token) pageToken = p.access_token;
        const discoveredIg = p.instagram_business_account?.id || p.connected_instagram_account?.id || null;
        if (!igUserId && discoveredIg) {
          igUserId = String(discoveredIg);
          console.log(`[agent-5:meta] Auto-discovered IG_USER_ID=${igUserId} from Page ${pageId}`);
        }
      } else {
        const body = await readSafeErrorBody(pRes);
        alerts.push(`Meta Page ${pageId} lookup HTTP ${pRes.status}: ${body}`);
      }
    } catch (err) {
      alerts.push(`Meta Page ${pageId} lookup error: ${redactSecrets(err.message)}`);
    }
  }

  if (pageId) {
    console.log(`[agent-5:meta] Resolved FB_PAGE_ID=${pageId}${pageName ? ` (${pageName})` : ''} | IG_USER_ID=${igUserId || 'NOT_LINKED'}`);
  }
  if (!igUserId) {
    alerts.push('Instagram Business/Creator account ID (IG_USER_ID) could not be auto-discovered. Confirm the IG account is Professional and linked to your Facebook Page.');
  }

  return { userToken, pageToken, pageId, igUserId, pageName, alerts };
}

async function publishInstagram(publicVideoUrl, metadata, meta, dryRun) {
  const token = meta?.userToken;
  const igUserId = meta?.igUserId;
  if (dryRun || !token || !igUserId || !publicVideoUrl) {
    return {
      status: 'dry-run',
      id: null,
      note: dryRun
        ? 'DRY_RUN=true'
        : !token
          ? 'Missing secret: META_ACCESS_TOKEN'
          : !igUserId
            ? 'IG_USER_ID not found (link IG Professional account to FB Page or set IG_USER_ID secret)'
            : 'Missing public video_url (needs GitHub Release)',
    };
  }

  const createRes = await fetchWithRetry(
    `https://graph.facebook.com/v21.0/${igUserId}/media`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        media_type: 'REELS',
        video_url: publicVideoUrl,
        caption: metadata.instagram.caption,
        share_to_feed: true,
        access_token: token,
      }),
    },
    { retries: 3, timeoutMs: 30000 }
  );
  if (!createRes.ok) {
    const body = await readSafeErrorBody(createRes);
    throw new Error(`IG container create failed: HTTP ${createRes.status} (${body})`);
  }
  const created = await createRes.json();
  const containerId = created.id;

  // Poll container processing status strictly before publishing
  let finished = false;
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const stRes = await fetchWithRetry(
      `https://graph.facebook.com/v21.0/${containerId}?fields=status_code&access_token=${encodeURIComponent(token)}`,
      {},
      { retries: 2, timeoutMs: 20000 }
    );
    if (!stRes.ok) continue;
    const st = await stRes.json();
    if (st.status_code === 'FINISHED') {
      finished = true;
      break;
    }
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') {
      throw new Error(`IG media processing ${st.status_code} for container ${containerId}`);
    }
  }

  if (!finished) {
    throw new Error(`IG media container ${containerId} did not finish processing within 120s`);
  }

  const pubRes = await fetchWithRetry(
    `https://graph.facebook.com/v21.0/${igUserId}/media_publish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creation_id: containerId, access_token: token }),
    },
    { retries: 3, timeoutMs: 30000 }
  );
  if (!pubRes.ok) {
    const body = await readSafeErrorBody(pubRes);
    throw new Error(`IG media publish failed: HTTP ${pubRes.status} (${body})`);
  }
  const pub = await pubRes.json();
  return { status: 'published', id: pub.id };
}

async function publishFacebook(mp4Path, metadata, meta, dryRun) {
  const token = meta?.pageToken;
  const pageId = meta?.pageId;
  if (dryRun || !token || !pageId) {
    return {
      status: 'dry-run',
      id: null,
      note: dryRun ? 'DRY_RUN=true' : !token ? 'Missing secret: META_ACCESS_TOKEN' : 'Missing secret: FB_PAGE_ID',
    };
  }
  const bytes = fs.readFileSync(mp4Path);

  const startRes = await fetchWithRetry(
    `https://graph.facebook.com/v21.0/${pageId}/video_reels`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upload_phase: 'start', access_token: token }),
    },
    { retries: 3, timeoutMs: 30000 }
  );
  if (!startRes.ok) {
    const body = await readSafeErrorBody(startRes);
    throw new Error(`FB Reel start failed: HTTP ${startRes.status} (${body})`);
  }
  const startData = await startRes.json();

  const upRes = await fetchWithRetry(
    startData.upload_url,
    {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${token}`,
        offset: '0',
        file_size: String(bytes.length),
        'Content-Type': 'application/octet-stream',
      },
      body: bytes,
    },
    { retries: 2, timeoutMs: 120000 }
  );
  if (!upRes.ok) {
    const body = await readSafeErrorBody(upRes);
    throw new Error(`FB Reel binary upload failed: HTTP ${upRes.status} (${body})`);
  }

  const finRes = await fetchWithRetry(
    `https://graph.facebook.com/v21.0/${pageId}/video_reels`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        upload_phase: 'finish',
        video_id: startData.video_id,
        video_state: 'PUBLISHED',
        description: metadata.facebook.description,
        access_token: token,
      }),
    },
    { retries: 3, timeoutMs: 30000 }
  );
  if (!finRes.ok) {
    const body = await readSafeErrorBody(finRes);
    throw new Error(`FB Reel publish failed: HTTP ${finRes.status} (${body})`);
  }
  return { status: 'published', id: startData.video_id };
}

async function cmdPublish(args, config) {
  if (!args['run-dir']) throw new Error('Missing --run-dir <path>');
  const runDir = path.resolve(args['run-dir']);
  const brief = readJson(path.join(runDir, 'brief.json'));
  const metadata = readJson(path.join(runDir, 'metadata.json'));
  const mp4Path = path.join(runDir, 'final.mp4');

  const dryRun = args['dry-run'] ? true : (config.dryRunEnv ?? false);
  console.log(`[agent-5:publish] Run=${brief.runId} | Mode=${brief.mode} | DryRun=${dryRun}`);

  const alerts = [];
  const meta = !dryRun ? await resolveMetaContext(config) : { userToken: null, pageToken: null, pageId: process.env.FB_PAGE_ID || config.fbPageId || null, igUserId: process.env.IG_USER_ID || null, pageName: null, alerts: [] };
  if (meta.alerts.length > 0) alerts.push(...meta.alerts);

  let releaseUrl = null;
  if (!dryRun && config.platforms?.instagram?.enabled && meta.userToken && meta.igUserId) {
    const rel = await uploadToGitHubRelease(brief.runId, mp4Path);
    releaseUrl = rel.url;
    console.log(`[agent-5:publish] GitHub Release asset: ${releaseUrl || rel.reason}`);
    if (!releaseUrl) alerts.push(`GitHub Release upload warning: ${rel.reason}`);
  }

  const published = {};
  const canRenderVideo = fs.existsSync(mp4Path);

  if (config.platforms?.youtube?.enabled) {
    try {
      published.youtube = await publishYouTube(mp4Path, metadata, config, dryRun || !canRenderVideo);
    } catch (err) {
      const msg = redactSecrets(err.message);
      published.youtube = { status: 'error', id: null, note: msg };
      alerts.push(`YouTube publish error: ${msg}`);
    }
    console.log(`  YouTube  : ${published.youtube.status}${published.youtube.note ? ` (${published.youtube.note})` : ''}`);
  }

  if (config.platforms?.instagram?.enabled) {
    try {
      published.instagram = await publishInstagram(releaseUrl, metadata, meta, dryRun || !canRenderVideo);
    } catch (err) {
      const msg = redactSecrets(err.message);
      published.instagram = { status: 'error', id: null, note: msg };
      alerts.push(`Instagram publish error: ${msg}`);
    }
    console.log(`  Instagram: ${published.instagram.status}${published.instagram.note ? ` (${published.instagram.note})` : ''}`);
  }

  if (config.platforms?.facebook?.enabled) {
    try {
      published.facebook = await publishFacebook(mp4Path, metadata, meta, dryRun || !canRenderVideo);
    } catch (err) {
      const msg = redactSecrets(err.message);
      published.facebook = { status: 'error', id: null, note: msg };
      alerts.push(`Facebook publish error: ${msg}`);
    }
    console.log(`  Facebook : ${published.facebook.status}${published.facebook.note ? ` (${published.facebook.note})` : ''}`);
  }

  if (alerts.length > 0 && !dryRun) {
    await openOrUpdateAlertIssue(
      '[AutoCreator] Publishing Alert — Action Needed',
      `Run \`${brief.runId}\` encountered live publishing error(s):\n\n${alerts.map((a) => `- ${a}`).join('\n')}\n\nCheck your GitHub Secrets / token expiration.`
    );
  }

  const history = readHistory();
  history.runs = history.runs || [];
  const entry = {
    runId: brief.runId,
    createdAt: brief.createdAt,
    mode: brief.mode,
    hookStyle: brief.hookStyle,
    topicKey: brief.topicKey,
    title: brief.title,
    viralScore: brief.viralScore ?? null,
    trendTopic: brief.trendInspiration?.topic || null,
    ctaKeyword: brief.ctaKeyword,
    rendered: canRenderVideo,
    published,
  };
  const existingIdx = history.runs.findIndex((r) => r.runId === brief.runId);
  if (existingIdx >= 0) history.runs[existingIdx] = entry;
  else history.runs.push(entry);
  writeHistory(history);
  writeJson(path.join(runDir, 'publish-report.json'), entry);
  console.log(`[agent-5:publish] Updated data/history.json (${history.runs.length} total runs)`);
}

async function pollLiveMetrics(history, analytics, config = {}) {
  const alerts = [];

  // YouTube Data API v3 polling
  try {
    const token = await getYouTubeAccessToken();
    if (token) {
      const chRes = await fetchWithRetry(
        'https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true',
        { headers: { Authorization: `Bearer ${token}` } },
        { retries: 2, timeoutMs: 25000 }
      );
      if (chRes.ok) {
        const ch = await chRes.json();
        const stats = ch?.items?.[0]?.statistics;
        if (stats) {
          analytics.platforms.youtube.connected = true;
          analytics.platforms.youtube.subscribers = Number(stats.subscriberCount || 0);
          analytics.platforms.youtube.shortsViews90d = Number(stats.viewCount || 0);
        }
      } else {
        const body = await readSafeErrorBody(chRes);
        const hint = isTokenExpiredHint(chRes.status, body) ? ' (token may be expired)' : '';
        alerts.push(`YouTube metrics poll HTTP ${chRes.status}${hint}: ${body}`);
      }

      const ytIds = history.runs.map((r) => r.published?.youtube?.id).filter(Boolean).slice(-50);
      analytics.platforms.youtube.videosTracked = ytIds.length;
      if (ytIds.length > 0) {
        const vRes = await fetchWithRetry(
          `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(ytIds.join(','))}`,
          { headers: { Authorization: `Bearer ${token}` } },
          { retries: 2, timeoutMs: 25000 }
        );
        if (vRes.ok) {
          const vd = await vRes.json();
          const map = new Map((vd.items || []).map((i) => [i.id, i.statistics]));
          for (const run of history.runs) {
            const vid = run.published?.youtube?.id;
            if (vid && map.has(vid)) {
              const s = map.get(vid);
              run.metrics = run.metrics || {};
              run.metrics.youtubeViews = Number(s.viewCount || 0);
              run.metrics.youtubeLikes = Number(s.likeCount || 0);
              run.metrics.youtubeComments = Number(s.commentCount || 0);
            }
          }
        }
      }
    }
  } catch (err) {
    const msg = redactSecrets(err.message);
    console.warn(`[agent-5:monitor] YouTube poll warning: ${msg}`);
    alerts.push(`YouTube auth/poll error: ${msg}`);
  }

  // Meta Graph API polling (auto-discovers IG_USER_ID and Page Access Token)
  const meta = await resolveMetaContext(config);
  if (meta.alerts.length > 0) alerts.push(...meta.alerts);

  if (meta.userToken && meta.igUserId) {
    try {
      const tok = encodeURIComponent(meta.userToken);
      const igRes = await fetchWithRetry(
        `https://graph.facebook.com/v21.0/${meta.igUserId}?fields=followers_count,media_count&access_token=${tok}`,
        {},
        { retries: 2, timeoutMs: 25000 }
      );
      if (igRes.ok) {
        const ig = await igRes.json();
        analytics.platforms.instagram.connected = true;
        analytics.platforms.instagram.followers = Number(ig.followers_count || 0);
      } else {
        const body = await readSafeErrorBody(igRes);
        const hint = isTokenExpiredHint(igRes.status, body) ? ' (META_ACCESS_TOKEN expired/invalid — rotate token!)' : '';
        alerts.push(`Instagram metrics poll HTTP ${igRes.status}${hint}: ${body}`);
      }

      const igRuns = history.runs.filter((r) => r.published?.instagram?.id);
      analytics.platforms.instagram.reelsTracked = igRuns.length;
      let totalLikes = 0; let totalComments = 0;
      for (const run of igRuns.slice(-20)) {
        const mRes = await fetchWithRetry(
          `https://graph.facebook.com/v21.0/${run.published.instagram.id}?fields=like_count,comments_count&access_token=${tok}`,
          {},
          { retries: 2, timeoutMs: 20000 }
        );
        if (mRes.ok) {
          const m = await mRes.json();
          run.metrics = run.metrics || {};
          run.metrics.igLikes = Number(m.like_count || 0);
          run.metrics.igComments = Number(m.comments_count || 0);
          totalLikes += run.metrics.igLikes;
          totalComments += run.metrics.igComments;
        }
      }
      analytics.platforms.instagram.totalLikes = totalLikes;
      analytics.platforms.instagram.totalComments = totalComments;
    } catch (err) {
      const msg = redactSecrets(err.message);
      console.warn(`[agent-5:monitor] Instagram poll warning: ${msg}`);
      alerts.push(`Instagram poll error: ${msg}`);
    }
  }

  // Facebook Page Graph API polling
  if (meta.pageToken && meta.pageId) {
    try {
      const tok = encodeURIComponent(meta.pageToken);
      const fbRes = await fetchWithRetry(
        `https://graph.facebook.com/v21.0/${meta.pageId}?fields=followers_count,fan_count&access_token=${tok}`,
        {},
        { retries: 2, timeoutMs: 25000 }
      );
      if (fbRes.ok) {
        const fb = await fbRes.json();
        analytics.platforms.facebook.connected = true;
        analytics.platforms.facebook.followers = Number(fb.followers_count || fb.fan_count || 0);
      } else {
        const body = await readSafeErrorBody(fbRes);
        const hint = isTokenExpiredHint(fbRes.status, body) ? ' (META_ACCESS_TOKEN expired/invalid — rotate token!)' : '';
        alerts.push(`Facebook metrics poll HTTP ${fbRes.status}${hint}: ${body}`);
      }
      analytics.platforms.facebook.reelsTracked = history.runs.filter((r) => r.published?.facebook?.id).length;
    } catch (err) {
      const msg = redactSecrets(err.message);
      console.warn(`[agent-5:monitor] Facebook poll warning: ${msg}`);
      alerts.push(`Facebook poll error: ${msg}`);
    }
  }

  return alerts;
}

function recomputeFeedbackScores(history, analytics) {
  const modeAgg = {
    'anime-fight': { runs: 0, totalViews: 0, totalEngagements: 0, score: 1.0 },
    'ai-tools': { runs: 0, totalViews: 0, totalEngagements: 0, score: 1.0 },
  };
  const hookAgg = {};

  for (const r of history.runs || []) {
    const m = r.mode;
    if (!modeAgg[m]) modeAgg[m] = { runs: 0, totalViews: 0, totalEngagements: 0, score: 1.0 };
    const views = Number(r.metrics?.youtubeViews || 0) + Number(r.metrics?.igPlays || 0) + Number(r.metrics?.fbPlays || 0);
    const eng =
      Number(r.metrics?.youtubeLikes || 0) +
      Number(r.metrics?.youtubeComments || 0) * 3 +
      Number(r.metrics?.igLikes || 0) +
      Number(r.metrics?.igComments || 0) * 3;
    modeAgg[m].runs += 1;
    modeAgg[m].totalViews += views;
    modeAgg[m].totalEngagements += eng;

    const hs = r.hookStyle || 'default';
    if (!hookAgg[hs]) hookAgg[hs] = { runs: 0, totalWeight: 0, score: 1.0 };
    hookAgg[hs].runs += 1;
    hookAgg[hs].totalWeight += views + eng * 10 + 1;
  }

  for (const key of Object.keys(modeAgg)) {
    const a = modeAgg[key];
    a.score = a.runs > 0 ? Number(((a.totalViews + a.totalEngagements * 12) / a.runs + 1).toFixed(2)) : 1.0;
  }
  for (const key of Object.keys(hookAgg)) {
    const h = hookAgg[key];
    h.score = Number((h.totalWeight / h.runs).toFixed(2));
  }

  analytics.modeScores = modeAgg;
  analytics.hookScores = hookAgg;
}

function buildRecommendations(analytics, config) {
  const recs = [];
  const yt = analytics.platforms.youtube;
  const ig = analytics.platforms.instagram;
  const fb = analytics.platforms.facebook;
  const th = config.monetizationThresholds;

  if (!yt.connected) recs.push('Add `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and `YOUTUBE_REFRESH_TOKEN` to GitHub Secrets for live Shorts auto-posting & YPP tracking.');
  if (!ig.connected || !fb.connected) recs.push('Add `META_ACCESS_TOKEN` and `FB_PAGE_ID` to GitHub Secrets to automate Instagram & Facebook Reels (`IG_USER_ID` is auto-discovered if linked to your Page).');
  if (!process.env.FAL_KEY && !process.env.GEMINI_API_KEY) recs.push('Optional upgrade: add `GEMINI_API_KEY` (smarter daily scripts & Veo video) or `FAL_KEY` (Kling I2V anime motion).');
  if (yt.subscribers < th.youtubeSubscribers) recs.push(`YouTube YPP needs ${th.youtubeSubscribers - yt.subscribers} more subscribers — pin an affiliate link comment on every Short to earn from Day 1.`);
  if (ig.followers < th.igFollowersTarget) recs.push(`Grow IG to ${th.igFollowersTarget}+ followers using ManyChat auto-DM triggers ("ANIME" / "STACK") to monetize early via recurring SaaS affiliates.`);
  if (fb.followers < th.fbFollowersTarget) recs.push('Cross-post every Reel to Facebook Reels and reply to the top 5 comments to unlock Reels monetization eligibility faster.');
  recs.push('Keep anime episodes 100% original characters (no copyrighted IP) to pass YouTube Inauthentic Content & Meta Originality monetization checks.');
  return recs;
}

function writeDashboardMarkdown(analytics, history, config) {
  const th = config.monetizationThresholds;
  const yt = analytics.platforms.youtube;
  const ig = analytics.platforms.instagram;
  const fb = analytics.platforms.facebook;
  const activeAlerts = analytics.alerts || [];

  const alertSection = activeAlerts.length > 0
    ? `> **⚠️ Health & Token Alerts (${activeAlerts.length})**\n${activeAlerts.map((a) => `> - ${a}`).join('\n')}\n\n`
    : `> **✅ Pipeline Health:** All configured APIs healthy — zero token or publish errors detected.\n\n`;

  const recentRows = (history.runs || [])
    .slice(-12)
    .reverse()
    .map(
      (r) =>
        `| \`${r.runId}\` | ${r.mode} | ${r.title} | ${r.viralScore != null ? `${r.viralScore}/100` : '-'} | ${r.published?.youtube?.status || '-'} | ${r.published?.instagram?.status || '-'} | ${r.published?.facebook?.status || '-'} |`
    )
    .join('\n');

  const md = `# Monetization & Live Channel Dashboard

_Last updated: ${analytics.updatedAt}_

${alertSection}## 1. Platform Monetization Readiness

| Platform | API Status | Current Metric | Target | Progress |
| :--- | :---: | :--- | :--- | :--- |
| **YouTube Shorts (Subs)** | ${yt.connected ? '🟢 Live' : '🟡 Dry-Run'} | ${yt.subscribers} subs | ${th.youtubeSubscribers} subs | \`${pctBar(yt.subscribers, th.youtubeSubscribers)}\` |
| **YouTube Shorts (Views)** | ${yt.connected ? '🟢 Live' : '🟡 Dry-Run'} | ${yt.shortsViews90d.toLocaleString()} views | ${th.youtubeShortsViews90d.toLocaleString()} | \`${pctBar(yt.shortsViews90d, th.youtubeShortsViews90d)}\` |
| **Instagram Reels** | ${ig.connected ? '🟢 Live' : '🟡 Dry-Run'} | ${ig.followers} followers | ${th.igFollowersTarget} followers | \`${pctBar(ig.followers, th.igFollowersTarget)}\` |
| **Facebook Reels** | ${fb.connected ? '🟢 Live' : '🟡 Dry-Run'} | ${fb.followers} followers | ${th.fbFollowersTarget} followers | \`${pctBar(fb.followers, th.fbFollowersTarget)}\` |

## 2. Mode Performance (Feeds Agent 1 Decisions)

| Mode | Runs | Total Views | Weighted Engagements | Feedback Score |
| :--- | :---: | :---: | :---: | :---: |
| \`anime-fight\` | ${analytics.modeScores['anime-fight']?.runs || 0} | ${analytics.modeScores['anime-fight']?.totalViews || 0} | ${analytics.modeScores['anime-fight']?.totalEngagements || 0} | **${analytics.modeScores['anime-fight']?.score ?? 1.0}** |
| \`ai-tools\` | ${analytics.modeScores['ai-tools']?.runs || 0} | ${analytics.modeScores['ai-tools']?.totalViews || 0} | ${analytics.modeScores['ai-tools']?.totalEngagements || 0} | **${analytics.modeScores['ai-tools']?.score ?? 1.0}** |

## 3. Early Monetization Next Actions

${(analytics.recommendations || []).map((r) => `- ${r}`).join('\n')}

## 4. Recent Automated Runs (${(history.runs || []).length} total)

| Run ID | Mode | Title | Viral Score | YouTube | Instagram | Facebook |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
${recentRows || '| _No runs yet_ | - | - | - | - | - | - |'}
`;

  const outPath = path.join(REPO_ROOT, 'MONETIZATION_DASHBOARD.md');
  fs.writeFileSync(outPath, md, 'utf-8');
  return outPath;
}

async function cmdMonitor(config) {
  const history = readHistory();
  const analytics = readAnalytics();

  const alerts = await pollLiveMetrics(history, analytics, config);
  recomputeFeedbackScores(history, analytics);
  analytics.updatedAt = new Date().toISOString();
  analytics.alerts = alerts;
  analytics.recommendations = buildRecommendations(analytics, config);

  if (alerts.length > 0) {
    await openOrUpdateAlertIssue(
      '[AutoCreator] Analytics / Token Health Alert',
      `The nightly monetization monitor detected ${alerts.length} alert(s):\n\n${alerts.map((a) => `- ${a}`).join('\n')}\n\nPlease rotate any expired OAuth token in GitHub Secrets.`
    );
  }

  writeHistory(history);
  writeAnalytics(analytics);
  const dashPath = writeDashboardMarkdown(analytics, history, config);
  console.log(`[agent-5:monitor] Updated data/analytics.json and ${dashPath} (alerts=${alerts.length})`);
}

async function main() {
  const args = parseArgs();
  const sub = args._[0] || 'monitor';
  const config = loadConfig();

  if (sub === 'publish') await cmdPublish(args, config);
  else if (sub === 'monitor') await cmdMonitor(config);
  else throw new Error(`Unknown subcommand "${sub}". Use "publish" or "monitor".`);
}

main().catch((err) => {
  console.error('[agent-5] FAILED:', redactSecrets(err.message));
  process.exit(1);
});
