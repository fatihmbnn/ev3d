"""Joins the four renders of each frame into one image with alpha, cropped alike.

Usage: python tools/home/compose-frames.py <rawDir> <outDir> [width]
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

raw, out = Path(sys.argv[1]), Path(sys.argv[2])
width = int(sys.argv[3]) if len(sys.argv) > 3 else 1200
out.mkdir(parents=True, exist_ok=True)
count = len(list(raw.glob("*-full.png")))


def load(i, name):
    return np.asarray(Image.open(raw / f"{i}-{name}.png").convert("RGB")).astype(np.float32) / 255


# The two backgrounds as they come out after tone mapping and vignette.
hi, lo = load("bg", "empty-white"), load("bg", "empty-black")


def join(i):
    full, empty, white, black = (load(f"{i:02d}", n) for n in ("full", "empty", "white", "black"))
    alpha = np.clip(1 - (white - black).mean(axis=2) / (hi - lo).mean(axis=2), 0, 1)
    # Bloom leaves a faint haze around bright walls: only solid parts count.
    alpha = np.clip((alpha - 0.1) / 0.87, 0, 1)
    colour = black - lo * (1 - alpha[..., None])
    # What the house darkens on the ground becomes a soft shadow.
    shade = 1 - np.clip(full.mean(axis=2) / np.maximum(empty.mean(axis=2), 1e-3), 0, 1)
    shade = np.clip((shade - 0.05) / 0.95, 0, 1)
    under = shade * 0.9 * (1 - alpha)
    total = alpha + under
    rgb = np.where(total[..., None] > 0, colour / np.maximum(total, 1e-3)[..., None], 0)
    return np.dstack([np.clip(rgb, 0, 1), total])


frames = [join(i) for i in range(count)]
seen = np.max([f[..., 3] for f in frames], axis=0) > 0.04
ys, xs = np.where(seen.any(axis=1))[0], np.where(seen.any(axis=0))[0]
box = (xs[0], ys[0], xs[-1] + 1, ys[-1] + 1)
size = (width, round(width * (box[3] - box[1]) / (box[2] - box[0])))
bytes_ = 0
for i, f in enumerate(frames):
    img = Image.fromarray((f * 255).round().astype(np.uint8), "RGBA").crop(box).resize(size, Image.LANCZOS)
    path = out / f"{i:02d}.webp"
    img.save(path, quality=74, alpha_quality=80, method=6)
    bytes_ += path.stat().st_size
print(f"{count} frames, {size[0]}x{size[1]}, {bytes_ / 1e6:.2f} MB")
