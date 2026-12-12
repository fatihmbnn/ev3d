/**
 * 3D model files of imported plans (GLB, IFC converted to GLB). They are too big for the
 * localStorage draft, so they live in IndexedDB, keyed by the plan's `source.model.key`.
 */
const DB = "ev3d";
const STORE = "models";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB açılamadı"));
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB hatası"));
    });
  } finally {
    db.close();
  }
}

export const putModel = (key: string, blob: Blob) => tx("readwrite", (s) => s.put(blob, key));

export async function getModel(key: string): Promise<Blob | null> {
  const v = await tx<unknown>("readonly", (s) => s.get(key));
  return v instanceof Blob ? v : null;
}

/** Keeps only the given keys (the current draft's model), so old imports do not pile up. */
export async function pruneModels(keep: readonly string[]) {
  const keys = await tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys());
  for (const k of keys) if (!keep.includes(String(k))) await tx("readwrite", (s) => s.delete(k));
}
