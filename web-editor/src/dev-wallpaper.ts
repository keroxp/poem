import type { WallpaperCollection, WallpaperItem } from "./types.ts";

interface StoredCollection {
  active: string | null;
  items: WallpaperItem[];
}

function readAsDataUrl(bytes: Uint8Array, type: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type });
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("poem-dev-wallpaper", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("wallpaper");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readStore(store: IDBObjectStore, key: string) {
  return new Promise<unknown>((resolve, reject) => {
    const request = store.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function loadCollection(db: IDBDatabase): Promise<StoredCollection> {
  const transaction = db.transaction("wallpaper", "readwrite");
  const store = transaction.objectStore("wallpaper");
  const saved = await readStore(store, "collection") as StoredCollection | undefined;
  if (saved && Array.isArray(saved.items)) {
    const active = saved.items.some(item => item.id === saved.active) ? saved.active : (saved.items[0]?.id ?? null);
    return { active, items: saved.items };
  }
  // 旧形式（単一キー "image"）からの自動移行。
  const legacy = await readStore(store, "image");
  if (typeof legacy === "string" && legacy) {
    const id = crypto.randomUUID();
    const migrated: StoredCollection = { active: id, items: [{ id, name: "", url: legacy }] };
    store.put(migrated, "collection");
    store.delete("image");
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
    return migrated;
  }
  return { active: null, items: [] };
}

function writeCollection(db: IDBDatabase, data: StoredCollection) {
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("wallpaper", "readwrite");
    transaction.objectStore("wallpaper").put(data, "collection");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

// ブラウザ確認用。画像は localStorage の容量を圧迫しないよう IndexedDB に保存する。
export function devWallpaper(command: "list"): Promise<WallpaperCollection>;
export function devWallpaper(command: "add", bytes: Uint8Array, type: string, name: string): Promise<WallpaperItem>;
export function devWallpaper(command: "select", id: string): Promise<string | null>;
export function devWallpaper(command: "reorder", ids: string[]): Promise<string[]>;
export function devWallpaper(command: "remove", id?: string): Promise<{ active: string | null }>;
export function devWallpaper(command: "list" | "add" | "select" | "reorder" | "remove", ...args: unknown[]): Promise<unknown>;
export async function devWallpaper(command: "list" | "add" | "select" | "reorder" | "remove", ...args: unknown[]): Promise<unknown> {
  const db = await openDb();
  try {
    const current = await loadCollection(db);
    if (command === "list") return current as WallpaperCollection;
    if (command === "add") {
      const [bytes, type = "", name = ""] = args as [Uint8Array, string?, string?];
      const url = await readAsDataUrl(bytes, type);
      const item: WallpaperItem = { id: crypto.randomUUID(), name: String(name).trim().slice(0, 120), url };
      await writeCollection(db, { active: item.id, items: [...current.items, item] });
      return item;
    }
    if (command === "select") {
      const [id] = args as [string];
      if (!current.items.some(item => item.id === id)) throw new Error("Wallpaper not found");
      await writeCollection(db, { ...current, active: id });
      return id;
    }
    if (command === "reorder") {
      const [ids] = args as [string[]];
      const byId = new Map(current.items.map(item => [item.id, item]));
      if (!Array.isArray(ids) || ids.length !== byId.size || new Set(ids).size !== byId.size || ids.some(id => !byId.has(id))) {
        throw new Error("Wallpaper order does not match items");
      }
      await writeCollection(db, { ...current, items: ids.map(id => byId.get(id)!) });
      return ids;
    }
    if (command === "remove") {
      const [id] = args as [string | undefined];
      if (!id) {
        await writeCollection(db, { active: null, items: [] });
        return { active: null };
      }
      const index = current.items.findIndex(item => item.id === id);
      if (index < 0) return { active: current.active };
      const items = current.items.filter(item => item.id !== id);
      const active = current.active === id
        ? (items[Math.min(index, items.length - 1)]?.id ?? null)
        : current.active;
      await writeCollection(db, { active, items });
      return { active };
    }
    throw new Error(`Invalid wallpaper command: ${command}`);
  } finally { db.close(); }
}
