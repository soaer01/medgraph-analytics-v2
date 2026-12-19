"""Compose the captured frames into a narrated-by-caption walkthrough video.

Each step is held long enough to read, with a short crossfade between them, so
the result can be watched without pausing. Run after capture_walkthrough.mjs.

    node build/capture_walkthrough.mjs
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
OUT = HERE.parent / "public" / "walkthrough.mp4"   # served by the app and linked from the README
FONTS = HERE.parent.parent / "github-profile" / "tools" / "fonts"

W, H = 1920, 1080
FPS = 30
HOLD = 4.6          # seconds a step stays on screen
FADE = 0.45         # crossfade between steps
TITLE_HOLD = 3.6
END_HOLD = 3.4

PAPER = (242, 245, 247)
SURFACE = (255, 255, 255)
INK = (16, 33, 43)
MUTED = (83, 102, 111)
FAINT = (126, 142, 151)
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


F_TITLE = font("InstrumentSans-Bold.ttf", 38)
F_CAPTION = font("InstrumentSans-Regular.ttf", 26)
F_SMALL = font("InstrumentSans-Regular.ttf", 20)
F_WORD = font("InstrumentSans-Bold.ttf", 24)
F_BIG = font("InstrumentSans-Bold.ttf", 74)
F_SUB = font("InstrumentSans-Regular.ttf", 32)


def chrome(draw: ImageDraw.ImageDraw, step: int, total: int) -> None:
    """The strip along the top: what this is, and how far through."""
    draw.rectangle([0, 0, W, 70], fill=SURFACE)
    draw.line([(0, 70), (W, 70)], fill=RULE, width=2)
    draw.rounded_rectangle([44, 22, 72, 50], radius=7, fill=PRIMARY)
    draw.text((86, 24), "MedGraph-Analytics", font=F_WORD, fill=INK)
    label = f"{step} of {total}"
    draw.text((W - 44 - draw.textlength(label, font=F_SMALL), 28), label, font=F_SMALL, fill=FAINT)
    # A thin progress rule, so the length of the tour is obvious.
    draw.rectangle([0, 68, int(W * step / total), 70], fill=PRIMARY)


def compose(shot: Path, title: str, caption: str, step: int, total: int) -> Image.Image:
    card = Image.new("RGB", (W, H), PAPER)
    draw = ImageDraw.Draw(card)
    chrome(draw, step, total)

    # Sized so three wrapped caption lines still clear the bottom of the frame.
    inner_w, inner_h = 1440, 810
    img = Image.open(shot).convert("RGB").resize((inner_w, inner_h), Image.LANCZOS)
    x, y = (W - inner_w) // 2, 92
    draw.rectangle([x - 1, y - 1, x + inner_w, y + inner_h], outline=RULE, width=2)
    card.paste(img, (x, y))

    draw.text((x, y + inner_h + 24), title, font=F_TITLE, fill=INK)
    for i, line in enumerate(textwrap.wrap(caption, width=112)[:3]):
        draw.text((x, y + inner_h + 74 + i * 32), line, font=F_CAPTION, fill=MUTED)
    return card


def plain(lines: list[tuple[str, ImageFont.FreeTypeFont, tuple[int, int, int]]]) -> Image.Image:
    """A centred card, for the opening and closing frames."""
    card = Image.new("RGB", (W, H), PAPER)
    draw = ImageDraw.Draw(card)
    heights = [f.getbbox(t)[3] - f.getbbox(t)[1] for t, f, _ in lines]
    total = sum(heights) + 26 * (len(lines) - 1)
    y = (H - total) // 2
    for (text, f, colour), h in zip(lines, heights):
        draw.text(((W - draw.textlength(text, font=f)) / 2, y), text, font=f, fill=colour)
        y += h + 26
    return card


def main() -> None:
    manifest = json.loads((FRAMES / "manifest.json").read_text(encoding="utf-8"))
    total = len(manifest)
    OUT.parent.mkdir(parents=True, exist_ok=True)

    cards: list[tuple[Image.Image, float]] = [(
        plain([
            ("MedGraph-Analytics", F_BIG, INK),
            ("Finding new uses for known drugs, and keeping the graph current", F_SUB, MUTED),
        ]), TITLE_HOLD)]

    for i, step in enumerate(manifest, start=1):
        cards.append((compose(FRAMES / step["file"], step["title"], step["caption"], i, total), HOLD))

    cards.append((
        plain([
            ("A research tool, not medical advice", F_TITLE, INK),
            ("A score ranks how much a pair resembles known treatments. It is not evidence a drug works.", F_CAPTION, MUTED),
            ("github.com/soaer01", F_SUB, PRIMARY),
        ]), END_HOLD))

    writer = imageio_ffmpeg.write_frames(
        str(OUT), (W, H), fps=FPS, quality=8,
        macro_block_size=8, ffmpeg_log_level="error",
        output_params=["-pix_fmt", "yuv420p", "-movflags", "+faststart"],
    )
    writer.send(None)

    fade_frames = int(FADE * FPS)
    for index, (card, hold) in enumerate(cards):
        arr = np.asarray(card)
        if index > 0:
            previous = np.asarray(cards[index - 1][0]).astype(np.float32)
            current = arr.astype(np.float32)
            for f in range(fade_frames):
                t = (f + 1) / fade_frames
                writer.send(np.ascontiguousarray(
                    (previous * (1 - t) + current * t).astype(np.uint8)))
        for _ in range(int(hold * FPS)):
            writer.send(np.ascontiguousarray(arr))
    writer.close()

    size = OUT.stat().st_size / 1_048_576
    seconds = sum(h for _, h in cards) + FADE * (len(cards) - 1)
    print(f"wrote {OUT}  ({size:.1f} MB, about {seconds:.0f}s, {len(cards)} cards)")


if __name__ == "__main__":
    main()
