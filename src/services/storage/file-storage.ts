import {
  getPersistentFileHandle,
  PERSIST_FILE_HANDLES_ENABLED
} from "./persistent-file-handles";

const VAULT_TYPES = [
  {
    description: "Encrypted Secret Vault",
    accept: {
      "application/json": [".vault", ".vault.json", ".json"]
    }
  }
];

export async function createPhysicalVault(): Promise<VaultFileHandle | null> {
  if (!window.showSaveFilePicker) return null;

  return window.showSaveFilePicker({
    suggestedName: "my-vault.vault",
    types: VAULT_TYPES
  });
}

export async function openPhysicalVault(): Promise<VaultFileHandle | null> {
  if (!window.showOpenFilePicker) return null;

  const [handle] = await window.showOpenFilePicker({
    multiple: false,
    mode: "readwrite",
    types: VAULT_TYPES
  });

  return handle ?? null;
}

export async function openRememberedPhysicalVault(vaultId: string): Promise<VaultFileHandle | null> {
  if (!PERSIST_FILE_HANDLES_ENABLED) return null;

  try {
    const handle = await getPersistentFileHandle(vaultId);
    if (!handle) return null;
    if (!handle.queryPermission && !handle.requestPermission) return handle;

    const options = { mode: "readwrite" as const };
    if (handle.queryPermission && (await handle.queryPermission(options)) === "granted") {
      return handle;
    }
    if (handle.requestPermission && (await handle.requestPermission(options)) === "granted") {
      return handle;
    }
  } catch {
    // Fall back to the normal file picker if this handle is stale or access is denied.
  }

  return null;
}

export async function ensureWritePermission(handle: VaultFileHandle): Promise<boolean> {
  if (!handle.queryPermission || !handle.requestPermission) return true;

  const options = { mode: "readwrite" as const };
  const current = await handle.queryPermission(options);
  if (current === "granted") return true;

  return (await handle.requestPermission(options)) === "granted";
}

export async function readPhysicalVault(handle: VaultFileHandle): Promise<string> {
  const file = await handle.getFile();

  if (file.size > 50 * 1024 * 1024) {
    throw new Error("Vault file is larger than the 50 MB MVP limit.");
  }

  return file.text();
}

export async function writePhysicalVault(
  handle: VaultFileHandle,
  content: string
): Promise<void> {
  const writable = await handle.createWritable();

  try {
    await writable.write(content);
    await writable.close();
  } catch (error) {
    try {
      await writable.abort();
    } catch {
      // Preserve the original write error.
    }
    throw error;
  }
}

export function downloadVaultFile(content: string): void {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  // Safari on iOS appends the JSON extension to application/json downloads.
  // Use the combined extension explicitly so the saved name stays predictable.
  anchor.download = "my-vault.vault.json";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
