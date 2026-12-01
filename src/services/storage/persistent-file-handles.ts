const DATABASE_NAME = "secret-vault-file-handles";
const DATABASE_VERSION = 1;
const HANDLE_STORE = "vault-handles";

export const PERSIST_FILE_HANDLES_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_PERSISTENT_FILE_HANDLES === "true";

function openDatabase(): Promise<IDBDatabase | null> {
  if (!PERSIST_FILE_HANDLES_ENABLED || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let settled = false;
    try {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(HANDLE_STORE)) {
          database.createObjectStore(HANDLE_STORE);
        }
      };
      request.onsuccess = () => {
        if (settled) {
          request.result.close();
          return;
        }
        settled = true;
        resolve(request.result);
      };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        resolve(null);
      };
      request.onblocked = () => {
        if (settled) return;
        settled = true;
        resolve(null);
      };
    } catch {
      settled = true;
      resolve(null);
    }
  });
}

export async function savePersistentFileHandle(
  vaultId: string,
  handle: VaultFileHandle
): Promise<void> {
  const database = await openDatabase();
  if (!database) return;

  await new Promise<void>((resolve) => {
    try {
      const transaction = database.transaction(HANDLE_STORE, "readwrite");
      transaction.objectStore(HANDLE_STORE).put(handle, vaultId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    } finally {
      database.close();
    }
  });
}

export async function getPersistentFileHandle(vaultId: string): Promise<VaultFileHandle | null> {
  const database = await openDatabase();
  if (!database) return null;

  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(HANDLE_STORE, "readonly");
      const request = transaction.objectStore(HANDLE_STORE).get(vaultId);
      request.onsuccess = () => {
        const value = request.result as Partial<VaultFileHandle> | undefined;
        resolve(value && typeof value.getFile === "function" && typeof value.createWritable === "function"
          ? value as VaultFileHandle
          : null);
      };
      request.onerror = () => resolve(null);
      transaction.oncomplete = () => database.close();
      transaction.onerror = () => database.close();
      transaction.onabort = () => database.close();
    } catch {
      database.close();
      resolve(null);
    }
  });
}

export async function deletePersistentFileHandle(vaultId: string): Promise<void> {
  const database = await openDatabase();
  if (!database) return;

  await new Promise<void>((resolve) => {
    try {
      const transaction = database.transaction(HANDLE_STORE, "readwrite");
      transaction.objectStore(HANDLE_STORE).delete(vaultId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    } finally {
      database.close();
    }
  });
}
