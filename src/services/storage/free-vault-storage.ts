const DATABASE_NAME = "secret-vault-free-tier";
const DATABASE_VERSION = 1;
const STORE_NAME = "vaults";
const FREE_VAULT_KEY = "primary";

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("This browser does not support local vault storage."));
  }

  return new Promise((resolve, reject) => {
    try {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("Could not access local vault storage."));
      request.onblocked = () => reject(new Error("Local vault storage is blocked by another browser tab."));
    } catch {
      reject(new Error("Could not access local vault storage."));
    }
  });
}

export async function readFreeVault(): Promise<string | null> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    let result: unknown;
    try {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(FREE_VAULT_KEY);
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(new Error("Could not read the Free vault."));
      transaction.oncomplete = () => {
        database.close();
        if (result === undefined) resolve(null);
        else if (typeof result === "string") resolve(result);
        else reject(new Error("The saved Free vault has an invalid format."));
      };
      transaction.onerror = () => {
        database.close();
        reject(new Error("Could not read the Free vault."));
      };
      transaction.onabort = () => {
        database.close();
        reject(new Error("Could not read the Free vault."));
      };
    } catch {
      database.close();
      reject(new Error("Could not read the Free vault."));
    }
  });
}

export async function hasFreeVault(): Promise<boolean> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    try {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).count();
      request.onsuccess = () => resolve(request.result > 0);
      request.onerror = () => reject(new Error("Could not check local vault storage."));
      transaction.oncomplete = () => database.close();
      transaction.onerror = () => {
        database.close();
        reject(new Error("Could not check local vault storage."));
      };
      transaction.onabort = () => {
        database.close();
        reject(new Error("Could not check local vault storage."));
      };
    } catch {
      database.close();
      reject(new Error("Could not check local vault storage."));
    }
  });
}

export async function createFreeVault(content: string): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    try {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).add(content, FREE_VAULT_KEY);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        database.close();
        reject(new Error(transaction.error?.name === "ConstraintError"
          ? "A Free vault already exists on this device. Unlock it instead."
          : "Could not save the Free vault."));
      };
      transaction.onabort = () => {
        database.close();
        reject(new Error("Could not save the Free vault."));
      };
    } catch {
      database.close();
      reject(new Error("Could not save the Free vault."));
    }
  });
}

export async function saveFreeVault(content: string): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    try {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(content, FREE_VAULT_KEY);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        database.close();
        reject(new Error("Could not save the Free vault."));
      };
      transaction.onabort = () => {
        database.close();
        reject(new Error("Could not save the Free vault."));
      };
    } catch {
      database.close();
      reject(new Error("Could not save the Free vault."));
    }
  });
}
