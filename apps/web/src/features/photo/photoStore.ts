import { create } from "zustand";

export type PhotoStatus = "preparing" | "compiling" | "rendering" | "done" | "error";

/** Samples per pixel of a finished photo (doc §8.6). */
export const PHOTO_SAMPLES = 500;

interface PhotoState {
  status: PhotoStatus;
  samples: number;
  target: number;
  message: string | null;
  /** Milliseconds since sampling started. */
  elapsed: number;
  /** Image of the finished photo, set when the target is reached. */
  result: Blob | null;
  /** Images of named sample counts (E2E noise check), only when requested. */
  snapshots: Record<number, Blob>;
  snapshotAt: number[];
  set: (s: Partial<Omit<PhotoState, "set" | "reset">>) => void;
  reset: () => void;
}

const initial = {
  status: "preparing" as PhotoStatus,
  samples: 0,
  target: PHOTO_SAMPLES,
  message: null,
  elapsed: 0,
  result: null,
  snapshots: {},
  snapshotAt: [] as number[],
};

export const usePhotoStore = create<PhotoState>()((set) => ({
  ...initial,
  set: (s) => set(s),
  reset: () => set((s) => ({ ...initial, target: s.target, snapshotAt: s.snapshotAt })),
}));

if (import.meta.env.DEV) {
  // E2E: ask for intermediate images (noise check) and read the progress.
  (window as unknown as Record<string, unknown>).__ev3dPhoto = usePhotoStore;
}
