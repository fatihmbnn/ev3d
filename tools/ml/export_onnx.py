"""Exports the wall segmentation model to an int8 ONNX file for onnxruntime-web.

Model: phungpx/RMBG-1.4-wall-segmentation-cubicassa (RMBG-1.4 / IS-Net fine-tuned on CubiCasa5K,
binary wall mask). Licence: BRIA RMBG-1.4 (non-commercial) + CubiCasa5K (CC BY-NC 4.0).

Usage (from the repo root, with the venv from tools/ml/README.md):
    tools/ml/.venv/Scripts/python.exe tools/ml/export_onnx.py [--fixtures tests/fixtures/plans]

Inputs:  tools/ml/.cache/rmbg-wall/{briarmbg.py, MyConfig.py, model.safetensors}
Outputs: apps/web/public/models/wall-seg-int8.onnx (+ wall-seg.json with I/O metadata)
         tools/ml/.cache/rmbg-wall/wall-seg-fp32.onnx

The model's own code imports transformers only for its base classes; a small stub module stands
in for it, so transformers is not needed. Input: 1×3×1024×1024 float, RGB / 255 − 0.5.
Output "mask": 1×1×1024×1024 wall probability (sigmoid).
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
import types
from pathlib import Path

import numpy as np
import torch
from safetensors.torch import load_file

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "tools" / "ml" / ".cache" / "rmbg-wall"
OUT_DIR = ROOT / "apps" / "web" / "public" / "models"
SIZE = 1024


def stub_transformers() -> None:
    """Minimal stand-ins for the two transformers base classes the model code uses."""
    mod = types.ModuleType("transformers")

    class PretrainedConfig:  # noqa: D401 - plain attribute bag
        def __init__(self, **kwargs):
            for k, v in kwargs.items():
                setattr(self, k, v)

    class PreTrainedModel(torch.nn.Module):
        def __init__(self, config):
            super().__init__()
            self.config = config

    mod.PretrainedConfig = PretrainedConfig
    mod.PreTrainedModel = PreTrainedModel
    sys.modules["transformers"] = mod


def load_model() -> torch.nn.Module:
    stub_transformers()
    pkg = types.ModuleType("rmbg_wall")
    pkg.__path__ = [str(CACHE)]
    sys.modules["rmbg_wall"] = pkg
    for name in ("MyConfig", "briarmbg"):
        spec = importlib.util.spec_from_file_location(f"rmbg_wall.{name}", CACHE / f"{name}.py")
        module = importlib.util.module_from_spec(spec)
        sys.modules[f"rmbg_wall.{name}"] = module
        spec.loader.exec_module(module)
    briarmbg = sys.modules["rmbg_wall.briarmbg"]
    config = sys.modules["rmbg_wall.MyConfig"].RMBGConfig(in_ch=3, out_ch=1)
    net = briarmbg.BriaRMBG(config)
    state = load_file(str(CACHE / "model.safetensors"))
    missing, unexpected = net.load_state_dict(state, strict=False)
    if missing or unexpected:
        raise SystemExit(f"weights do not match: missing={missing[:5]} unexpected={unexpected[:5]}")
    net.eval()
    return net


class MaskOnly(torch.nn.Module):
    """Returns only the finest side output (d1) as "mask"."""

    def __init__(self, net: torch.nn.Module):
        super().__init__()
        self.net = net

    def forward(self, x):
        return self.net(x)[0][0]


def quantize_weights_only(src: Path, dst: Path) -> None:
    """Conv weights stored as int8 (symmetric, per output channel) + DequantizeLinear.

    Activations stay float: ONNX Runtime folds the DequantizeLinear nodes into float weights when
    the session is created, so accuracy matches fp32 while the download is ~4× smaller. (Dynamic
    activation quantization was tried first and broke the masks on several fixtures.)
    """
    import onnx
    from onnx import helper, numpy_helper

    m = onnx.load(str(src))
    g = m.graph
    inits = {i.name: i for i in g.initializer}
    new_nodes = []
    for node in g.node:
        if node.op_type == "Conv" and node.input[1] in inits:
            w = numpy_helper.to_array(inits[node.input[1]]).astype(np.float32)
            scale = np.abs(w).reshape(w.shape[0], -1).max(axis=1) / 127.0
            scale[scale == 0] = 1e-8
            q = np.clip(np.round(w / scale.reshape(-1, 1, 1, 1)), -127, 127).astype(np.int8)
            base = node.input[1]
            g.initializer.remove(inits[base])
            g.initializer.extend(
                [
                    numpy_helper.from_array(q, base + "_q"),
                    numpy_helper.from_array(scale.astype(np.float32), base + "_s"),
                    numpy_helper.from_array(np.zeros(w.shape[0], np.int8), base + "_z"),
                ]
            )
            new_nodes.append(
                helper.make_node(
                    "DequantizeLinear", [base + "_q", base + "_s", base + "_z"], [base], axis=0, name=base + "_dq"
                )
            )
        new_nodes.append(node)
    del g.node[:]
    g.node.extend(new_nodes)
    onnx.checker.check_model(m)
    onnx.save(m, str(dst))


def preprocess(path: Path) -> np.ndarray:
    from PIL import Image

    # Plain resize to the square input (what the model was trained with).
    img = Image.open(path).convert("RGB").resize((SIZE, SIZE), Image.BILINEAR)
    a = np.asarray(img, dtype=np.float32) / 255.0 - 0.5
    return a.transpose(2, 0, 1)[None]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fixtures", default=str(ROOT / "tests" / "fixtures" / "plans"))
    args = ap.parse_args()

    net = MaskOnly(load_model())
    fp32 = CACHE / "wall-seg-fp32.onnx"
    dummy = torch.zeros(1, 3, SIZE, SIZE)
    torch.onnx.export(
        net,
        (dummy,),
        str(fp32),
        input_names=["image"],
        output_names=["mask"],
        opset_version=17,
        dynamo=False,
    )
    print(f"fp32: {fp32.stat().st_size / 1e6:.1f} MB")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    int8 = OUT_DIR / "wall-seg-int8.onnx"
    quantize_weights_only(fp32, int8)
    print(f"int8: {int8.stat().st_size / 1e6:.1f} MB")

    # Sanity check: int8 vs fp32 masks on the fixture images (IoU at 0.4).
    import onnxruntime as ort

    s32 = ort.InferenceSession(str(fp32), providers=["CPUExecutionProvider"])
    s8 = ort.InferenceSession(str(int8), providers=["CPUExecutionProvider"])
    ious = []
    for img in sorted(Path(args.fixtures).glob("*.*")):
        if img.suffix.lower() not in (".png", ".jpg", ".jpeg"):
            continue
        x = preprocess(img)
        m32 = s32.run(None, {"image": x})[0] >= 0.4
        m8 = s8.run(None, {"image": x})[0] >= 0.4
        inter = np.logical_and(m32, m8).sum()
        union = np.logical_or(m32, m8).sum() or 1
        ious.append(inter / union)
        print(f"  {img.name}: wall share {m32.mean() * 100:.1f}%  int8/fp32 IoU {inter / union:.3f}")
    meta = {
        "model": "phungpx/RMBG-1.4-wall-segmentation-cubicassa",
        "license": "BRIA RMBG-1.4 (non-commercial) + CubiCasa5K (CC BY-NC 4.0)",
        "input": {"name": "image", "shape": [1, 3, SIZE, SIZE], "normalize": "rgb / 255 - 0.5"},
        "output": {"name": "mask", "threshold": 0.4},
        "file": int8.name,
        "bytes": int8.stat().st_size,
        "int8VsFp32IoU": round(float(np.mean(ious)), 4) if ious else None,
    }
    (OUT_DIR / "wall-seg.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
