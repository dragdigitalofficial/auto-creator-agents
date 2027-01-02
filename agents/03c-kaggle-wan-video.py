"""Hands-free Kaggle Free T4 GPU (30 hrs/week) batch runner for Wan 2.2 I2V.

Pushes a private GPU kernel containing the scene keyframes & motion prompts,
polls until Kaggle completes, downloads generated MP4 clips, and copies them
into each scene's target output path.
"""
import argparse
import base64
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time


KERNEL_SLUG = "auto-creator-wan22-worker"


def encode_image_compact(img_path: str) -> tuple[str, bool]:
    """Encode image compactly as JPEG base64 (<40 KB) so script stays far below Kaggle's 1 MB limit."""
    try:
        from PIL import Image

        with Image.open(img_path) as im:
            im = im.convert("RGB")
            resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.BICUBIC)
            im.thumbnail((384, 672), resample)
            buf = io.BytesIO()
            im.save(buf, format="JPEG", quality=72, optimize=True)
            return base64.b64encode(buf.getvalue()).decode("ascii"), True
    except Exception:
        with open(img_path, "rb") as f:
            return base64.b64encode(f.read()).decode("ascii"), False


def build_worker_script(jobs_payload: list[dict]) -> str:
    jobs_json = json.dumps(jobs_payload)
    return f'''import base64
import io
import json
import os
import subprocess
import sys
import traceback

os.environ["HF_HOME"] = "/tmp/hf_cache"
os.environ["HUGGINGFACE_HUB_CACHE"] = "/tmp/hf_cache"

try:
    print("[kaggle-wan22] Checking preinstalled packages...", flush=True)
    missing = []
    for mod, pkg in (
        ("diffusers", "diffusers>=0.35.0"),
        ("transformers", "transformers"),
        ("accelerate", "accelerate"),
        ("imageio_ffmpeg", "imageio[ffmpeg]"),
        ("ftfy", "ftfy"),
        ("sentencepiece", "sentencepiece"),
        ("PIL", "pillow"),
    ):
        try:
            __import__(mod)
        except Exception:
            missing.append(pkg)
    if missing:
        print(f"[kaggle-wan22] Installing missing: {{missing}}", flush=True)
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "--no-input", *missing])

    import torch
    from PIL import Image
    from diffusers import AutoencoderKLWan, WanImageToVideoPipeline
    from diffusers.utils import export_to_video

    JOBS = json.loads({jobs_json!r})
    NEG = "blurry, low quality, chaotic, deformed, watermark, bad anatomy, text, logo, subtitles, static"

    if not torch.cuda.is_available():
        raise RuntimeError("No GPU attached to Kaggle kernel. Enable phone verification in Kaggle Settings to unlock free T4 GPU.")

    cap = torch.cuda.get_device_capability(0)
    gpu_name = torch.cuda.get_device_name(0)
    dtype = torch.bfloat16 if cap[0] >= 8 else torch.float16
    print(f"[kaggle-wan22] GPU={{gpu_name}} cc={{cap}} dtype={{dtype}} | jobs={{len(JOBS)}}", flush=True)

    model_id = "Wan-AI/Wan2.2-TI2V-5B-Diffusers"
    print(f"[kaggle-wan22] Loading VAE & {{model_id}}...", flush=True)
    vae = AutoencoderKLWan.from_pretrained(model_id, subfolder="vae", torch_dtype=torch.float32)
    pipe = WanImageToVideoPipeline.from_pretrained(model_id, vae=vae, torch_dtype=dtype)
    pipe.enable_sequential_cpu_offload()
    if hasattr(pipe, "vae") and hasattr(pipe.vae, "enable_tiling"):
        pipe.vae.enable_tiling()

    os.makedirs("/kaggle/working", exist_ok=True)
    for job in JOBS:
        idx = job["index"]
        raw = base64.b64decode(job["image_b64"])
        img = Image.open(io.BytesIO(raw)).convert("RGB").resize((384, 672))
        print(f"[kaggle-wan22] Rendering scene-{{idx}} (384x672, 33 frames, 20 steps)...", flush=True)
        result = pipe(
            image=img,
            prompt=job["prompt"],
            negative_prompt=NEG,
            height=672,
            width=384,
            num_frames=33,
            guidance_scale=5.0,
            num_inference_steps=20,
        )
        out_mp4 = f"/kaggle/working/scene-{{idx}}.mp4"
        export_to_video(result.frames[0], out_mp4, fps=16)
        size_kb = os.path.getsize(out_mp4) / 1024
        print(f"[kaggle-wan22] Saved {{out_mp4}} ({{size_kb:.0f}} KB)", flush=True)
        torch.cuda.empty_cache()

    print("[kaggle-wan22] ALL_DONE", flush=True)
except Exception:
    traceback.print_exc()
    sys.exit(1)
'''


def kaggle_cmd() -> list[str]:
    found = shutil.which("kaggle")
    if found:
        return [found]
    return [sys.executable, "-m", "kaggle"]


def setup_auth(username: str, key: str) -> dict:
    env = os.environ.copy()
    env["KAGGLE_USERNAME"] = username
    env["KAGGLE_KEY"] = key
    if key.startswith("KGAT_"):
        env["KAGGLE_API_TOKEN"] = key

    kaggle_dir = os.path.join(os.path.expanduser("~"), ".kaggle")
    os.makedirs(kaggle_dir, exist_ok=True)
    kaggle_json = os.path.join(kaggle_dir, "kaggle.json")
    with open(kaggle_json, "w", encoding="utf-8") as f:
        json.dump({"username": username, "key": key}, f)
    try:
        os.chmod(kaggle_json, 0o600)
    except OSError:
        pass
    return env


def run_cli(args: list[str], env: dict, timeout: int = 120) -> str:
    proc = subprocess.run(
        [*kaggle_cmd(), *args],
        env=env,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    combined = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
    if proc.returncode != 0:
        raise RuntimeError(f"kaggle {' '.join(args[:2])} failed (rc={proc.returncode}): {combined[:600]}")
    return combined


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--username", default=os.environ.get("KAGGLE_USERNAME") or "dragdigital")
    parser.add_argument("--timeout", type=int, default=960)
    args = parser.parse_args()

    key = (os.environ.get("KAGGLE_API_TOKEN") or os.environ.get("KAGGLE_KEY") or "").strip()
    if not key:
        raise RuntimeError("Missing KAGGLE_KEY / KAGGLE_API_TOKEN")

    with open(args.manifest, "r", encoding="utf-8") as f:
        manifest = json.load(f)
    if not manifest:
        print("OK:kaggle:0/0")
        return

    jobs_payload = []
    has_pil = True
    for item in manifest:
        if not os.path.exists(item["image"]):
            raise RuntimeError(f"Scene image missing: {item['image']}")
        b64_img, used_pil = encode_image_compact(item["image"])
        has_pil = has_pil and used_pil
        jobs_payload.append({
            "index": int(item["index"]),
            "prompt": str(item["prompt"])[:500],
            "image_b64": b64_img,
        })

    env = setup_auth(args.username, key)
    kernel_ref = f"{args.username}/{KERNEL_SLUG}"

    with tempfile.TemporaryDirectory(prefix="kaggle-wan22-") as tmp_dir:
        meta = {
            "id": kernel_ref,
            "title": KERNEL_SLUG,
            "code_file": "wan22_job.py",
            "language": "python",
            "kernel_type": "script",
            "is_private": True,
            "enable_gpu": True,
            "enable_tpu": False,
            "enable_internet": True,
            "dataset_sources": [],
            "competition_sources": [],
            "kernel_sources": [],
        }
        with open(os.path.join(tmp_dir, "kernel-metadata.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=2)
        script_text = build_worker_script(jobs_payload)
        script_kb = len(script_text.encode("utf-8")) // 1024
        with open(os.path.join(tmp_dir, "wan22_job.py"), "w", encoding="utf-8") as f:
            f.write(script_text)

        print(f"[kaggle-wan] Script size={script_kb} KB (pillow={'yes' if has_pil else 'no'})")
        print(f"[kaggle-wan] Pushing {len(jobs_payload)} scene(s) to {kernel_ref} (free T4 GPU)...")
        try:
            push_out = run_cli(["kernels", "push", "-p", tmp_dir], env=env, timeout=120)
        except Exception as push_err:
            if script_kb < 500 and "400" in str(push_err):
                print(
                    "[kaggle-wan] HINT: Script is compact (<500 KB) yet Kaggle returned 400. "
                    "Verify your phone number at https://www.kaggle.com/settings to unlock free T4 GPU.",
                    file=sys.stderr,
                )
            raise
        print(f"[kaggle-wan] {push_out.splitlines()[0] if push_out else 'pushed'}")

        deadline = time.time() + args.timeout
        last_status = ""
        while time.time() < deadline:
            time.sleep(20)
            status_out = run_cli(["kernels", "status", kernel_ref], env=env, timeout=60)
            low = status_out.lower()
            if status_out != last_status:
                print(f"[kaggle-wan] {status_out[:240]}")
                last_status = status_out
            if "complete" in low:
                break
            if "error" in low or "cancel" in low:
                try:
                    err_dir = os.path.join(tmp_dir, "err_logs")
                    os.makedirs(err_dir, exist_ok=True)
                    run_cli(["kernels", "output", kernel_ref, "-p", err_dir], env=env, timeout=60)
                    for fname in sorted(os.listdir(err_dir)):
                        if fname.endswith(".log"):
                            fpath = os.path.join(err_dir, fname)
                            with open(fpath, "r", encoding="utf-8", errors="replace") as lf:
                                lines = [ln.strip() for ln in lf.read().splitlines() if ln.strip()]
                            for ln in lines[-35:]:
                                print(f"[kaggle-log] {ln[:220]}", file=sys.stderr)
                except Exception as log_err:
                    print(f"[kaggle-log] Could not fetch error log: {str(log_err)[:180]}", file=sys.stderr)
                raise RuntimeError(f"Kaggle kernel failed: {status_out[:320]}")
        else:
            raise RuntimeError(f"Kaggle kernel timed out after {args.timeout}s (last status: {last_status[:160]})")

        out_dir = os.path.join(tmp_dir, "output")
        os.makedirs(out_dir, exist_ok=True)
        run_cli(["kernels", "output", kernel_ref, "-p", out_dir], env=env, timeout=180)

        saved = 0
        for item in manifest:
            idx = int(item["index"])
            src = os.path.join(out_dir, f"scene-{idx}.mp4")
            if os.path.exists(src) and os.path.getsize(src) > 50_000:
                os.makedirs(os.path.dirname(os.path.abspath(item["out"])), exist_ok=True)
                shutil.copyfile(src, item["out"])
                saved += 1

        if saved == 0:
            raise RuntimeError("Kaggle kernel finished but produced zero valid scene MP4 files")
        print(f"OK:kaggle:{saved}/{len(manifest)}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"[kaggle-wan] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
