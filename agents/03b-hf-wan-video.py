import argparse
import base64
import mimetypes
import os
import shutil
import sys
import urllib.request


def extract_video_path(result):
    """Handle Gradio return shapes (str, dict, list/tuple)."""
    if result is None:
        return None
    if isinstance(result, str):
        return result
    if isinstance(result, dict):
        for key in ("video", "path", "url"):
            val = result.get(key)
            if isinstance(val, str):
                return val
            if isinstance(val, dict):
                nested = extract_video_path(val)
                if nested:
                    return nested
        return None
    if isinstance(result, (list, tuple)):
        for item in result:
            found = extract_video_path(item)
            if found:
                return found
    return None


def save_output(src: str, out_path: str) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    if src.startswith("data:"):
        if ";base64," not in src:
            raise RuntimeError("Unsupported data URI format (missing ;base64,)")
        _, b64_data = src.split(";base64,", 1)
        raw = base64.b64decode(b64_data)
        with open(out_path, "wb") as dst:
            dst.write(raw)
    elif src.startswith("http://") or src.startswith("https://"):
        req = urllib.request.Request(src, headers={"User-Agent": "auto-creator-agents/1.0"})
        with urllib.request.urlopen(req, timeout=90) as resp, open(out_path, "wb") as dst:
            shutil.copyfileobj(resp, dst)
    else:
        if not os.path.exists(src):
            raise RuntimeError(f"Gradio output file missing: {src}")
        shutil.copyfile(src, out_path)

    size = os.path.getsize(out_path)
    if size < 50_000:
        os.remove(out_path)
        raise RuntimeError(f"Generated video too small ({size} bytes)")


def run_space(
    space_id: str,
    image_path: str,
    prompt: str,
    duration: float,
    hf_token: str | None,
    last_image_path: str | None = None,
) -> str:
    from gradio_client import Client, handle_file

    has_last = bool(last_image_path and os.path.exists(last_image_path))
    print(f"[hf-wan] Connecting to {space_id} (last_image={'yes' if has_last else 'no'})...")
    client = Client(space_id, token=hf_token)
    neg = "blurry, low quality, chaotic, deformed, watermark, bad anatomy, text, logo, subtitles"

    if "WAN2.2_I2V_LIGHTNING" in space_id or "Wan-2.2-pro-Superb" in space_id:
        res = client.predict(
            input_image=handle_file(image_path),
            last_image=handle_file(last_image_path) if has_last else None,
            prompt=prompt,
            steps=4,
            negative_prompt=neg,
            duration_seconds=float(duration),
            guidance_scale=1,
            guidance_scale_2=1,
            seed=42,
            randomize_seed=True,
            quality=5,
            scheduler="UniPCMultistep",
            flow_shift=3.0,
            frame_multiplier=16,
            safe_mode=False,
            video_component=True,
            api_name="/generate_video",
        )
    elif "Wan_2.2_I2V_14B" in space_id:
        res = client.predict(
            input_image=handle_file(image_path),
            last_image=handle_file(last_image_path) if has_last else None,
            prompt=prompt,
            steps=4,
            negative_prompt=neg,
            duration_seconds=float(duration),
            guidance_scale=1,
            guidance_scale_2=1,
            seed=42,
            randomize_seed=True,
            quality=5,
            scheduler="UniPCMultistep",
            flow_shift=3.0,
            frame_multiplier=16,
            safe_mode=False,
            speed_preset="Built-in Lightning · 4 steps (fastest)",
            video_component=True,
            api_name="/generate_video",
        )
    elif "Wan2.2-Fast" in space_id:
        mime = mimetypes.guess_type(image_path)[0] or "image/png"
        with open(image_path, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        data_uri = f"data:{mime};base64,{b64}"
        res = client.predict(
            image_b64=data_uri,
            prompt=prompt,
            steps=4,
            negative_prompt=neg,
            duration_seconds=float(duration),
            guidance_scale=1,
            guidance_scale_2=1,
            seed=42,
            randomize_seed=True,
            api_name="/generate_video",
        )
    else:
        res = client.predict(
            input_image=handle_file(image_path),
            prompt=prompt,
            duration_seconds=float(duration),
            api_name="/generate_video",
        )

    video_src = extract_video_path(res)
    if not video_src:
        raise RuntimeError(f"Could not locate video output in response from {space_id}: {type(res).__name__}")
    return video_src


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True)
    parser.add_argument("--last-image", default=None)
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--duration", type=float, default=3.8)
    parser.add_argument(
        "--spaces",
        default="Saravutw/WAN2.2_I2V_LIGHTNING_4-8step_custom,prithivMLmods/Wan2.2-Fast,prashant-AI-ML/Wan-2.2-pro-Superb",
    )
    args = parser.parse_args()

    raw_tokens = [
        os.environ.get("HF_TOKEN"),
        os.environ.get("HF_TOKEN_2"),
        os.environ.get("HF_TOKEN_3"),
    ]
    tokens = [t.strip() for t in raw_tokens if t and t.strip()]
    if not tokens:
        tokens = [None]

    if not os.path.exists(args.image):
        raise RuntimeError(f"Input image not found: {args.image}")

    spaces = [s.strip() for s in args.spaces.split(",") if s.strip()]
    last_err = None

    for tok_idx, tok in enumerate(tokens, start=1):
        for space_id in spaces:
            try:
                src = run_space(
                    space_id,
                    args.image,
                    args.prompt,
                    args.duration,
                    tok,
                    last_image_path=args.last_image,
                )
                save_output(src, args.out)
                size_mb = os.path.getsize(args.out) / (1024 * 1024)
                print(f"OK:{space_id} (token#{tok_idx}, {size_mb:.2f} MB)")
                return
            except Exception as err:
                err_txt = str(err)[:220]
                last_err = err_txt
                print(f"[hf-wan] token#{tok_idx} {space_id} failed: {err_txt}", file=sys.stderr)
                lower = err_txt.lower()
                if "zerogpu" in lower or "quota" in lower or "exceeded your" in lower:
                    # ZeroGPU quota is per-account; skip remaining Spaces on this token
                    break

    raise RuntimeError(f"All HF Wan 2.2 Spaces/tokens failed: {last_err}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"[hf-wan] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
