import argparse
import asyncio
import json
import math
import os
import random
import re
import struct
import wave
import edge_tts

SAMPLE_RATE = 48000


def norm_word(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", w.lower())


def find_word_start(words: list[dict], target: str, min_index: int = 0) -> tuple[int, float]:
    target_norm = norm_word(target)
    for idx in range(min_index, len(words)):
        if norm_word(words[idx]["word"]) == target_norm:
            return idx, words[idx]["start"]
    return -1, -1.0


async def synthesize_once(vo_path: str, script: str, voice: str, rate: str) -> tuple[list[dict], float]:
    communicate = edge_tts.Communicate(
        script,
        voice=voice,
        rate=rate,
        boundary="WordBoundary",
    )

    words: list[dict] = []
    audio_bytes = bytearray()

    async for chunk in communicate.stream():
        ctype = chunk.get("type")
        if ctype == "audio":
            audio_bytes.extend(chunk["data"])
        elif ctype == "WordBoundary":
            start = chunk["offset"] / 1e7
            duration = chunk["duration"] / 1e7
            end = start + duration
            words.append({
                "word": chunk["text"],
                "start": round(start, 4),
                "end": round(end, 4),
            })

    if not audio_bytes:
        raise RuntimeError("edge-tts returned empty audio stream")
    if not words:
        raise RuntimeError("edge-tts returned zero WordBoundary events")

    with open(vo_path, "wb") as f:
        f.write(audio_bytes)

    total_duration = round(words[-1]["end"] + 1.0, 3)
    return words, total_duration


async def generate_voiceover(run_dir: str, script: str, voice: str, rate: str) -> tuple[list[dict], float]:
    vo_path = os.path.join(run_dir, "voiceover.mp3")
    backup_voices = [voice]
    for fallback in ("en-US-GuyNeural", "en-US-JennyNeural"):
        if fallback not in backup_voices:
            backup_voices.append(fallback)

    backoffs = [2, 5, 10]
    last_err: Exception | None = None

    for v in backup_voices:
        for attempt in range(3):
            try:
                if v != voice or attempt > 0:
                    print(f"[agent-2:voice] Retry voice={v} (attempt {attempt + 1}/3)...")
                return await synthesize_once(vo_path, script, v, rate)
            except Exception as err:
                last_err = err
                print(f"[agent-2:voice] edge-tts error ({v}, attempt {attempt + 1}/3): {err}")
                if attempt < 2:
                    await asyncio.sleep(backoffs[attempt])

    raise RuntimeError(f"All edge-tts retries and backup voices failed: {last_err}")


def build_scenes(words: list[dict], brief_scenes: list[dict], total_duration: float) -> list[dict]:
    starts = [0.0]
    search_from = 0
    count = len(brief_scenes)

    for i in range(1, count):
        bw = brief_scenes[i].get("boundaryWord", "")
        idx, t_start = find_word_start(words, bw, search_from + 1) if bw else (-1, -1.0)
        if idx == -1:
            # Fallback proportional split if LLM altered the word
            t_start = round((total_duration - 0.8) * (i / count), 4)
        else:
            search_from = idx
        starts.append(round(t_start, 4))

    scenes = []
    for i, sc in enumerate(brief_scenes):
        s_t = starts[i]
        e_t = starts[i + 1] if i + 1 < count else total_duration
        if e_t <= s_t:
            e_t = min(total_duration, s_t + 0.5)
        scenes.append({
            "id": sc["id"],
            "start": round(s_t, 4),
            "end": round(e_t, 4),
        })
    return scenes


def write_stereo_wav(path: str, left: list[float], right: list[float]) -> None:
    n = len(left)
    pcm = bytearray(n * 4)
    pack_into = struct.pack_into
    for i in range(n):
        l_val = max(-0.98, min(0.98, left[i]))
        r_val = max(-0.98, min(0.98, right[i]))
        pack_into("<hh", pcm, i * 4, int(l_val * 32767), int(r_val * 32767))

    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm)


def generate_anime_music(duration: float, out_path: str) -> None:
    """138 BPM dark anime battle pulse / phonk-inspired bassline & minor synth stabs."""
    n_samples = int(math.ceil(duration * SAMPLE_RATE))
    left = [0.0] * n_samples
    right = [0.0] * n_samples

    beat_dur = 60.0 / 138.0
    bar_dur = beat_dur * 4.0
    # Dark Phrygian/minor progression: D minor -> Bb -> C -> A
    chords = [
        (73.42, [146.83, 174.61, 220.00, 293.66]),
        (58.27, [116.54, 174.61, 233.08, 293.66]),
        (65.41, [130.81, 196.00, 261.63, 329.63]),
        (55.00, [110.00, 164.81, 220.00, 277.18]),
    ]

    rng = random.Random(77)
    lp = 0.0
    two_pi = 2.0 * math.pi
    fade_in = 0.25
    fade_out = 1.0

    for i in range(n_samples):
        t = i / SAMPLE_RATE
        chord_idx = int(t / bar_dur) % len(chords)
        in_bar = t % bar_dur
        beat_t = t % beat_dur
        eighth_t = t % (beat_dur * 0.5)
        beat_num = int(t / beat_dur) % 4

        bass_f, notes = chords[chord_idx]

        # Driving gritty sub-bass pulse on eighth notes
        bass_env = math.exp(-eighth_t * 9.5)
        bass_sig = math.sin(two_pi * bass_f * t) + 0.35 * math.sin(two_pi * bass_f * 2.0 * t)
        bass = math.tanh(bass_sig * 1.4) * 0.20 * bass_env

        # Tense cinematic pad
        chord_env = min(1.0, in_bar / 0.05) * min(1.0, (bar_dur - in_bar) / 0.05)
        pad_l = 0.0
        pad_r = 0.0
        for idx, f in enumerate(notes):
            det = 1.0 + (0.0025 if idx % 2 == 0 else -0.0025)
            pad_l += (0.8 * math.sin(two_pi * f * t) + 0.2 * math.sin(two_pi * f * 2.0 * t))
            pad_r += (0.8 * math.sin(two_pi * f * det * t) + 0.2 * math.sin(two_pi * f * 2.0 * det * t))
        pad_l = (pad_l / len(notes)) * 0.17 * chord_env
        pad_r = (pad_r / len(notes)) * 0.17 * chord_env

        # Punchy trap/anime kick on beats 0 and 2.5
        kick = 0.0
        if beat_num in (0, 2) and beat_t < 0.16:
            kf = 42.0 + 110.0 * math.exp(-beat_t * 36.0)
            kick = 0.28 * math.sin(two_pi * kf * beat_t) * math.exp(-beat_t * 18.0)

        # Crisp snare tick on beats 1 and 3
        white = rng.uniform(-1.0, 1.0)
        lp = lp * 0.65 + white * 0.35
        snare = 0.0
        if beat_num in (1, 3) and beat_t < 0.08:
            snare = 0.11 * (white - lp * 0.4) * math.exp(-beat_t * 48.0)

        # Fast hat
        hat = 0.032 * (white - lp) * math.exp(-eighth_t * 75.0) if eighth_t < 0.045 else 0.0

        env = 1.0
        if t < fade_in:
            env = t / fade_in
        elif t > duration - fade_out:
            env = max(0.0, (duration - t) / fade_out)

        left[i] = (bass + pad_l + kick + snare + hat * 0.85) * env
        right[i] = (bass + pad_r + kick + snare + hat * 1.15) * env

    write_stereo_wav(out_path, left, right)


def generate_tools_music(duration: float, out_path: str) -> None:
    """112 BPM warm lo-fi ambient tech bed."""
    n_samples = int(math.ceil(duration * SAMPLE_RATE))
    left = [0.0] * n_samples
    right = [0.0] * n_samples

    beat_dur = 60.0 / 112.0
    bar_dur = beat_dur * 4.0
    chords = [
        (110.00, [220.00, 261.63, 329.63, 392.00, 493.88]),
        (87.31, [174.61, 220.00, 261.63, 329.63, 392.00]),
        (130.81, [261.63, 329.63, 392.00, 493.88, 587.33]),
        (98.00, [196.00, 246.94, 293.66, 329.63, 440.00]),
    ]

    rng = random.Random(42)
    lp = 0.0
    two_pi = 2.0 * math.pi
    fade_in = 0.4
    fade_out = 1.2

    for i in range(n_samples):
        t = i / SAMPLE_RATE
        chord_idx = int(t / bar_dur) % len(chords)
        in_bar = t % bar_dur
        beat_t = t % beat_dur
        eighth_t = t % (beat_dur * 0.5)
        beat_num = int(t / beat_dur) % 4

        bass_f, notes = chords[chord_idx]
        chord_env = min(1.0, in_bar / 0.08) * min(1.0, (bar_dur - in_bar) / 0.08)

        bass = 0.14 * math.sin(two_pi * bass_f * t) + 0.025 * math.sin(two_pi * bass_f * 2.0 * t)
        pad_l = 0.0
        pad_r = 0.0
        for idx, f in enumerate(notes):
            det = 1.0 + (0.0018 if idx % 2 == 0 else -0.0018)
            pad_l += 0.85 * math.sin(two_pi * f * t) + 0.15 * math.sin(two_pi * f * 2.0 * t)
            pad_r += 0.85 * math.sin(two_pi * f * det * t) + 0.15 * math.sin(two_pi * f * 2.0 * det * t)
        pad_l = (pad_l / len(notes)) * 0.22 * chord_env
        pad_r = (pad_r / len(notes)) * 0.22 * chord_env

        kick = 0.0
        if beat_num in (0, 2) and beat_t < 0.14:
            kf = 48.0 + 75.0 * math.exp(-beat_t * 38.0)
            kick = 0.16 * math.sin(two_pi * kf * beat_t) * math.exp(-beat_t * 22.0)

        white = rng.uniform(-1.0, 1.0)
        lp = lp * 0.72 + white * 0.28
        hat = 0.024 * (white - lp) * math.exp(-eighth_t * 65.0) if eighth_t < 0.06 else 0.0

        env = 1.0
        if t < fade_in:
            env = t / fade_in
        elif t > duration - fade_out:
            env = max(0.0, (duration - t) / fade_out)

        left[i] = (bass + pad_l + kick + hat * 0.8) * env
        right[i] = (bass + pad_r + kick + hat * 1.1) * env

    write_stereo_wav(out_path, left, right)


def add_whoosh_pop(left: list[float], right: list[float], center_t: float, rng: random.Random, heavy: bool = False) -> None:
    n = len(left)
    half_win = 0.12 if heavy else 0.095
    start_i = max(0, int((center_t - half_win) * SAMPLE_RATE))
    end_i = min(n, int((center_t + half_win) * SAMPLE_RATE))
    lp = 0.0
    two_pi = 2.0 * math.pi
    for i in range(start_i, end_i):
        dt = (i / SAMPLE_RATE) - center_t
        norm = (dt + half_win) / (2.0 * half_win)
        bell = math.sin(math.pi * norm) ** 2
        white = rng.uniform(-1.0, 1.0)
        lp = lp * 0.82 + white * 0.18
        whoosh = lp * bell * (0.30 if heavy else 0.22)
        pop = 0.0
        if 0.0 <= dt < 0.09:
            p_freq = (220.0 if heavy else 175.0) * math.exp(-dt * 18.0) + 52.0
            pop = (0.38 if heavy else 0.24) * math.sin(two_pi * p_freq * dt) * math.exp(-dt * 32.0)
        left[i] += whoosh * 0.9 + pop
        right[i] += whoosh * 1.1 + pop


def add_anime_clash(left: list[float], right: list[float], start_t: float, rng: random.Random) -> None:
    """Sub-bass boom + metallic blade clang + shockwave hiss."""
    n = len(left)
    dur = 0.85
    s_i = max(0, int(start_t * SAMPLE_RATE))
    e_i = min(n, int((start_t + dur) * SAMPLE_RATE))
    two_pi = 2.0 * math.pi
    lp = 0.0
    for i in range(s_i, e_i):
        dt = (i / SAMPLE_RATE) - start_t
        boom_f = 38.0 + 130.0 * math.exp(-dt * 16.0)
        boom = 0.42 * math.sin(two_pi * boom_f * dt) * math.exp(-dt * 4.5)
        clang = (
            0.12 * math.sin(two_pi * 1640.0 * dt)
            + 0.09 * math.sin(two_pi * 2410.0 * dt)
            + 0.06 * math.sin(two_pi * 3820.0 * dt)
        ) * math.exp(-dt * 14.0)
        white = rng.uniform(-1.0, 1.0)
        lp = lp * 0.78 + white * 0.22
        hiss = lp * 0.18 * math.exp(-dt * 6.0)
        left[i] += boom + clang * 0.9 + hiss * 1.05
        right[i] += boom + clang * 1.1 + hiss * 0.95


def add_chime(left: list[float], right: list[float], start_t: float) -> None:
    n = len(left)
    two_pi = 2.0 * math.pi
    for t0, freq, dur in ((start_t, 880.0, 0.22), (start_t + 0.09, 1318.51, 0.30)):
        s_i = max(0, int(t0 * SAMPLE_RATE))
        e_i = min(n, int((t0 + dur) * SAMPLE_RATE))
        for i in range(s_i, e_i):
            dt = (i / SAMPLE_RATE) - t0
            attack = min(1.0, dt / 0.006)
            sig = 0.16 * attack * math.exp(-dt * 14.0) * (
                0.85 * math.sin(two_pi * freq * dt) + 0.15 * math.sin(two_pi * freq * 2.0 * dt)
            )
            left[i] += sig * 0.95
            right[i] += sig * 1.05


def generate_sfx(duration: float, scenes: list[dict], mode: str, out_path: str) -> None:
    n_samples = int(math.ceil(duration * SAMPLE_RATE))
    left = [0.0] * n_samples
    right = [0.0] * n_samples
    rng = random.Random(108)

    if mode == "anime-fight":
        clash_idx = len(scenes) - 1
        titan_idx = len(scenes) - 2 if len(scenes) >= 5 else -1
        for idx, sc in enumerate(scenes[1:], start=1):
            if idx == clash_idx:
                add_anime_clash(left, right, sc["start"], rng)
            elif idx == titan_idx:
                add_anime_clash(left, right, sc["start"], rng)
            else:
                add_whoosh_pop(left, right, sc["start"], rng, heavy=True)
    else:
        for sc in scenes[1:]:
            add_whoosh_pop(left, right, sc["start"], rng, heavy=False)
        add_chime(left, right, min(duration - 0.4, scenes[-1]["start"] + 1.4))

    write_stereo_wav(out_path, left, right)


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-dir", required=True)
    args = parser.parse_args()

    run_dir = os.path.abspath(args.run_dir)
    brief_path = os.path.join(run_dir, "brief.json")
    with open(brief_path, "r", encoding="utf-8") as f:
        brief = json.load(f)

    mode = brief.get("mode", "ai-tools")
    voice = brief.get("voice", "en-US-AndrewMultilingualNeural")
    rate = brief.get("rate", "+8%")
    script = brief["script"]

    print(f"[agent-2:voice] Synthesizing {mode} voiceover ({voice}, rate={rate})...")
    words, total_duration = await generate_voiceover(run_dir, script, voice, rate)
    scenes = build_scenes(words, brief["scenes"], total_duration)

    timings = {
        "duration": total_duration,
        "fps": 30,
        "width": 1080,
        "height": 1920,
        "mode": mode,
        "scenes": scenes,
        "words": words,
    }
    timings_path = os.path.join(run_dir, "timings.json")
    with open(timings_path, "w", encoding="utf-8") as f:
        json.dump(timings, f, indent=2)

    music_path = os.path.join(run_dir, "music.wav")
    sfx_path = os.path.join(run_dir, "sfx.wav")
    print(f"[agent-2:voice] Synthesizing {mode} music.wav and sfx.wav ({total_duration:.2f}s)...")
    if mode == "anime-fight":
        generate_anime_music(total_duration, music_path)
    else:
        generate_tools_music(total_duration, music_path)
    generate_sfx(total_duration, scenes, mode, sfx_path)

    print(f"[agent-2:voice] Done. Words={len(words)} | Duration={total_duration:.2f}s")
    for sc in scenes:
        print(f"  {sc['id']:12s}: {sc['start']:.3f}s -> {sc['end']:.3f}s")


if __name__ == "__main__":
    asyncio.run(main())
