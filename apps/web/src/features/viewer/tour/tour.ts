import { planTour, tourAt, type Floor, type Tour } from "@ev3d/plan-core";
import { create } from "zustand";
import { loadCatalog } from "@/features/furniture/catalog";
import { occupiedPlaces, walkingObstacles } from "@/features/furniture/obstacles";
import { useViewerStore } from "@/store/viewerStore";
import { doorPoint, listDoors } from "../house/doors";

let planned: Tour | null = null;
/** The tour that is running or about to start. */
export const currentTour = () => planned;

/** Name of the room the tour is in, for the caption. */
export const useTourRoom = create<{ name: string | null }>(() => ({ name: null }));

/** Walks through the furnished rooms by itself. False when there is nowhere to go. */
export async function playTour(floor: Floor): Promise<boolean> {
  const s = useViewerStore.getState();
  if (s.photo || s.show) return false;
  await loadCatalog().catch(() => undefined);
  const glass = listDoors(floor).flatMap((d) =>
    d.fixed ? [[doorPoint(d, d.fixed[0]), doorPoint(d, d.fixed[1])]] : [],
  );
  planned = planTour(floor, {
    solid: [...walkingObstacles(floor).map((o) => o.polygon), ...glass],
    avoid: occupiedPlaces(floor),
  });
  if (!planned) return false;
  const start = tourAt(planned, 0);
  useViewerStore.setState({
    show: "tour",
    mode: "walk",
    walkReady: false,
    spawn: { x: start.x, z: start.y, yaw: start.yaw },
  });
  return true;
}
