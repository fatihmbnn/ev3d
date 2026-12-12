import { Group, Mesh, type InstancedMesh, type Material, type Object3D } from "three";

const isStandard = (m: Material | Material[]) =>
  (Array.isArray(m) ? m : [m]).every(
    (x) => (x as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial === true,
  );

/**
 * The house for GLB export: every visible mesh of `source` with a PBR material, baked to world
 * space under one group. Instanced furniture becomes one mesh per instance (sharing geometry,
 * which glTF stores once), since not every viewer reads EXT_mesh_gpu_instancing. Selection
 * outlines, labels and other helpers (lines, sprites, non-PBR meshes) are left out.
 */
export function buildExportScene(source: Object3D, name = "EV3D"): Group {
  source.updateWorldMatrix(true, true);
  const out = new Group();
  out.name = name;
  source.traverseVisible((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !isStandard(mesh.material)) return;
    if ((o as { isLine2?: boolean }).isLine2) return;
    const inst = o as InstancedMesh;
    if (inst.isInstancedMesh) {
      for (let i = 0; i < inst.count; i++) {
        const m = new Mesh(inst.geometry, inst.material);
        inst.getMatrixAt(i, m.matrix);
        m.matrix.premultiply(inst.matrixWorld);
        m.matrix.decompose(m.position, m.quaternion, m.scale);
        m.name = `${inst.name || inst.parent?.name || "esya"}_${i + 1}`;
        out.add(m);
      }
      return;
    }
    const m = new Mesh(mesh.geometry, mesh.material);
    mesh.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    m.name = mesh.name || mesh.parent?.name || "parca";
    out.add(m);
  });
  return out;
}
