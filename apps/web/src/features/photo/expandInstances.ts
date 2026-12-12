import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  type InstancedMesh,
  type InterleavedBufferAttribute,
  type Material,
  type Object3D,
} from "three";

/**
 * The path tracer's scene builder treats an InstancedMesh as one mesh. For a photo, each
 * instance becomes a plain mesh (same geometry and material) and the instanced mesh is hidden.
 * Returns a function that undoes it.
 */
export function expandInstances(root: Object3D): () => void {
  const found: InstancedMesh[] = [];
  root.traverseVisible((o) => {
    if ((o as InstancedMesh).isInstancedMesh) found.push(o as InstancedMesh);
  });
  const added: { parent: InstancedMesh; mesh: Mesh }[] = [];
  for (const inst of found) {
    for (let i = 0; i < inst.count; i++) {
      const mesh = new Mesh(inst.geometry, inst.material);
      inst.getMatrixAt(i, mesh.matrix);
      mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.castShadow = inst.castShadow;
      mesh.receiveShadow = inst.receiveShadow;
      mesh.name = `${inst.name || "instance"}#${i}`;
      // Siblings of the instanced mesh share its parent transform.
      inst.parent?.add(mesh);
      added.push({ parent: inst, mesh });
    }
    inst.visible = false;
  }
  return () => {
    for (const { mesh } of added) mesh.removeFromParent();
    for (const inst of found) inst.visible = true;
  };
}

/** Objects of `root` the photo must not show: selection lines, labels, helpers. */
export function hideHelpers(root: Object3D): () => void {
  const hidden: Object3D[] = [];
  root.traverseVisible((o) => {
    const m = o as Mesh & { isLine2?: boolean; isLineSegments2?: boolean };
    const material = (Array.isArray(m.material) ? m.material[0] : m.material) as
      { isMeshStandardMaterial?: boolean } | undefined;
    // Only standard/physical materials can be path traced (gotcha in the pathtracer docs).
    if (m.isMesh && material && !material.isMeshStandardMaterial) {
      o.visible = false;
      hidden.push(o);
    }
  });
  return () => {
    for (const o of hidden) o.visible = true;
  };
}

const TRACED = ["position", "normal", "uv", "uv1", "tangent", "color"];

const isFloat = (a: BufferAttribute | InterleavedBufferAttribute) =>
  !("isInterleavedBufferAttribute" in a) && a.array instanceof Float32Array && !a.normalized;

/** Float32 copy of an attribute (dequantized: normalized integers become their real values). */
function toFloat(a: BufferAttribute | InterleavedBufferAttribute): BufferAttribute {
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++) {
    for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
  }
  return new BufferAttribute(out, a.itemSize);
}

/**
 * Geometry the path tracer can merge correctly, swapped in for a photo:
 * - float attributes: it merges every mesh into one geometry using the first mesh's attribute
 *   types, so quantized furniture (meshopt, normalized int16) would squash the house into ±1 m;
 * - one geometry per mesh: meshes sharing a geometry (copies of one catalog item, expanded
 *   instances) end up with the first mesh's materials.
 * Returns a function that restores the original geometries.
 */
export function floatGeometries(root: Object3D): () => void {
  const seen = new Set<BufferGeometry>();
  const swapped: { mesh: Mesh; geometry: BufferGeometry; copy: BufferGeometry }[] = [];
  root.traverseVisible((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    const quantized = TRACED.some((n) => {
      const a = g.getAttribute(n);
      return a && !isFloat(a);
    });
    const shared = seen.has(g);
    seen.add(g);
    if (!quantized && !shared) return;
    const copy = g.clone();
    for (const n of TRACED) {
      const a = g.getAttribute(n);
      if (a && !isFloat(a)) copy.setAttribute(n, toFloat(a));
    }
    swapped.push({ mesh, geometry: g, copy });
    mesh.geometry = copy;
  });
  return () => {
    for (const { mesh, geometry, copy } of swapped) {
      mesh.geometry = geometry;
      copy.dispose();
    }
  };
}

/**
 * Splits meshes with a material array into one mesh per geometry group (same attributes, a
 * slice of the index). The tracer's merge maps groups to materials wrongly when a geometry has
 * several groups, which shifted the materials of every later mesh. Returns an undo function.
 */
export function splitMultiMaterial(root: Object3D): () => void {
  const found: Mesh[] = [];
  root.traverseVisible((o) => {
    const m = o as Mesh;
    if (m.isMesh && Array.isArray(m.material) && m.geometry.groups.length > 0) found.push(m);
  });
  const added: Mesh[] = [];
  for (const mesh of found) {
    const g = mesh.geometry;
    const materials = mesh.material as Material[];
    const total = g.index ? g.index.count : g.getAttribute("position").count;
    for (const group of g.groups) {
      const material = materials[group.materialIndex ?? 0];
      if (!material) continue;
      const count = Math.min(group.count, total - group.start);
      if (count <= 0) continue;
      const part = new BufferGeometry();
      for (const [name, attr] of Object.entries(g.attributes)) part.setAttribute(name, attr);
      const idx = new Uint32Array(count);
      for (let i = 0; i < count; i++)
        idx[i] = g.index ? g.index.getX(group.start + i) : group.start + i;
      part.setIndex(new BufferAttribute(idx, 1));
      const piece = new Mesh(part, material);
      piece.name = `${mesh.name || "parca"}:${group.materialIndex ?? 0}`;
      piece.castShadow = mesh.castShadow;
      piece.receiveShadow = mesh.receiveShadow;
      piece.position.copy(mesh.position);
      piece.quaternion.copy(mesh.quaternion);
      piece.scale.copy(mesh.scale);
      mesh.parent?.add(piece);
      added.push(piece);
    }
    mesh.visible = false;
  }
  return () => {
    for (const p of added) {
      p.removeFromParent();
      p.geometry.dispose();
    }
    for (const mesh of found) mesh.visible = true;
  };
}
