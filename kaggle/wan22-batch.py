"""Free Kaggle T4 GPU (30 hrs/week) batch worker for AutoCreator Studio.

Automated execution is handled hands-free by agents/03c-kaggle-wan-video.py,
which pushes Wan-AI/Wan2.2-TI2V-5B-Diffusers jobs to your private Kaggle GPU
kernel whenever Hugging Face ZeroGPU hits its daily limit.

Manual test push (optional):
  kaggle kernels push -p kaggle
"""
import os
import subprocess
import sys


def ensure_packages():
    subprocess.check_call([
        sys.executable, "-m", "pip", "install", "-q",
        "diffusers>=0.35.0", "transformers", "accelerate",
        "imageio[ffmpeg]", "ftfy", "sentencepiece",
    ])


def main():
    ensure_packages()
    print("AutoCreator Wan 2.2 (TI2V-5B) Kaggle GPU worker ready.")
    os.makedirs("/kaggle/working", exist_ok=True)
    with open("/kaggle/working/READY.txt", "w", encoding="utf-8") as f:
        f.write("AutoCreator Wan 2.2 TI2V-5B Kaggle GPU worker initialized.\n")


if __name__ == "__main__":
    main()
