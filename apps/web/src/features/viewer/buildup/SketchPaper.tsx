import { buildWallSolids, floorBounds, labelPoint, type Floor } from "@ev3d/plan-core";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, SRGBColorSpace, type MeshStandardMaterial } from "three";
import { buildupNow } from "./buildup";
import { t, useLang, type Lang } from "@/i18n";

const MARGIN = 1.2;
const MAX_PIXELS = 2048;

/** Plans drawn by hand have no image: a sheet with the plan drawn on it stands in for one. */
export function SketchPaper({ floor }: { floor: Floor }) {
  const lang = useLang((s) => s.lang);
  const { texture, x, y, w, h } = useMemo(() => drawPlan(floor, lang), [floor, lang]);
  useEffect(() => () => texture.dispose(), [texture]);
  const material = useRef<MeshStandardMaterial>(null);
  useFrame(() => {
    const b = buildupNow();
    // Fades out at the end: the finished house stands on the ground again.
    if (material.current && b)
      material.current.opacity = Math.min(1, Math.max(0, (b.timeline.total - b.t) / 0.8));
  });
  return (
    <mesh rotation-x={-Math.PI / 2} position={[x + w / 2, -0.02, y + h / 2]} receiveShadow>
      <planeGeometry args={[w, h]} />
      <meshStandardMaterial
        ref={material}
        map={texture}
        color="#b9b7b1"
        roughness={0.95}
        transparent
      />
    </mesh>
  );
}

function drawPlan(floor: Floor, lang: Lang) {
  const { min, max } = floorBounds(floor);
  const x = min.x - MARGIN;
  const y = min.y - MARGIN;
  const w = max.x - min.x + 2 * MARGIN;
  const h = max.y - min.y + 2 * MARGIN;
  const k = Math.min(140, MAX_PIXELS / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.lang = lang;
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fbfaf6";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(k, k);
  c.translate(-x, -y);
  c.strokeStyle = "#dfe4ea";
  c.lineWidth = 0.008;
  c.beginPath();
  for (let g = Math.ceil(x); g < x + w; g++) c.rect(g, y, 0, h);
  for (let g = Math.ceil(y); g < y + h; g++) c.rect(x, g, w, 0);
  c.stroke();
  c.fillStyle = "#2f3134";
  for (const s of buildWallSolids(floor.walls, floor.openings)) {
    // Lintels are above the cut of a floor plan.
    if (s.y0 > 1) continue;
    c.globalAlpha = s.y1 < 1.2 ? 0.35 : 1;
    c.beginPath();
    s.polygon.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.closePath();
    c.fill();
  }
  c.globalAlpha = 1;
  c.fillStyle = "#374151";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "600 0.34px system-ui, sans-serif";
  for (const r of floor.rooms) {
    const p = labelPoint(r.polygon);
    c.fillText(t(r.name), p.x, p.y);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, x, y, w, h };
}
