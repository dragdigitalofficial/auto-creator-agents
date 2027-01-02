import argparse
import base64
import os
import shutil
import sys
import urllib.request


def extract_image_path(result):
    """Handle Gradio return shapes (str, dict, list/tuple)."""
    if result is None:
        return None
    if isinstance(result, str):
        return result
    if isinstance(result, dict):
        for key in ("path", "url", "image"):
            val = result.get(key)
            if isinstance(val, str):
                return val
            if isinstance(val, dict):
                nested = extract_image_path(val)
                if nested:
                    return nested
        return None
    if isinstance(result, (list, tuple)):
        for item in result:
            found = extract_image_path(item)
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
        with urllib.request.urlopen(req, timeout=60) as resp, open(out_path, "wb") as dst:
            shutil.copyfileobj(resp, dst)
    else:
        if not os.path.exists(src):
            raise RuntimeError(f"Gradio output image missing: {src}")
        shutil.copyfile(src, out_path)

    size = os.path.getsize(out_path)
    if size < 30_000:
        os.remove(out_path)
        raise RuntimeError(f"Generated image too small ({size} bytes)")

    # Normalize webp/jpeg bytes to genuine RGB PNG so Wan2.2-Fast data URI matches image/png
    try:
        from PIL import Image

        with Image.open(out_path) as im:
            im.convert("RGB").save(out_path, format="PNG")
    except Exception:
        pass


def run_space(space_id: str, prompt: str, hf_token: str | None) -> str:
    from gradio_client import Client

    print(f"[hf-anime-img] Connecting to {space_id}...")
    client = Client(space_id, token=hf_token)
    neg = "lowres, bad anatomy, bad hands, text, watermark, logo, signature, blurry, 3d render, photorealistic, split screen, UI, hud, comic panels"

    if "animagine-xl" in space_id:
        res = client.predict(
            prompt=prompt,
            negative_prompt=neg,
            seed=0,
            custom_width=832,
            custom_height=1216,
            guidance_scale=5.5,
            num_inference_steps=24,
            sampler="Euler a",
            aspect_ratio_selector="832 x 1216",
            style_selector="Anim4gine",
            use_upscaler=False,
            upscaler_strength=0.55,
            upscale_by=1.5,
            add_quality_tags=True,
            api_name="/generate",
        )
    elif "FLUX.1-schnell" in space_id:
        res = client.predict(
            prompt=prompt,
            seed=0,
            randomize_seed=True,
            width=768,
            height=1344,
            num_inference_steps=4,
            api_name="/infer",
        )
    else:
        raise RuntimeError(f"Unsupported anime image Space: {space_id}")

    img_src = extract_image_path(res)
    if not img_src:
        raise RuntimeError(f"Could not locate image output from {space_id}: {type(res).__name__}")
    return img_src


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument(
        "--spaces",
        default="black-forest-labs/FLUX.1-schnell,Asahina2K/animagine-xl-4.0",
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

    spaces = [s.strip() for s in args.spaces.split(",") if s.strip()]
    last_err = None

    for tok_idx, tok in enumerate(tokens, start=1):
        for space_id in spaces:
            try:
                src = run_space(space_id, args.prompt, tok)
                save_output(src, args.out)
                size_kb = os.path.getsize(args.out) / 1024
                print(f"OK:{space_id} (token#{tok_idx}, {size_kb:.0f} KB)")
                return
            except Exception as err:
                err_txt = str(err)[:220]
                last_err = err_txt
                print(f"[hf-anime-img] token#{tok_idx} {space_id} failed: {err_txt}", file=sys.stderr)
                lower = err_txt.lower()
                if "zerogpu" in lower or "quota" in lower or "exceeded your" in lower:
                    break

    raise RuntimeError(f"All HF anime image Spaces/tokens failed: {last_err}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"[hf-anime-img] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
