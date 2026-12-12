// Dev-only page (/thumbs.html, not part of the build): renders 256×256 WebP thumbnails of
// catalog items with the app's own loader. Driven by tools/assets/thumbs.mjs.
import {
  AgXToneMapping,
  Box3,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { loadCatalog } from "@/features/furniture/catalog";
import { loadModel } from "@/features/furniture/models";
import { initTextureLibrary } from "@/features/viewer/house/textureLibrary";

const SIZE = 256;
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
renderer.setSize(SIZE, SIZE);
renderer.setPixelRatio(2);
renderer.toneMapping = AgXToneMapping;
document.body.appendChild(renderer.domElement);
initTextureLibrary(renderer);

const scene = new Scene();
scene.background = new Color("#f1f1ef");
scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.8;
scene.add(new HemisphereLight("#ffffff", "#d8d4cc", 1.2));
const sun = new DirectionalLight("#ffffff", 2.2);
sun.position.set(3, 6, 4);
scene.add(sun);
const camera = new PerspectiveCamera(30, 1, 0.01, 100);

async function render(id: string): Promise<string> {
  const catalog = await loadCatalog();
  const item = catalog.items.find((i) => i.id === id);
  if (!item) throw new Error(`unknown ${id}`);
  const model = await loadModel(item.model);
  const group = new Group();
  for (const p of model.parts) {
    const m = new Mesh(p.geometry, p.material);
    m.matrixAutoUpdate = false;
    m.matrix.copy(p.matrix);
    group.add(m);
  }
  scene.add(group);
  group.updateMatrixWorld(true);
  const sphere = new Box3().setFromObject(group).getBoundingSphere(new Sphere());
  // 3/4 view from the front-right, slightly above; wall items almost frontal.
  const dir = item.placement === "wall" ? new Vector3(0.35, 0.15, 1) : new Vector3(0.75, 0.55, 1);
  const dist = (sphere.radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.02;
  camera.position.copy(sphere.center).addScaledVector(dir.normalize(), dist);
  camera.lookAt(sphere.center);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  // Rendered at 2× for smooth edges, exported at 256×256.
  const out = document.createElement("canvas");
  out.width = out.height = SIZE;
  const g = out.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(renderer.domElement, 0, 0, SIZE, SIZE);
  const url = out.toDataURL("image/webp", 0.88);
  scene.remove(group);
  return url;
}

(window as unknown as { __thumb: typeof render }).__thumb = render;
(window as unknown as { __thumbReady: boolean }).__thumbReady = true;
