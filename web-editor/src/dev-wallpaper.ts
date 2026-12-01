// ブラウザ確認用。画像は localStorage の容量を圧迫しないよう IndexedDB に保存する。
export async function devWallpaper(command: "read" | "save" | "remove", bytes?: Uint8Array, type = ""): Promise<string | null> {
  let url: string | null = null;
  if (command === "save") {
    const blob = new Blob([new Uint8Array(bytes!)], { type });
    url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("poem-dev-wallpaper", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("wallpaper");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("wallpaper", command === "read" ? "readonly" : "readwrite");
      const store = transaction.objectStore("wallpaper");
      const request = command === "read" ? store.get("image") : command === "save" ? store.put(url, "image") : store.delete("image");
      transaction.oncomplete = () => resolve(command === "read" ? request.result ?? null : url);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
