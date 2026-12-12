import { useThree } from "@react-three/fiber";
import { useEffect, useState } from "react";
import type { Object3D } from "three";
import { loadPlanModel, type ModelInfo } from "./sceneModel";

/** A plan's own 3D model (GLB / IFC geometry) in place of the generated house. */
export function ModelHouse({ info, onError }: { info: ModelInfo; onError?: (m: string) => void }) {
  const [object, setObject] = useState<Object3D | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let live = true;
    loadPlanModel(info)
      .then((m) => {
        if (!live) return;
        setObject(m.object);
        invalidate();
      })
      .catch((e: unknown) => onError?.(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [info, invalidate, onError]);
  return object ? <primitive object={object} /> : null;
}
