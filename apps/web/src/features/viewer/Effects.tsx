import {
  Bloom,
  EffectComposer,
  N8AO,
  SMAA,
  ToneMapping,
  Vignette,
} from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useEffect } from "react";
import { useViewerStore } from "@/store/viewerStore";
import { QUALITY_PROFILES } from "./quality/qualityProfiles";

/** Post-process chain in the order of doc §8.3: N8AO → Bloom → (AgX tone mapping) → SMAA → Vignette. */
export default function Effects() {
  const quality = useViewerStore((s) => s.quality);
  const profile = QUALITY_PROFILES[quality];
  // Screenshots read the canvas after the composer has drawn it (see CaptureHook).
  useEffect(() => {
    useViewerStore.getState().setEffects(true);
    return () => useViewerStore.getState().setEffects(false);
  }, []);
  return (
    // MSAA for thin edges (baseboard tops) on medium/high; SMAA cleans up the rest.
    <EffectComposer multisampling={profile.level === "low" ? 0 : 4}>
      <N8AO
        aoRadius={0.35}
        distanceFalloff={1}
        intensity={3}
        quality={profile.ao.quality}
        halfRes={profile.ao.halfRes}
      />
      {/* Linear HDR input: only lamps and sunlit glare exceed the threshold. Off on low. */}
      {profile.bloom ? (
        <Bloom luminanceThreshold={1.4} luminanceSmoothing={0.2} intensity={0.6} mipmapBlur />
      ) : (
        <></>
      )}
      <ToneMapping mode={ToneMappingMode.AGX} />
      <SMAA />
      <Vignette offset={0.3} darkness={0.35} />
    </EffectComposer>
  );
}
