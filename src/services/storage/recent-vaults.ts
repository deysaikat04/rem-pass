const STORAGE_KEY = "secret-vault:recent-vaults:v1";
const MAX_RECENT_VAULTS = 10;

export interface RecentVault {
  vaultId: string;
  name: string;
}

export interface RecentVaultState {
  vaults: RecentVault[];
  selectedVaultId: string | null;
}

function isRecentVault(value: unknown): value is RecentVault {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<RecentVault>;
  return typeof item.vaultId === "string" &&
    item.vaultId.length > 0 && item.vaultId.length <= 128 &&
    typeof item.name === "string" && item.name.length > 0 && item.name.length <= 255;
}

export function readRecentVaults(): RecentVaultState {
  try {
    const serialized = window.localStorage.getItem(STORAGE_KEY);
    if (!serialized) return { vaults: [], selectedVaultId: null };

    const value: unknown = JSON.parse(serialized);
    if (!value || typeof value !== "object") {
      return { vaults: [], selectedVaultId: null };
    }

    const saved = value as { vaults?: unknown; selectedVaultId?: unknown };
    const vaults = Array.isArray(saved.vaults)
      ? saved.vaults.filter(isRecentVault).slice(0, MAX_RECENT_VAULTS)
      : [];
    const selectedVaultId = typeof saved.selectedVaultId === "string" &&
      vaults.some((vault) => vault.vaultId === saved.selectedVaultId)
      ? saved.selectedVaultId
      : vaults[0]?.vaultId ?? null;

    return { vaults, selectedVaultId };
  } catch {
    return { vaults: [], selectedVaultId: null };
  }
}

export function writeRecentVaults(state: RecentVaultState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      vaults: state.vaults.slice(0, MAX_RECENT_VAULTS),
      selectedVaultId: state.selectedVaultId
    }));
  } catch {
    // Keep recent vaults usable for this session if browser storage is unavailable.
  }
}
