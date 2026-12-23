/** Per-account persistence for Menova AI chat images.
 *
 *  Chat text lives in localStorage (`menova-ai-chats:<uid>`), but image
 *  data URLs are far too big for its ~5 MB quota — they used to be
 *  stripped on save, so generated/edited images vanished when the app
 *  was reopened. Images now live in IndexedDB (much larger quota),
 *  compressed to max 1024px JPEG, keyed `<uid>:<imageId>` so one
 *  account can never read another account's images. The chat record
 *  keeps only the small `imageId` reference.
 *
 *  Quota-safe: on every save, images no longer referenced by any chat
 *  are pruned, and at most MAX_IMAGES_PER_USER newest images are kept.
 */

const DB_NAME = "menova-ai-images";
const DB_VERSION = 1;
const STORE = "images";
export const MAX_IMAGES_PER_USER = 150;

interface StoredImage {
  key: string;
  uid: string;
  id: string;
  /** Compressed data URL (or the original remote URL if it could not
   *  be fetched/compressed). */
  src: string;
  updatedAt: number;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: "key" });
          store.createIndex("uid", "uid", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function tx<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const t = db.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      t.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Downscale/re-encode an image source for storage. Remote URLs are
 *  fetched first (they may expire); any failure returns the original
 *  source so the image is still referenced rather than lost. */
export async function compressImageForStorage(src: string): Promise<string> {
  try {
    let dataUrl = src;
    if (!src.startsWith("data:")) {
      const res = await fetch(src);
      if (!res.ok) return src;
      const blob = await res.blob();
      dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = reject;
        r.readAsDataURL(blob);
      });
    }
    // Already small enough — keep original quality.
    if (dataUrl.length < 350_000) return dataUrl;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = dataUrl;
    });
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL("image/jpeg", 0.82);
    return out.length < dataUrl.length ? out : dataUrl;
  } catch {
    return src;
  }
}

/** Save (compressed) images for one user. Fire-and-forget friendly:
 *  never throws. */
export async function saveChatImages(
  uid: string,
  images: { id: string; src: string }[],
): Promise<void> {
  if (!uid || images.length === 0) return;
  const db = await openDb();
  if (!db) return;
  try {
    for (const { id, src } of images) {
      const compressed = await compressImageForStorage(src);
      const record: StoredImage = {
        key: `${uid}:${id}`,
        uid,
        id,
        src: compressed,
        updatedAt: Date.now(),
      };
      const ok = await tx(db, "readwrite", (s) => s.put(record));
      if (ok === null) {
        // Possibly quota: prune everything unreferenced/old, retry once.
        await pruneChatImages(uid, new Set(images.map((i) => i.id)), db);
        await tx(db, "readwrite", (s) => s.put(record));
      }
    }
  } finally {
    db.close();
  }
}

/** Load images by id for one user. Returns id → src for those found. */
export async function loadChatImages(
  uid: string,
  ids: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!uid || ids.length === 0) return out;
  const db = await openDb();
  if (!db) return out;
  try {
    await Promise.all(
      [...new Set(ids)].map(async (id) => {
        const rec = await tx<StoredImage>(db, "readonly", (s) => s.get(`${uid}:${id}`));
        // Isolation: key is uid-scoped and the record must match too.
        if (rec && rec.uid === uid && rec.src) out.set(id, rec.src);
      }),
    );
  } finally {
    db.close();
  }
  return out;
}

/** Delete this user's images that no chat references any more, and
 *  cap the total kept (newest first). Never touches other users. */
export async function pruneChatImages(
  uid: string,
  referencedIds: Set<string>,
  existingDb?: IDBDatabase,
): Promise<void> {
  if (!uid) return;
  const db = existingDb ?? (await openDb());
  if (!db) return;
  try {
    const all = await tx<StoredImage[]>(db, "readonly", (s) =>
      s.index("uid").getAll(uid),
    );
    if (!all) return;
    const referenced = all
      .filter((r) => referencedIds.has(r.id))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const keep = new Set(referenced.slice(0, MAX_IMAGES_PER_USER).map((r) => r.key));
    const doomed = all.filter((r) => !keep.has(r.key));
    await Promise.all(doomed.map((r) => tx(db, "readwrite", (s) => s.delete(r.key))));
  } finally {
    if (!existingDb) db.close();
  }
}

/** Deletion workflow: delete ALL of this user's stored chat images
 *  (IndexedDB cache) and verify none remain. Never touches other
 *  accounts. Returns the remaining count (0 = verified clear). */
export async function deleteAllChatImages(uid: string): Promise<number> {
  if (!uid) return -1;
  const db = await openDb();
  if (!db) return -1;
  try {
    const all = await tx<StoredImage[]>(db, "readonly", (s) =>
      s.index("uid").getAll(uid),
    );
    if (all) {
      await Promise.all(all.map((r) => tx(db, "readwrite", (s) => s.delete(r.key))));
    }
    const left = await tx<StoredImage[]>(db, "readonly", (s) =>
      s.index("uid").getAll(uid),
    );
    return left ? left.length : -1;
  } finally {
    db.close();
  }
}
