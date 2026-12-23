import {
  Bloom,
  BrightnessContrast,
  EffectComposer,
  HueSaturation,
  N8AO,
  SMAA,
  ToneMapping,
  Vignette,
} from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useEffect } from "react";
import { useViewerStore } from "@/store/viewerStore";
import { QUALITY_PROFILES, walkingProfile } from "./quality/qualityProfiles";

/**
 * Post-process chain in the order of doc §8.3: N8AO → Bloom → (AgX tone mapping) → SMAA → Vignette.
 * A light grade after AgX, which on its own leaves white rooms grey and flat.
 */
export default function Effects() {
  const quality = useViewerStore((s) => s.quality);
  const walking = useViewerStore(
    (s) => s.mode === "walk" && !s.qa && !s.photo && !s.exporting && s.videoDpr === null,
  );
  const profile = walking ? walkingProfile(QUALITY_PROFILES[quality]) : QUALITY_PROFILES[quality];
  // Screenshots read the canvas after the composer has drawn it (see CaptureHook).
  useEffect(() => {
    useViewerStore.getState().setEffects(true);
    return () => useViewerStore.getState().setEffects(false);
  }, []);
  return (
    <EffectComposer multisampling={profile.msaa}>
      <N8AO
        aoRadius={0.35}
        distanceFalloff={1}
        intensity={3}
        quality={profile.ao.quality}
        halfRes={profile.ao.halfRes}
      />
      {/* Linear HDR input: only lamps and sunlit glare exceed the threshold. Off on low. */}
      {profile.bloom ? (
        // Six blur levels: the two smallest of the default eight are a few pixels, two passes each.
        <Bloom
          luminanceThreshold={1.4}
          luminanceSmoothing={0.2}
          intensity={0.6}
          mipmapBlur
          levels={6}
        />
      ) : (
        <></>
      )}
      <ToneMapping mode={ToneMappingMode.AGX} />
      <HueSaturation saturation={0.12} />
      <BrightnessContrast brightness={0.03} contrast={0.14} />
      <SMAA />
      <Vignette offset={0.3} darkness={0.35} />
    </EffectComposer>
  );
}
