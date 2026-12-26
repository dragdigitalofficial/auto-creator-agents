const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function redactSecrets(text) {
  if (!text) return '';
  return String(text)
    .replace(/([?&](?:access_token|key|client_secret|refresh_token)=)[^&\s"'<>]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]+/gi, '$1[REDACTED]')
    .replace(/(OAuth\s+)[A-Za-z0-9._\-+/=]+/gi, '$1[REDACTED]');
}

export async function readSafeErrorBody(res, maxLen = 300) {
  try {
    const raw = await res.text();
    const cleaned = redactSecrets(raw).replace(/\s+/g, ' ').trim();
    return cleaned.slice(0, maxLen);
  } catch {
    return '';
  }
}

export async function fetchWithRetry(
  url,
  options = {},
  { retries = 3, timeoutMs = 30000, backoffMs = 1500 } = {}
) {
  let lastErr = null;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!RETRYABLE_STATUSES.has(res.status) || attempt === retries - 1) {
        return res;
      }
      const delay = backoffMs * Math.pow(2, attempt);
      console.warn(`[net] Retryable HTTP ${res.status} (attempt ${attempt + 1}/${retries}); waiting ${delay}ms`);
      await sleep(delay);
    } catch (err) {
      lastErr = err;
      if (attempt === retries - 1) break;
      const delay = backoffMs * Math.pow(2, attempt);
      console.warn(`[net] Network error (${redactSecrets(err.message)}) (attempt ${attempt + 1}/${retries}); waiting ${delay}ms`);
      await sleep(delay);
    }
  }
  throw new Error(`Request failed after ${retries} attempts: ${redactSecrets(lastErr?.message || 'unknown error')}`);
}

export async function openOrUpdateAlertIssue(title, body) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) {
    return { sent: false, reason: 'GITHUB_TOKEN or GITHUB_REPOSITORY not set' };
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'auto-creator-agents',
    'Content-Type': 'application/json',
  };

  try {
    const listRes = await fetchWithRetry(
      `https://api.github.com/repos/${repo}/issues?state=open&labels=automated-alert&per_page=30`,
      { headers },
      { retries: 2, timeoutMs: 15000 }
    );

    if (listRes.ok) {
      const issues = await listRes.json();
      const existing = Array.isArray(issues) ? issues.find((i) => i.title === title) : null;
      if (existing) {
        const cRes = await fetchWithRetry(
          `https://api.github.com/repos/${repo}/issues/${existing.number}/comments`,
          { method: 'POST', headers, body: JSON.stringify({ body }) },
          { retries: 2, timeoutMs: 15000 }
        );
        return { sent: cRes.ok, action: 'commented', issueNumber: existing.number };
      }
    }

    const createRes = await fetchWithRetry(
      `https://api.github.com/repos/${repo}/issues`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title,
          body,
          labels: ['automated-alert'],
        }),
      },
      { retries: 2, timeoutMs: 15000 }
    );
    if (!createRes.ok) {
      // Retry without labels in case repo doesn't allow auto-creating labels
      const fallbackRes = await fetchWithRetry(
        `https://api.github.com/repos/${repo}/issues`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ title, body }),
        },
        { retries: 2, timeoutMs: 15000 }
      );
      if (!fallbackRes.ok) {
        return { sent: false, reason: `HTTP ${fallbackRes.status}` };
      }
      const fb = await fallbackRes.json();
      return { sent: true, action: 'created-no-label', issueNumber: fb.number };
    }
    const created = await createRes.json();
    return { sent: true, action: 'created', issueNumber: created.number };
  } catch (err) {
    console.warn(`[net] Could not open/update GitHub alert issue: ${redactSecrets(err.message)}`);
    return { sent: false, reason: err.message };
  }
}
