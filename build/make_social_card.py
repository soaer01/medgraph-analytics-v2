"""Draw the 1200x630 card that link previews show.

Every share of the app — LinkedIn, Slack, a message — asks the page for a
preview image. Without one the card is a blank grey rectangle beside the title,
which reads as a broken link rather than a tool. This draws one in the app's own
language: the hex lattice of the background, the three entity colours, and the
compound-to-disease path the whole product is about.

    python build/make_social_card.py        ->  public/social.png
"""
from pathlib import Path
import math
from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
INK = (16, 33, 43)
RULE = (38, 62, 76)
PAPER = (247, 250, 251)
MUTED = (150, 173, 185)
COMPOUND = (31, 143, 173)
DISEASE = (199, 80, 38)
GENE = (132, 158, 171)

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT.parent / "github-profile" / "tools" / "fonts"


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size)


def hex_lattice(d):
    """The same hexagonal grid the app uses behind its pages."""
    r, step = 26, 26 * 1.5
    for row, y in enumerate(range(-30, H + 60, int(26 * math.sqrt(3) / 2))):
        for x in range(-30, W + 60, int(step * 2)):
            cx = x + (step if row % 2 else 0)
            pts = [(cx + r * math.cos(math.radians(a)), y + r * math.sin(math.radians(a)))
                   for a in range(0, 360, 60)]
            d.polygon(pts, outline=(23, 42, 54))


def node(d, xy, colour, rad=13, ring=4):
    x, y = xy
    d.ellipse([x - rad - ring, y - rad - ring, x + rad + ring, y + rad + ring], fill=INK)
    d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=colour)


def main():
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    hex_lattice(d)

    # The path the product is about: a compound, the genes between, a disease.
    y = 470
    compound, disease = (150, y), (1050, y)
    genes = [(340, y - 62), (520, y + 48), (700, y - 54), (880, y + 40)]
    for a in [compound, *genes]:
        for b in [*genes, disease]:
            if a != b and abs(a[0] - b[0]) < 260:
                d.line([a, b], fill=RULE, width=3)
    # The compound-to-disease link is the one the model proposes, so it is drawn
    # dashed, the same way the app marks a link that is not in the graph.
    x0, x1 = compound[0] + 26, disease[0] - 26
    dash = 17
    while x0 < x1:
        d.line([(x0, y), (min(x0 + dash, x1), y)], fill=(23, 118, 136), width=4)
        x0 += dash * 2
    for g in genes:
        node(d, g, GENE, 9, 3)
    node(d, compound, COMPOUND)
    node(d, disease, DISEASE)

    label = font("InstrumentSans-Regular.ttf", 21)
    d.text((compound[0], y + 44), "Compound", font=label, fill=MUTED, anchor="ma")
    d.text((disease[0], y + 44), "Disease", font=label, fill=MUTED, anchor="ma")

    # Wordmark and the question the tool answers.
    d.text((80, 96), "MedGraph", font=font("InstrumentSans-Bold.ttf", 76), fill=PAPER)
    d.text((80, 182), "Analytics v2", font=font("InstrumentSans-Regular.ttf", 40), fill=(86, 176, 196))
    d.text((80, 268), "Which known drugs might treat something else?",
           font=font("InstrumentSans-Regular.ttf", 31), fill=(197, 215, 223))

    # The three numbers that say what it is made of.
    x = 80
    for value, unit in [("22,634", "entities"), ("562,106", "relationships"), ("212,624", "pairs scored")]:
        d.text((x, 336), value, font=font("InstrumentSans-Bold.ttf", 30), fill=PAPER)
        d.text((x, 374), unit, font=font("InstrumentSans-Regular.ttf", 20), fill=MUTED)
        x += max(d.textlength(value, font=font("InstrumentSans-Bold.ttf", 30)),
                 d.textlength(unit, font=font("InstrumentSans-Regular.ttf", 20))) + 58

    d.line([(0, H - 7), (W, H - 7)], fill=(11, 85, 99), width=14)

    out = ROOT / "public" / "social.png"
    img.save(out, optimize=True)
    print(f"{out}  {W}x{H}  {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
