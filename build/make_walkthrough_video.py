"""Encode the recorded take into the walkthrough video, with a subtitle track.

The take is a real screen recording: frames arrive only when the page changes,
each stamped with the millisecond it was painted. This resamples that timeline
to a fixed frame rate, draws each frame into a card with a caption band, and
writes the matching WebVTT so the same words are available as subtitles.

    node build/capture_walkthrough.mjs https://medgraph-analytics-v2.vercel.app
    python build/make_walkthrough_video.py
"""
from __future__ import annotations

import json
import textwrap
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg

HERE = Path(__file__).resolve().parent
FRAMES = HERE / "walkthrough" / "frames"
OUT = HERE.parent / "public" / "walkthrough.mp4"
VTT = HERE.parent / "public" / "walkthrough.vtt"
FONTS = HERE.parent.parent / "github-profile" / "tools" / "fonts"

FPS = 25
W, H = 1600, 904   # divisible by 8, so the encoder never rescales
SHOT_W, SHOT_H = 1280, 720
SHOT_X, SHOT_Y = (W - SHOT_W) // 2, 66
BAND_Y = SHOT_Y + SHOT_H + 14          # top of the caption band
OPEN_HOLD = 2.8
END_HOLD = 3.0
FADE = 0.4

PAPER = (242, 245, 247)
SURFACE = (255, 255, 255)
INK = (16, 33, 43)
MUTED = (68, 85, 94)
FAINT = (94, 111, 121)
RULE = (210, 221, 227)
PRIMARY = (11, 85, 99)


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    path = FONTS / name
    if path.exists():
        return ImageFont.truetype(str(path), size)
    for fallback in ("segoeui.ttf", "arial.ttf"):
        p = Path("C:/Windows/Fonts") / fallback
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()


F_NAME = font("InstrumentSans-Bold.ttf", 23)
F_SMALL = font("InstrumentSans-Regular.ttf", 19)
F_TITLE = font("InstrumentSans-Bold.ttf", 27)
F_CAPTION = font("InstrumentSans-Regular.ttf", 22)
F_BIG = font("InstrumentSans-Bold.ttf", 66)
F_SUB = font("InstrumentSans-Regular.ttf", 29)


def cue_at(cues: list[dict], ms: int) -> dict | None:
    for c in cues:
        if c["start"] <= ms < (c["end"] or 10**9):
            return c
    return cues[-1] if cues and ms >= cues[-1]["start"] else None


def card(shot: Image.Image, cue: dict | None, progress: float) -> Image.Image:
    frame = Image.new("RGB", (W, H), PAPER)
    draw = ImageDraw.Draw(frame)

    # A strip along the top: what this is, and how far through.
    draw.rectangle([0, 0, W, 56], fill=SURFACE)
    draw.line([(0, 56), (W, 56)], fill=RULE, width=2)
    draw.rounded_rectangle([SHOT_X, 16, SHOT_X + 24, 40], radius=6, fill=PRIMARY)
    draw.text((SHOT_X + 36, 17), "MedGraph-Analytics", font=F_NAME, fill=INK)
    tail = "a walkthrough"
    draw.text((SHOT_X + SHOT_W - draw.textlength(tail, font=F_SMALL), 21), tail, font=F_SMALL, fill=FAINT)
    draw.rectangle([0, 54, int(W * progress), 56], fill=PRIMARY)

    draw.rectangle([SHOT_X - 1, SHOT_Y - 1, SHOT_X + SHOT_W, SHOT_Y + SHOT_H], outline=RULE, width=2)
    frame.paste(shot, (SHOT_X, SHOT_Y))

    if cue:
        draw.text((SHOT_X, BAND_Y), cue["title"], font=F_TITLE, fill=INK)
        for i, line in enumerate(textwrap.wrap(cue["text"], width=118)[:2]):
            draw.text((SHOT_X, BAND_Y + 38 + i * 27), line, font=F_CAPTION, fill=MUTED)
    return frame


def plain(lines: list[tuple[str, ImageFont.FreeTypeFont, tuple[int, int, int]]]) -> Image.Image:
    frame = Image.new("RGB", (W, H), PAPER)
    draw = ImageDraw.Draw(frame)
    heights = [f.getbbox(t)[3] - f.getbbox(t)[1] for t, f, _ in lines]
    total = sum(heights) + 24 * (len(lines) - 1)
    y = (H - total) // 2
    for (text, f, colour), h in zip(lines, heights):
        draw.text(((W - draw.textlength(text, font=f)) / 2, y), text, font=f, fill=colour)
        y += h + 24
    return frame


def stamp(seconds: float) -> str:
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def write_vtt(cues: list[dict], offset: float, end: float) -> None:
    out = ["WEBVTT", "", "NOTE Written by build/make_walkthrough_video.py from the recorded take.", ""]
    for i, c in enumerate(cues, start=1):
        start = offset + c["start"] / 1000
        stop = offset + (c["end"] or end * 1000) / 1000
        out += [str(i), f"{stamp(start)} --> {stamp(min(stop, end))}",
                f"<b>{c['title']}</b>", c["text"], ""]
    VTT.write_text("\n".join(out), encoding="utf-8")


def main() -> None:
    take = json.loads((FRAMES / "take.json").read_text(encoding="utf-8"))
    frames, cues = take["frames"], take["cues"]
    if not frames:
        raise SystemExit("No frames in the take. Run capture_walkthrough.mjs first.")
    duration = take["duration"] / 1000
    OUT.parent.mkdir(parents=True, exist_ok=True)

    opening = plain([
        ("MedGraph-Analytics", F_BIG, INK),
        ("Finding new uses for known drugs, and keeping the graph current", F_SUB, MUTED),
        ("Recorded in the app. Subtitles describe each step.", F_SMALL, FAINT),
    ])
    closing = plain([
        ("A research tool, not medical advice", F_TITLE, INK),
        ("A score ranks how much a pair resembles known treatments. It is not evidence that a drug works.", F_CAPTION, MUTED),
        ("github.com/soaer01/medgraph-analytics-v2", F_SUB, PRIMARY),
    ])

    writer = imageio_ffmpeg.write_frames(
        str(OUT), (W, H), fps=FPS, quality=None, macro_block_size=8,
        ffmpeg_log_level="error",
        output_params=["-pix_fmt", "yuv420p", "-movflags", "+faststart",
                       "-crf", "28", "-preset", "slow", "-tune", "animation", "-g", "100"],
    )
    writer.send(None)

    def hold(image: Image.Image, seconds: float) -> None:
        arr = np.ascontiguousarray(np.asarray(image))
        for _ in range(int(seconds * FPS)):
            writer.send(arr)

    def crossfade(a: Image.Image, b: Image.Image) -> None:
        first, second = np.asarray(a).astype(np.float32), np.asarray(b).astype(np.float32)
        for f in range(int(FADE * FPS)):
            t = (f + 1) / int(FADE * FPS)
            writer.send(np.ascontiguousarray((first * (1 - t) + second * t).astype(np.uint8)))

    hold(opening, OPEN_HOLD)

    # Resample the recorded timeline: at each tick, the most recent painted frame.
    total_ticks = int(duration * FPS)
    index = 0
    shown: Image.Image | None = None
    cached_path: str | None = None
    cached: Image.Image | None = None
    first_card: Image.Image | None = None
    for tick in range(total_ticks):
        ms = tick * 1000 / FPS
        while index + 1 < len(frames) and frames[index + 1]["t"] <= ms:
            index += 1
        path = frames[index]["file"]
        if path != cached_path:
            cached = Image.open(FRAMES / path).convert("RGB")
            if cached.size != (SHOT_W, SHOT_H):
                cached = cached.resize((SHOT_W, SHOT_H), Image.LANCZOS)
            cached_path = path
        shown = card(cached, cue_at(cues, int(ms)), (tick + 1) / total_ticks)
        if first_card is None:
            first_card = shown
            crossfade(opening, first_card)
        writer.send(np.ascontiguousarray(np.asarray(shown)))

    if shown is not None:
        crossfade(shown, closing)
    hold(closing, END_HOLD)
    writer.close()

    body = OPEN_HOLD + FADE
    write_vtt(cues, body, body + duration)

    size = OUT.stat().st_size / 1_048_576
    length = body + duration + FADE + END_HOLD
    print(f"wrote {OUT}  ({size:.1f} MB, {length:.0f}s, {len(frames)} recorded frames)")
    print(f"wrote {VTT}  ({len(cues)} cues)")


if __name__ == "__main__":
    main()
