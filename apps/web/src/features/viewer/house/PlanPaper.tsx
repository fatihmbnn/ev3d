import type { PlanSource } from "@ev3d/plan-core";
import { useThree } from "@react-three/fiber";
import { useEffect, useState } from "react";
import { SRGBColorSpace, TextureLoader, type Texture } from "three";
import { useViewerStore } from "@/store/viewerStore";

/** Just below the floors (y = 0) and above the ground. */
const PAPER_Y = -0.02;

/** The imported drawing as a sheet of paper under the model, at the plan's own scale. */
export function PlanPaper({ source }: { source: PlanSource }) {
  const show = useViewerStore((s) => s.paper || s.show === "buildup");
  const invalidate = useThree((s) => s.invalidate);
  const [texture, setTexture] = useState<Texture | null>(null);
  const url = source.backgroundImage;
  useEffect(() => {
    if (!url) return;
    let alive = true;
    let loaded: Texture | null = null;
    new TextureLoader()
      .loadAsync(url)
      .then((t) => {
        loaded = t;
        if (!alive) return t.dispose();
        t.colorSpace = SRGBColorSpace;
        t.anisotropy = 8;
        setTexture(t);
        invalidate();
      })
      .catch((err: unknown) => console.warn("Plan görseli açılamadı:", err));
    return () => {
      alive = false;
      setTexture(null);
      loaded?.dispose();
    };
  }, [url, invalidate]);
  useEffect(() => invalidate(), [show, invalidate]);

  const ppm = source.pixelsPerMeter;
  if (!show || !url || !texture || !ppm) return null;
  const image = texture.image as { width: number; height: number };
  const w = image.width / ppm;
  const h = image.height / ppm;
  const { x = 0, y = 0, rotation = 0 } = source.imageTransform ?? {};
  return (
    // The editor turns the image clockwise on screen about its top left corner (y down): the same
    // turn about +Y is negative.
    <group position={[x, PAPER_Y, y]} rotation-y={(-rotation * Math.PI) / 180} name="plan-kagidi">
      <mesh rotation-x={-Math.PI / 2} position={[w / 2, 0, h / 2]} receiveShadow>
        <planeGeometry args={[w, h]} />
        {/* Paper is not pure white: in full sun the drawing would wash out. */}
        <meshStandardMaterial map={texture} color="#a9a7a2" roughness={0.95} />
      </mesh>
    </group>
  );
}
