import { create } from "zustand";

interface FpsState {
  fps: number;
  /** Average over the full window (null until the first 10 s have elapsed). */
  avg10s: number | null;
  set: (fps: number, avg10s: number | null) => void;
}

export const useFpsStore = create<FpsState>()((set) => ({
  fps: 0,
  avg10s: null,
  set: (fps, avg10s) => set({ fps, avg10s }),
}));
