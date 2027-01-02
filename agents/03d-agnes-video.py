"""Free Agnes AI Video API adapter (agnes-video-2.5-flash, 720P, zero GPU).

Based on lcy362/agnes-video-generator's public MIT API protocol:
  POST https://apihub.agnes-ai.com/v1/videos
  GET  https://apihub.agnes-ai.com/v1/videos/{id}
  (fallback GET https://apihub.agnes-ai.com/agnesapi?video_id={id}&model=agnes-video-2.5-flash)

Supports multi-key rotation via AGNES_API_KEY, AGNES_API_KEY_2, AGNES_API_KEY_3.
Get a free key at: https://platform.agnes-ai.com
"""
import argparse
import json
import os
import shutil
import sys
import time
import urllib.error
import urllib.request


BASE_URL = "https://apihub.agnes-ai.com"
MODEL_ID = "agnes-video-2.5-flash"


def http_json(url: str, key: str, payload: dict | None = None, timeout: int = 60) -> tuple[int, dict]:
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "User-Agent": "auto-creator-agents/1.0",
    }
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw[:300]}
        return err.code, body


def extract_video_url(data: dict) -> str:
    if not isinstance(data, dict):
        return ""
    for k in ("video_url", "url", "remixed_from_video_id"):
        v = data.get(k)
        if isinstance(v, str) and v.startswith(("http://", "https://")):
            return v
    for container_key in ("data", "metadata"):
        sub = data.get(container_key)
        if isinstance(sub, dict):
            for k in ("url", "video_url"):
                v = sub.get(k)
                if isinstance(v, str) and v.startswith(("http://", "https://")):
                    return v
    return ""


def download_file(url: str, out_path: str) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "auto-creator-agents/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(out_path, "wb") as dst:
        shutil.copyfileobj(resp, dst)
    size = os.path.getsize(out_path)
    if size < 50_000:
        os.remove(out_path)
        raise RuntimeError(f"Agnes downloaded video too small ({size} bytes)")


def run_with_key(
    key: str,
    prompt: str,
    duration: int,
    first_frame_url: str | None,
    last_frame_url: str | None,
    out_path: str,
    poll_timeout: int,
) -> None:
    secs = str(max(4, min(int(duration), 12)))
    payload: dict = {
        "model": MODEL_ID,
        "prompt": prompt,
        "seconds": secs,
        "size": "720P",
    }
    if first_frame_url:
        # Agnes 2.5 rule: keyframe mode forbids aspect_ratio
        payload["mode"] = "keyframe"
        payload["first_frame"] = first_frame_url
        if last_frame_url:
            payload["last_frame"] = last_frame_url
    else:
        payload["mode"] = "text"
        payload["aspect_ratio"] = "9:16"

    status, body = http_json(f"{BASE_URL}/v1/videos", key, payload=payload, timeout=60)
    if status >= 400:
        raise RuntimeError(f"Agnes submit HTTP {status}: {str(body)[:240]}")

    video_id = body.get("id") or body.get("task_id") or (body.get("data") or {}).get("id")
    if not video_id:
        raise RuntimeError(f"Agnes submit missing video_id: {str(body)[:240]}")

    print(f"[agnes] Submitted {video_id} (mode={payload['mode']}, {secs}s)...", flush=True)
    deadline = time.time() + poll_timeout
    while time.time() < deadline:
        time.sleep(15)
        st, info = http_json(f"{BASE_URL}/v1/videos/{video_id}", key, timeout=45)
        if st == 404 or st == 400:
            st, info = http_json(
                f"{BASE_URL}/agnesapi?video_id={video_id}&model={MODEL_ID}",
                key,
                timeout=45,
            )
        if st >= 500 or st == 429:
            continue
        state = str(info.get("status") or (info.get("data") or {}).get("status") or "").lower()
        if state in ("completed", "succeeded", "done"):
            url = extract_video_url(info)
            if not url:
                raise RuntimeError(f"Agnes completed without video URL: {str(info)[:240]}")
            download_file(url, out_path)
            size_mb = os.path.getsize(out_path) / (1024 * 1024)
            print(f"OK:{MODEL_ID} ({size_mb:.2f} MB)")
            return
        if state in ("failed", "error", "cancelled"):
            raise RuntimeError(f"Agnes task failed: {str(info)[:240]}")

    raise RuntimeError(f"Agnes poll timed out after {poll_timeout}s for {video_id}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--duration", type=int, default=4)
    parser.add_argument("--first-frame-url", default=None)
    parser.add_argument("--last-frame-url", default=None)
    parser.add_argument("--timeout", type=int, default=300)
    args = parser.parse_args()

    keys = [
        k.strip()
        for k in (
            os.environ.get("AGNES_API_KEY"),
            os.environ.get("AGNES_API_KEY_2"),
            os.environ.get("AGNES_API_KEY_3"),
        )
        if k and k.strip()
    ]
    if not keys:
        raise RuntimeError("Missing AGNES_API_KEY")

    last_err = None
    for idx, key in enumerate(keys, start=1):
        try:
            run_with_key(
                key,
                args.prompt,
                args.duration,
                args.first_frame_url or None,
                args.last_frame_url or None,
                args.out,
                args.timeout,
            )
            return
        except Exception as err:
            last_err = str(err)[:260]
            print(f"[agnes] key#{idx} failed: {last_err}", file=sys.stderr)

    raise RuntimeError(f"All Agnes API keys failed: {last_err}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"[agnes] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
