const STORAGE_PREFIX = "secret-vault:skip-pin-prompts:v1:";

export function shouldSkipPinPrompts(vaultId: string): boolean {
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${vaultId}`) === "1";
  } catch {
    return false;
  }
}

export function setSkipPinPrompts(vaultId: string, skip: boolean): void {
  try {
    const key = `${STORAGE_PREFIX}${vaultId}`;
    if (skip) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    // The choice remains in component state until this vault is closed.
  }
}
