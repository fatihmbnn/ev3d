"""Wall-mask IoU of the ONNX model(s) against fixture ground truth (expected.json walls).

Usage: tools/ml/.venv/Scripts/python.exe -I tools/ml/eval_fixtures.py model.onnx [model2.onnx ...]
Photo fixtures (perspective warp) are skipped: their ground truth is not axis-aligned.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
FIX = ROOT / "tests" / "fixtures" / "plans"
S = 1024


def gt_mask(exp: dict, size: tuple[int, int]) -> np.ndarray:
    img = Image.new("L", size, 0)
    d = ImageDraw.Draw(img)
    ppm, o = exp["pixelsPerMeter"], exp["origin"]
    for w in exp["plan"]["walls"]:
        a = (o["x"] + w["a"]["x"] * ppm, o["y"] + w["a"]["y"] * ppm)
        b = (o["x"] + w["b"]["x"] * ppm, o["y"] + w["b"]["y"] * ppm)
        d.line([a, b], fill=255, width=max(1, round(w["thickness"] * ppm)))
    return np.asarray(img) > 0


def run(sess, gray: Image.Image, mode: str) -> np.ndarray:
    W, H = gray.size
    if mode == "stretch":
        x = np.asarray(gray.resize((S, S), Image.BILINEAR), dtype=np.float32) / 255 - 0.5
        p = sess.run(None, {"image": np.repeat(x[None, None], 3, 1)})[0][0, 0]
        return np.asarray(Image.fromarray(p).resize((W, H), Image.BILINEAR)) >= 0.4
    k = min(S / W, S / H)
    w, h = round(W * k), round(H * k)
    canvas = Image.new("L", (S, S), 255)
    ox, oy = (S - w) // 2, (S - h) // 2
    canvas.paste(gray.resize((w, h), Image.BILINEAR), (ox, oy))
    x = np.asarray(canvas, dtype=np.float32) / 255 - 0.5
    p = sess.run(None, {"image": np.repeat(x[None, None], 3, 1)})[0][0, 0][oy : oy + h, ox : ox + w]
    return np.asarray(Image.fromarray(p).resize((W, H), Image.BILINEAR)) >= 0.4


def main() -> None:
    for model in sys.argv[1:]:
        sess = ort.InferenceSession(model, providers=["CPUExecutionProvider"])
        print(Path(model).name)
        for mode in ("stretch", "letterbox"):
            ious = []
            for e in sorted(FIX.glob("*.expected.json")):
                exp = json.loads(e.read_text(encoding="utf8"))
                if exp["variant"] == "photo":
                    continue
                img = next(p for p in FIX.glob(e.name.replace(".expected.json", ".*")) if p.suffix != ".json")
                gray = Image.open(img).convert("L")
                gt = gt_mask(exp, gray.size)
                pr = run(sess, gray, mode)
                iou = (gt & pr).sum() / max(1, (gt | pr).sum())
                ious.append(iou)
                print(f"  {mode:9} {img.name:24} IoU {iou:.3f}")
            print(f"  {mode:9} mean IoU {np.mean(ious):.3f}")


if __name__ == "__main__":
    main()
