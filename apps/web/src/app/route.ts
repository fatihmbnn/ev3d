/** Screens of the app, read from the query string so every screen survives a reload. */
export type Route =
  | { screen: "home" }
  | { screen: "projects" }
  | { screen: "viewer"; source: "sample"; sample: string }
  | { screen: "viewer"; source: "draft"; project?: string }
  | { screen: "editor"; source: "draft" | "new" | "sample"; project?: string };

/**
 * `?sample=2+1` → 3D viewer of a sample (QA and tests use this), `?view=draft` → 3D of the
 * current project, `?edit` / `?edit=new` / `?edit=sample` → 2D editor, `?projects` →
 * "Projelerim", nothing → home. `p=<id>` picks a project for `view` and `edit`.
 */
export function parseRoute(search: string): Route {
  const q = new URLSearchParams(search);
  const project = q.get("p") || undefined;
  const withProject = <T extends object>(r: T) => (project ? { ...r, project } : r);
  if (q.has("edit")) {
    const v = q.get("edit");
    if (v === "new" || v === "sample") return { screen: "editor", source: v };
    return withProject({ screen: "editor", source: "draft" as const });
  }
  if (q.get("view") === "draft") return withProject({ screen: "viewer", source: "draft" as const });
  if (q.has("sample")) return { screen: "viewer", source: "sample", sample: q.get("sample")! };
  if (q.has("projects")) return { screen: "projects" };
  return { screen: "home" };
}

/**
 * Query string for a route, keeping viewer parameters (time, quality, stats). `qa` and `cam`
 * belong to the page opened for a screenshot: moving to another screen drops them, otherwise QA
 * mode (no catalog, no furniture editing) would follow the user around the app.
 */
export function routeSearch(route: Route, current = ""): string {
  const q = new URLSearchParams(current);
  for (const k of ["edit", "view", "sample", "cam", "qa", "p", "projects"]) q.delete(k);
  if (route.screen === "projects") q.set("projects", "");
  if (route.screen === "editor") q.set("edit", route.source === "draft" ? "" : route.source);
  if (route.screen === "viewer" && route.source === "draft") q.set("view", "draft");
  if (route.screen === "viewer" && route.source === "sample") q.set("sample", route.sample);
  if (
    (route.screen === "editor" || route.screen === "viewer") &&
    "project" in route &&
    route.project
  ) {
    q.set("p", route.project);
  }
  const s = q
    .toString()
    .replace(/=(&|$)/g, "$1")
    .replace(/%2B/g, "+");
  return s ? `?${s}` : "";
}
