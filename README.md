# Auto Creator Agents (5-Agent Automated Content Factory)

A standalone, **GitHub-Actions-ready multi-agent pipeline** that automatically researches topics, picks winning formats from live analytics, generates scripts, neural voiceovers, music/SFX, animated 9:16 vertical videos, word-synced captions, publishes to **YouTube Shorts, Instagram Reels, and Facebook Reels**, and tracks progress toward monetization every night.

Putting the code in a **public GitHub repo** gives you **free GitHub Actions compute minutes** on standard Linux runners—just keep **all API keys and OAuth tokens in GitHub Encrypted Secrets**, never inside repo files.

---

## Architecture (5 Closed-Loop Agents)

| Agent | File | Role |
| :--- | :--- | :--- |
| **1. Research & Decision** | `agents/01-research-agent.mjs` | Fetches lightweight trend signals, reads `data/analytics.json` (epsilon-greedy exploit/explore), skips repeats in `data/history.json`, and builds `brief.json` for either **Original AI Anime Duels** or **AI Tools Stacks**. |
| **2. Voiceover & Audio** | `agents/02-voice-audio-agent.py` | Generates neural voiceover (`edge-tts`) with exact word-level timestamps (`timings.json`) plus genre-matched 48kHz stereo music & combat/UI SFX. |
| **3. Video & Visuals** | `agents/03-video-agent.mjs` | Pluggable adapter: `local-motion` (free seed keyframes / SVG backdrops + Gemini Images optional), `fal-kling` (Kling I2V), or `gemini-veo`. |
| **4. Captions & Assembly** | `agents/04-caption-assemble-agent.mjs` | Renders deterministic 30fps `1080×1920` MP4 via headless Chrome + FFmpeg with single-word dynamic captions, camera shakes, 1-frame impact flashes (anime mode), and platform-specific copy (`metadata.json`). |
| **5. Publisher & Monitor** | `agents/05-publish-monitor-agent.mjs` | Publishes via official YouTube Data API v3 & Meta Graph API (with GitHub Release video hosting for IG Reels), polls live stats nightly, scores winning formats back into `data/analytics.json`, and updates `MONETIZATION_DASHBOARD.md`. |

---

## Quickstart (Local Test)

```bash
npm install
pip install edge-tts
node agents/orchestrator.mjs --mode anime-fight --dry-run
```

For AI Tools mode:
```bash
node agents/orchestrator.mjs --mode ai-tools --dry-run
```

Run just the monetization monitor dashboard:
```bash
node agents/05-publish-monitor-agent.mjs monitor
```

---

## Deploy to a Public GitHub Repo (Free Automation)

1. Push **this folder only** (`auto-creator-agents/`) as a new **public** GitHub repository:
   ```bash
   cd auto-creator-agents
   git init
   git add .
   git commit -m "feat: initial 5-agent automated creator factory"
   git branch -M main
   git remote add origin https://github.com/<YOUR_USER>/<YOUR_REPO>.git
   git push -u origin main
   ```
2. In GitHub → **Settings → Secrets and variables → Actions**, add any secrets you want from the table below.
3. In GitHub → **Actions → Daily Multi-Agent Content Pipeline**, click **Run workflow** (leave `dry_run: true` first to inspect artifacts safely, then switch to `false` once tokens are connected).

> **Security:** Never commit `.env`, API keys, or OAuth tokens into a public repo. Only store them in **GitHub Secrets**.

---

## Meta Privacy Policy & Data Deletion URLs (Free via GitHub Pages)

Meta requires valid HTTPS **Privacy Policy** and **Data Deletion Instructions** URLs before switching an App to Live mode (and Google OAuth asks for a Privacy Policy too). Ready-made pages are already included in `docs/`.

1. Push this repo to GitHub.
2. Open **Settings → Pages → Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main`
   - **Folder:** `/docs`
   - Click **Save**.
3. Wait ~1 minute, then replace `contact@yourdomain.com` in `docs/privacy.html` and `docs/data-deletion.html` with your real email and paste these URLs into **Meta App Settings → Basic**:
   - **Privacy Policy URL:** `https://<YOUR_USER>.github.io/<YOUR_REPO>/privacy.html`
   - **Data Deletion Instructions URL:** `https://<YOUR_USER>.github.io/<YOUR_REPO>/data-deletion.html`

---

## GitHub Secrets Reference

| Secret | Required For | Notes |
| :--- | :--- | :--- |
| `CREATOR_HANDLE` | Branding HUD | e.g., `@yourhandle` |
| `GEMINI_API_KEY` | Optional AI scripts / Veo | Falls back cleanly to local scripts if unset |
| `OPENAI_API_KEY` | Optional script fallback | Used only if `GEMINI_API_KEY` is absent |
| `VIDEO_ADAPTER` | Video generation | `local-motion` (default free), `fal-kling`, or `gemini-veo` |
| `FAL_KEY` | Kling I2V motion video | Needed only if `VIDEO_ADAPTER=fal-kling` |
| `YOUTUBE_CLIENT_ID` / `SECRET` / `REFRESH_TOKEN` | YouTube Shorts upload & stats | Official YouTube Data API v3 OAuth2 refresh token |
| `META_ACCESS_TOKEN` | IG & FB Reels + stats | Long-lived Meta Graph API Page/IG token |
| `IG_USER_ID` | Instagram Reels publishing | Must be an IG Professional account linked to a FB Page |
| `FB_PAGE_ID` | Facebook Reels publishing | Numeric Page ID |

---

## Early Monetization Playbook (Why Wait for Ad Revenue?)

- **YouTube Shorts YPP** requires **1,000 subscribers + 10M Shorts views in 90 days** (or 4,000 watch hours).
- **Instagram & Facebook bonuses** are typically invite-based.
- **How to earn from Week 1:**
  1. Keep all anime episodes **100% original characters** (`data/anime_roster.json`) so you stay safe from anime studio strikes and YouTube Inauthentic Content rejections.
  2. Connect **ManyChat** to the comment triggers baked into every post (`ANIME` for anime duels, `STACK` for AI tool Reels) to auto-DM recurring SaaS affiliate links (20–40% monthly commission).
  3. Put the same link in every **YouTube Shorts pinned comment** (generated automatically in `metadata.json`).
