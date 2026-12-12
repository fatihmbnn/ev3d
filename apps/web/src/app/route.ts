/** Screens of the app, read from the query string so every screen survives a reload. */
export type Route =
  | { screen: "home" }
  | { screen: "viewer"; source: "sample"; sample: string }
  | { screen: "viewer"; source: "draft" }
  | { screen: "editor"; source: "draft" | "new" | "sample" };

/**
 * `?sample=2+1` → 3D viewer of a sample (QA and tests use this), `?view=draft` → 3D of the
 * editor's draft, `?edit` / `?edit=new` / `?edit=sample` → 2D editor, nothing → home.
 */
export function parseRoute(search: string): Route {
  const q = new URLSearchParams(search);
  if (q.has("edit")) {
    const v = q.get("edit");
    return { screen: "editor", source: v === "new" ? "new" : v === "sample" ? "sample" : "draft" };
  }
  if (q.get("view") === "draft") return { screen: "viewer", source: "draft" };
  if (q.has("sample")) return { screen: "viewer", source: "sample", sample: q.get("sample")! };
  return { screen: "home" };
}

/**
 * Query string for a route, keeping viewer parameters (time, quality, stats). `qa` and `cam`
 * belong to the page opened for a screenshot: moving to another screen drops them, otherwise QA
 * mode (no catalog, no furniture editing) would follow the user around the app.
 */
export function routeSearch(route: Route, current = ""): string {
  const q = new URLSearchParams(current);
  for (const k of ["edit", "view", "sample", "cam", "qa"]) q.delete(k);
  if (route.screen === "editor") q.set("edit", route.source === "draft" ? "" : route.source);
  if (route.screen === "viewer" && route.source === "draft") q.set("view", "draft");
  if (route.screen === "viewer" && route.source === "sample") q.set("sample", route.sample);
  const s = q
    .toString()
    .replace(/=(&|$)/g, "$1")
    .replace(/%2B/g, "+");
  return s ? `?${s}` : "";
}
