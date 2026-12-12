import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import {
  expandInstances,
  floatGeometries,
  hideHelpers,
  splitMultiMaterial,
} from "../photo/expandInstances";
import { buildExportScene } from "./exportScene";

function scene() {
  const root = new Group();
  root.position.set(10, 0, 0);
  const wall = new Mesh(new BoxGeometry(1, 2, 0.2), new MeshStandardMaterial());
  wall.position.set(1, 1, 0);
  const chairs = new InstancedMesh(new BoxGeometry(0.5, 1, 0.5), new MeshStandardMaterial(), 3);
  chairs.name = "sandalye";
  for (let i = 0; i < 3; i++) chairs.setMatrixAt(i, new Matrix4().makeTranslation(i, 0, 5));
  const outline = new LineSegments(new BoxGeometry(), new LineBasicMaterial());
  const label = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  const hidden = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  hidden.visible = false;
  root.add(wall, chairs, outline, label, hidden);
  return { root, chairs, label };
}

describe("GLB export scene", () => {
  it("bakes world transforms, expands instances and drops helpers", () => {
    const { root } = scene();
    const out = buildExportScene(root);
    expect(out.children.map((c) => c.name)).toEqual([
      "parca",
      "sandalye_1",
      "sandalye_2",
      "sandalye_3",
    ]);
    expect(out.children[0]!.position).toEqual(new Vector3(11, 1, 0));
    expect(out.children[3]!.position).toEqual(new Vector3(12, 0, 5));
    // Instances share one geometry, so glTF stores it once.
    expect((out.children[1] as Mesh).geometry).toBe((out.children[2] as Mesh).geometry);
  });
});

describe("photo scene preparation", () => {
  it("expands instances in place and undoes it", () => {
    const { root, chairs } = scene();
    const undo = expandInstances(root);
    expect(chairs.visible).toBe(false);
    const meshes = root.children.filter((c) => c.name.startsWith("sandalye#"));
    expect(meshes).toHaveLength(3);
    expect(meshes[2]!.position).toEqual(new Vector3(2, 0, 5));
    undo();
    expect(chairs.visible).toBe(true);
    expect(root.children.some((c) => c.name.startsWith("sandalye#"))).toBe(false);
  });

  it("hides meshes the path tracer cannot shade", () => {
    const { root, label } = scene();
    const undo = hideHelpers(root);
    expect(label.visible).toBe(false);
    undo();
    expect(label.visible).toBe(true);
  });

  it("gives quantized meshes float geometry and restores it", () => {
    const g = new BufferGeometry();
    // Normalized int16 positions, as meshopt writes them.
    g.setAttribute(
      "position",
      new BufferAttribute(new Int16Array([32767, 0, -32767, 0, 16384, 0, 0, 0, 0]), 3, true),
    );
    const a = new Mesh(g, new MeshStandardMaterial());
    const b = new Mesh(g, new MeshStandardMaterial());
    const plain = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    const root = new Group().add(a, b, plain);
    const plainGeometry = plain.geometry;
    const undo = floatGeometries(root);
    const pos = a.geometry.getAttribute("position");
    expect(pos.array).toBeInstanceOf(Float32Array);
    expect(pos.getX(0)).toBeCloseTo(1, 4);
    expect(pos.getY(1)).toBeCloseTo(0.5, 3);
    // Each mesh gets its own copy (the tracer writes material indices per geometry).
    expect(b.geometry).not.toBe(a.geometry);
    expect(b.geometry.getAttribute("position").getX(0)).toBeCloseTo(1, 4);
    expect(plain.geometry).toBe(plainGeometry);
    undo();
    expect(a.geometry).toBe(g);
  });

  it("splits a multi-material mesh into one mesh per group", () => {
    const g = new BoxGeometry(); // 6 groups, materialIndex 0..5
    const mats = [0, 1, 2, 3, 4, 5].map(() => new MeshStandardMaterial());
    const box = new Mesh(g, mats);
    box.position.set(3, 0, 0);
    const root = new Group().add(box);
    const undo = splitMultiMaterial(root);
    const parts = root.children.filter((c) => c !== box) as Mesh[];
    expect(box.visible).toBe(false);
    expect(parts).toHaveLength(6);
    expect(parts.map((p) => p.material)).toEqual(mats);
    expect(parts[2]!.geometry.index!.count).toBe(6);
    expect(parts[2]!.geometry.index!.getX(0)).toBe(g.index!.getX(g.groups[2]!.start));
    expect(parts[0]!.position.x).toBe(3);
    undo();
    expect(root.children).toEqual([box]);
    expect(box.visible).toBe(true);
  });
});
