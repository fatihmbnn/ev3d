import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { WebGLRenderTarget } from "three";
import { useViewerStore } from "@/store/viewerStore";
import { buildupLoading } from "./buildup/buildup";

/**
 * Compiles the materials that have not been in view yet. Without this the picture freezes for a
 * moment while walking, each time a new material comes into sight.
 */
export function Precompile() {
  const three = useThree((s) => s.get);
  const mode = useViewerStore((s) => s.mode);
  const quality = useViewerStore((s) => s.quality);
  useEffect(() => {
    // Programs differ between the screen and a render target; the composer draws into one.
    const target = new WebGLRenderTarget(1, 1);
    const compile = () => {
      if (buildupLoading.models > 0) return;
      clearInterval(timer);
      const { gl, scene, camera } = three();
      const before = gl.getRenderTarget();
      gl.setRenderTarget(target);
      // The programs are created right away and finish in the background.
      void gl.compileAsync(scene, camera).catch(() => undefined);
      gl.setRenderTarget(before);
    };
    const timer = setInterval(compile, 300);
    return () => {
      clearInterval(timer);
      target.dispose();
    };
  }, [three, mode, quality]);
  return null;
}
