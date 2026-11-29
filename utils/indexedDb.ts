/**
 * Zero-dependency IndexedDB storage layer for MindFlow.
 * Eliminates the 5 MB localStorage ceiling for large FSRS flashcard decks,
 * chat history, quiz attempts, and Knowledge Vault PDF/image blobs.
 */

const IDB_NAME = 'mindflow_storage_v2';
const IDB_VERSION = 1;
const KV_STORE = 'kv';
const VAULT_BLOBS_STORE = 'vault_blobs';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openIDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KV_STORE)) {
          db.createObjectStore(KV_STORE);
        }
        if (!db.objectStoreNames.contains(VAULT_BLOBS_STORE)) {
          db.createObjectStore(VAULT_BLOBS_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.warn('[IDB] Failed to open IndexedDB, falling back to localStorage:', req.error);
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function idbGet<T = unknown>(key: string): Promise<T | null> {
  const db = await openIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(KV_STORE, 'readonly');
      const req = tx.objectStore(KV_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSet(key: string, value: unknown): Promise<boolean> {
  const db = await openIDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(KV_STORE, 'readwrite');
      tx.objectStore(KV_STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbDelete(key: string): Promise<boolean> {
  const db = await openIDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(KV_STORE, 'readwrite');
      tx.objectStore(KV_STORE).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

// --- Knowledge Vault Blobs (PDFs / Images stored off localStorage) ---

export interface VaultBlobPayload {
  id: string;
  base64: string;
  mimeType: string;
  fileName: string;
}

export async function idbSaveVaultBlob(payload: VaultBlobPayload): Promise<boolean> {
  const db = await openIDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VAULT_BLOBS_STORE, 'readwrite');
      tx.objectStore(VAULT_BLOBS_STORE).put(payload, payload.id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbGetVaultBlob(id: string): Promise<VaultBlobPayload | null> {
  const db = await openIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VAULT_BLOBS_STORE, 'readonly');
      const req = tx.objectStore(VAULT_BLOBS_STORE).get(id);
      req.onsuccess = () => resolve((req.result as VaultBlobPayload) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbDeleteVaultBlob(id: string): Promise<boolean> {
  const db = await openIDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VAULT_BLOBS_STORE, 'readwrite');
      tx.objectStore(VAULT_BLOBS_STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbClearAll(): Promise<boolean> {
  const db = await openIDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([KV_STORE, VAULT_BLOBS_STORE], 'readwrite');
      tx.objectStore(KV_STORE).clear();
      tx.objectStore(VAULT_BLOBS_STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbEstimateUsageMB(): Promise<{ usedMB: number; quotaMB: number }> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const usedMB = Number(((est.usage || 0) / (1024 * 1024)).toFixed(2));
      const quotaMB = Number(((est.quota || 50 * 1024 * 1024) / (1024 * 1024)).toFixed(0));
      return { usedMB, quotaMB };
    }
  } catch {
    // ignore
  }
  return { usedMB: 0, quotaMB: 50 };
}
