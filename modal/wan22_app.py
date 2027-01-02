"""Optional Modal ($30/mo FREE serverless GPU credit) Wan 2.2 endpoint.

2-minute deploy:
  1. pip install modal
  2. modal setup
  3. modal deploy modal/wan22_app.py
  4. Copy the printed HTTPS URL into GitHub Secret: MODAL_VIDEO_URL
     (Optional: set MODAL_AUTH_TOKEN both in Modal Secret and GitHub Secret.)
"""
import base64
import io
import os
import tempfile

try:
    import modal
except ImportError:
    modal = None


if modal is not None:
    app = modal.App("autocore-wan22-gpu")
    hf_cache = modal.Volume.from_name("autocore-wan22-cache", create_if_missing=True)

    image = modal.Image.debian_slim(python_version="3.11").pip_install(
        "torch",
        "diffusers>=0.35.0",
        "transformers",
        "accelerate",
        "imageio[ffmpeg]",
        "pillow",
        "ftfy",
        "sentencepiece",
        "fastapi[standard]",
    )

    @app.function(
        gpu="L40S",
        timeout=300,
        volumes={"/root/.cache/huggingface": hf_cache},
    )
    @modal.fastapi_endpoint(method="POST")
    def generate_video(payload: dict):
        from fastapi import Response
        from PIL import Image
        import torch
        from diffusers import WanImageToVideoPipeline
        from diffusers.utils import export_to_video

        expected = os.environ.get("MODAL_AUTH_TOKEN", "").strip()
        if expected and payload.get("token") != expected:
            return Response(content="Unauthorized", status_code=401)

        img_b64 = payload.get("image_b64", "")
        prompt = payload.get("prompt", "cinematic 2D shonen anime fight motion")
        width = int(payload.get("width", 704))
        height = int(payload.get("height", 1280))
        num_frames = int(payload.get("num_frames", 65))
        steps = int(payload.get("steps", 28))

        if not img_b64:
            return Response(content="Missing image_b64", status_code=400)
        if ";base64," in img_b64:
            img_b64 = img_b64.split(";base64,", 1)[1]

        raw = base64.b64decode(img_b64)
        img = Image.open(io.BytesIO(raw)).convert("RGB").resize((width, height))

        pipe = WanImageToVideoPipeline.from_pretrained(
            "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
            torch_dtype=torch.bfloat16,
        )
        pipe.enable_model_cpu_offload()
        hf_cache.commit()

        neg = "blurry, low quality, chaotic, deformed, watermark, bad anatomy, text, logo, subtitles, static"
        result = pipe(
            image=img,
            prompt=prompt,
            negative_prompt=neg,
            height=height,
            width=width,
            num_frames=num_frames,
            guidance_scale=5.0,
            num_inference_steps=steps,
        )

        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tf:
            tmp_mp4 = tf.name
        try:
            export_to_video(result.frames[0], tmp_mp4, fps=16)
            with open(tmp_mp4, "rb") as f:
                mp4_bytes = f.read()
        finally:
            if os.path.exists(tmp_mp4):
                os.remove(tmp_mp4)

        return Response(content=mp4_bytes, media_type="video/mp4")
