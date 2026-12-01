const STORAGE_KEY = "secret-vault:free-vault-id:v1";

// Remember only the vault's public identifier. The encrypted vault itself stays in its file.
export function readFreeVaultId(): string | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value && value.length <= 128 ? value : null;
  } catch {
    return null;
  }
}

export function writeFreeVaultId(vaultId: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, vaultId);
  } catch {
    // Free vault files remain usable when browser preferences are unavailable.
  }
}
