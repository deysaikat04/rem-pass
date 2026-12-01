"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import type { FormEvent } from "react";
import SecretForm from "./SecretForm";
import Toast from "./Toast";
import Icon from "./Icon";
import ThemeToggle from "./ThemeToggle";
import type { ToastMessage, ToastTone } from "./Toast";
import { VaultService } from "@/services/vault/vault-service";
import {
  createPhysicalVault,
  openPhysicalVault,
  openRememberedPhysicalVault,
  readPhysicalVault,
  writePhysicalVault,
  ensureWritePermission,
  downloadVaultFile
} from "@/services/storage/file-storage";
import type { Secret, SecretCategory } from "@/types/vault";
import {
  readRecentVaults,
  writeRecentVaults,
  type RecentVault
} from "@/services/storage/recent-vaults";
import { setSkipPinPrompts as persistSkipPinPrompts, shouldSkipPinPrompts } from "@/services/storage/pin-preferences";
import { deletePersistentFileHandle, savePersistentFileHandle } from "@/services/storage/persistent-file-handles";
import { readFreeVaultId, writeFreeVaultId } from "@/services/storage/free-vault-preference";

type GateAction = "setup" | "reveal" | "delete" | "copy" | "reset";
type PlanTier = "free" | "paid";

const PAID_TIER_ENABLED = process.env.NEXT_PUBLIC_ENABLE_PAID_TIER === "true";

const categoryFilterLabels: Record<SecretCategory, string> = {
  Password: "Passwords",
  "API Key": "API Keys",
  Database: "Databases",
  "SSH Key": "SSH Keys",
  "Private Note": "Notes",
  Other: "Other"
};

export default function VaultHome() {
  const pathname = usePathname();
  const router = useRouter();
  const previousPathname = useRef(pathname);
  const selectedTier: PlanTier | null = pathname === "/free"
    ? "free"
    : pathname === "/paid" && PAID_TIER_ENABLED ? "paid" : null;
  const service = useRef(new VaultService());
  const fileHandle = useRef<VaultFileHandle | null>(null);
  const recentFileInput = useRef<HTMLInputElement>(null);
  const expectedVaultIdForImport = useRef<string | null>(null);

  const [screen, setScreen] = useState<"home" | "dashboard">("home");
  const [freeVaultExists, setFreeVaultExists] = useState(false);
  const [freeVaultId, setFreeVaultId] = useState<string | null>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [editingSecret, setEditingSecret] = useState<Secret | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<Secret | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [password, setPassword] = useState("");
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<SecretCategory | "All">("All");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [showValues, setShowValues] = useState<Record<string, boolean>>({});
  const [recentVaults, setRecentVaults] = useState<RecentVault[]>([]);
  const [selectedRecentVaultId, setSelectedRecentVaultId] = useState<string | null>(null);
  const [gateAction, setGateAction] = useState<GateAction | null>(null);
  const [gatePassword, setGatePassword] = useState("");
  const [gateConfirmation, setGateConfirmation] = useState("");
  const [resetMasterPassword, setResetMasterPassword] = useState("");
  const [gateError, setGateError] = useState("");
  const [pendingSecretId, setPendingSecretId] = useState<string | null>(null);
  const [skipPinPrompts, setSkipPinPrompts] = useState(false);
  const gateResolver = useRef<((authorized: boolean) => void) | null>(null);
  const resumeActionAfterReset = useRef<GateAction | null>(null);

  function showToast(text: string, tone: ToastTone = "success") {
    setToast({ id: Date.now(), text, tone });
  }

  const dismissToast = useCallback((id: number) => {
    setToast((current) => current?.id === id ? null : current);
  }, []);

  useEffect(() => {
    const saved = readRecentVaults();
    setRecentVaults(saved.vaults);
    setSelectedRecentVaultId(saved.selectedVaultId);
    const savedFreeVaultId = readFreeVaultId();
    setFreeVaultId(savedFreeVaultId);
    setFreeVaultExists(Boolean(savedFreeVaultId));
  }, []);

  useEffect(() => {
    if (pathname === "/paid" && !PAID_TIER_ENABLED) router.replace("/");
  }, [pathname, router]);

  useEffect(() => {
    if (previousPathname.current !== pathname && screen === "dashboard") {
      gateResolver.current?.(false);
      gateResolver.current = null;
      setGateAction(null);
      setGatePassword("");
      setGateConfirmation("");
      setResetMasterPassword("");
      setGateError("");
      setPendingSecretId(null);
      setSkipPinPrompts(false);
      service.current.lock();
      fileHandle.current = null;
      setSecrets([]);
      setPassword("");
      setSearch("");
      setShowValues({});
      setHasUnsavedChanges(false);
      setIsAddDialogOpen(false);
      setEditingSecret(null);
      setDeleteCandidate(null);
      setScreen("home");
    }
    previousPathname.current = pathname;
  }, [pathname, screen]);

  function chooseTier(tier: PlanTier) {
    if (tier === "paid" && !PAID_TIER_ENABLED) return;
    setPassword("");
    setScreen("home");
    router.push(tier === "free" ? "/free" : "/paid");
  }

  function rememberVault(vaultId: string, name: string) {
    const nextVault: RecentVault = { vaultId, name: name.slice(0, 255) || "my-vault.vault" };
    const nextVaults = [nextVault, ...recentVaults.filter((vault) => vault.vaultId !== vaultId)].slice(0, 10);
    setRecentVaults(nextVaults);
    setSelectedRecentVaultId(vaultId);
    writeRecentVaults({ vaults: nextVaults, selectedVaultId: vaultId });
  }

  function selectRecentVault(vaultId: string) {
    setSelectedRecentVaultId(vaultId);
    writeRecentVaults({ vaults: recentVaults, selectedVaultId: vaultId });
  }

  function forgetRecentVault(vaultId: string) {
    const nextVaults = recentVaults.filter((vault) => vault.vaultId !== vaultId);
    const nextSelectedId = selectedRecentVaultId === vaultId
      ? nextVaults[0]?.vaultId ?? null
      : selectedRecentVaultId;
    setRecentVaults(nextVaults);
    setSelectedRecentVaultId(nextSelectedId);
    writeRecentVaults({ vaults: nextVaults, selectedVaultId: nextSelectedId });
    void deletePersistentFileHandle(vaultId);
  }

  function requestGate(action: Exclude<GateAction, "setup" | "reset">, secretId?: string): Promise<boolean> {
    if (!service.current.hasAccessPin || gateResolver.current) return Promise.resolve(false);
    if (skipPinPrompts) {
      applyAuthorizedAction(action, secretId);
      return Promise.resolve(true);
    }
    setPendingSecretId(secretId ?? null);
    setGatePassword("");
    setGateConfirmation("");
    setGateError("");
    setGateAction(action);
    return new Promise((resolve) => {
      gateResolver.current = resolve;
    });
  }

  function finishGate(authorized: boolean) {
    const resolve = gateResolver.current;
    gateResolver.current = null;
    setGateAction(null);
    setGatePassword("");
    setGateConfirmation("");
    setResetMasterPassword("");
    setGateError("");
    setPendingSecretId(null);
    resolve?.(authorized);
  }

  function applyAuthorizedAction(action: Exclude<GateAction, "setup" | "reset">, secretId = pendingSecretId) {
    if (action === "reveal" && secretId) {
      setShowValues((old) => ({ ...old, [secretId]: true }));
    } else if (action === "delete" && secretId) {
      service.current.deleteSecret(secretId);
      setHasUnsavedChanges(true);
      setSecrets(service.current.getSecrets());
      setShowValues((old) => {
        const next = { ...old };
        delete next[secretId];
        return next;
      });
      showToast("Secret deleted. Save the vault to persist the change.");
    } else if (action === "copy" && secretId) {
      const secret = service.current.getSecrets().find((item) => item.id === secretId);
      if (secret?.password) {
        void navigator.clipboard.writeText(secret.password)
          .then(() => showToast("Secret copied. Remember to clear your clipboard."))
          .catch(() => showToast("Clipboard access is unavailable in this browser.", "error"));
      }
    }
  }

  async function submitGate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const action = gateAction ?? (service.current.hasAccessPin ? null : "setup");
    if (!action) return;

    if (action === "setup" || action === "reset") {
      if (gatePassword !== gateConfirmation) {
        setGateError("The PINs do not match.");
        return;
      }
      if (gatePassword.length < 6) {
        setGateError("Use a PIN with at least 6 characters.");
        return;
      }
    }

    setBusy(true);
    setGateError("");
    try {
      if (action === "setup") {
        setGateAction("setup");
        await service.current.setAccessPin(gatePassword);
        const persistenceMessage = await persistVault();
        showToast(`PIN created. ${persistenceMessage}`, persistenceMessage.includes("instead") || persistenceMessage.includes("export") ? "warning" : "success");
        setGateAction(null);
        setGatePassword("");
        setGateConfirmation("");
        return;
      }

      if (action === "reset") {
        await service.current.resetAccessPin(resetMasterPassword, gatePassword);
        const persistenceMessage = await persistVault();
        const resumeAction = resumeActionAfterReset.current;
        resumeActionAfterReset.current = null;
        if (resumeAction && resumeAction !== "setup" && resumeAction !== "reset") {
          applyAuthorizedAction(resumeAction);
        }
        finishGate(true);
        showToast(`PIN reset. ${persistenceMessage}`, persistenceMessage.includes("instead") || persistenceMessage.includes("export") ? "warning" : "success");
        return;
      }

      if (!(await service.current.verifyAccessPin(gatePassword))) {
        setGateError("That PIN is incorrect.");
        return;
      }
      applyAuthorizedAction(action);
      finishGate(true);
    } catch (error) {
      setGateError(error instanceof Error ? error.message : "Could not verify the PIN.");
    } finally {
      setBusy(false);
    }
  }

  function beginAccessPasswordReset() {
    if (gateAction && gateAction !== "setup" && gateAction !== "reset") {
      resumeActionAfterReset.current = gateAction;
    }
    setGateAction("reset");
    setGatePassword("");
    setGateConfirmation("");
    setResetMasterPassword("");
    setGateError("");
  }

  function cancelGate() {
    if (gateAction === "reset" && resumeActionAfterReset.current) {
      setGateAction(resumeActionAfterReset.current);
      resumeActionAfterReset.current = null;
      setGatePassword("");
      setResetMasterPassword("");
      setGateError("");
      return;
    }
    finishGate(false);
  }

  async function createVault() {
    if (!selectedTier) return;
    if (password.length < 12) {
      showToast("Use a master password with at least 12 characters.", "warning");
      return;
    }
    if (selectedTier === "free" && freeVaultExists) {
      showToast("Your Free vault already exists. Unlock it instead.", "warning");
      return;
    }

    setBusy(true);
    try {
      const handle = await createPhysicalVault();
      const content = await service.current.create(password);

      fileHandle.current = handle;
      if (handle) {
        await writePhysicalVault(handle, content);
      } else {
        downloadVaultFile(content);
      }

      const vaultId = service.current.getVaultId();
      if (selectedTier === "free") {
        setFreeVaultId(vaultId);
        setFreeVaultExists(true);
        writeFreeVaultId(vaultId);
        showToast(handle ? "Encrypted vault file created." : "Encrypted vault file downloaded. Save a backup in Files.", handle ? "success" : "warning");
      } else {
        showToast(handle ? "Vault created and saved to your selected location." : "Vault download started. Save it in Files or your chosen folder.", handle ? "success" : "warning");
      }

      if (selectedTier === "paid") rememberVault(vaultId, handle?.name ?? "my-vault.vault");
      setSkipPinPrompts(shouldSkipPinPrompts(vaultId));
      if (handle) await savePersistentFileHandle(vaultId, handle);

      setPassword("");
      setSecrets([]);
      setScreen("dashboard");
    } catch (error) {
      service.current.lock();
      fileHandle.current = null;
      showToast(error instanceof Error ? error.message : "Could not create vault.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function openVault() {
    if (selectedTier === "free") {
      if (!window.showOpenFilePicker) {
        expectedVaultIdForImport.current = freeVaultId;
        recentFileInput.current?.click();
        return;
      }
      setBusy(true);
      try {
        let handle = freeVaultId ? await openRememberedPhysicalVault(freeVaultId) : null;
        let content: string | null = null;

        if (handle) {
          try {
            content = await readPhysicalVault(handle);
          } catch {
            if (freeVaultId) await deletePersistentFileHandle(freeVaultId);
            handle = null;
          }
        }

        if (handle && content !== null) {
          try {
            await service.current.unlock(content, password, freeVaultId);
          } catch (error) {
            if (error instanceof Error && error.message === "That is not the selected recent vault file.") {
              service.current.lock();
              if (freeVaultId) await deletePersistentFileHandle(freeVaultId);
              handle = null;
            } else {
              throw error;
            }
          }
        }

        if (!handle) {
          handle = await openPhysicalVault();
          if (!handle) return;
          content = await readPhysicalVault(handle);
          await service.current.unlock(content, password, freeVaultId);
        }

        fileHandle.current = handle;
        const vaultId = service.current.getVaultId();
        setFreeVaultId(vaultId);
        setFreeVaultExists(true);
        writeFreeVaultId(vaultId);
        await savePersistentFileHandle(vaultId, handle);
        setSkipPinPrompts(shouldSkipPinPrompts(vaultId));
        setSecrets(service.current.getSecrets());
        setPassword("");
        setScreen("dashboard");
        showToast("Vault unlocked.");
      } catch (error) {
        service.current.lock();
        showToast(error instanceof Error ? error.message : "Could not unlock the Free vault.", "error");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (selectedTier !== "paid") return;
    if (!window.showOpenFilePicker) {
      expectedVaultIdForImport.current = selectedRecentVaultId;
      recentFileInput.current?.click();
      return;
    }

    setBusy(true);
    try {
      let handle = selectedRecentVaultId
        ? await openRememberedPhysicalVault(selectedRecentVaultId)
        : null;
      let content: string | null = null;

      if (handle) {
        try {
          content = await readPhysicalVault(handle);
        } catch {
          await deletePersistentFileHandle(selectedRecentVaultId!);
          handle = null;
        }
      }

      if (handle && content !== null) {
        try {
          await service.current.unlock(content, password, selectedRecentVaultId);
        } catch (error) {
          if (error instanceof Error && error.message === "That is not the selected recent vault file.") {
            service.current.lock();
            await deletePersistentFileHandle(selectedRecentVaultId!);
            handle = null;
          } else {
            throw error;
          }
        }
      }

      if (!handle) {
        handle = await openPhysicalVault();
        if (!handle) return;
        content = await readPhysicalVault(handle);
        await service.current.unlock(content, password, selectedRecentVaultId);
      }

      if (!handle) return;
      fileHandle.current = handle;
      const vaultId = service.current.getVaultId();
      rememberVault(vaultId, handle.name);
      setSkipPinPrompts(shouldSkipPinPrompts(vaultId));
      await savePersistentFileHandle(vaultId, handle);
      setSecrets(service.current.getSecrets());
      setPassword("");
      setScreen("dashboard");
      showToast("Vault unlocked.");
    } catch (error) {
      service.current.lock();
      fileHandle.current = null;
      showToast(error instanceof Error ? error.message : "Could not open vault.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function openImportedFile(file: File, expectedVaultId: string | null = null) {
    if (selectedTier !== "paid" && selectedTier !== "free") return;
    setBusy(true);
    try {
      const content = await file.text();
      await service.current.unlock(content, password, expectedVaultId);
      fileHandle.current = null;
      const vaultId = service.current.getVaultId();
      if (selectedTier === "free") {
        setFreeVaultId(vaultId);
        setFreeVaultExists(true);
        writeFreeVaultId(vaultId);
      } else {
        rememberVault(vaultId, file.name);
      }
      setSkipPinPrompts(shouldSkipPinPrompts(vaultId));
      if (selectedTier === "paid") await deletePersistentFileHandle(vaultId);
      setSecrets(service.current.getSecrets());
      setPassword("");
      setScreen("dashboard");
      showToast("Vault unlocked. Save changes to download an updated encrypted file.", "warning");
    } catch (error) {
      service.current.lock();
      showToast(error instanceof Error ? error.message : "Could not unlock vault.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function persistVault(): Promise<string> {
    const content = await service.current.save();
    const handle = fileHandle.current;

    if (handle) {
      const permitted = await ensureWritePermission(handle);
      if (!permitted) {
        downloadVaultFile(content);
        setHasUnsavedChanges(false);
        return "Write permission was not granted; an encrypted export was downloaded instead.";
      }
      await writePhysicalVault(handle, content);
      setHasUnsavedChanges(false);
      return "Vault saved successfully.";
    }

    downloadVaultFile(content);
    setHasUnsavedChanges(false);
    return "An encrypted export started. Save it and replace your previous file.";
  }

  async function saveVault() {
    if (busy) return false;
    setBusy(true);
    try {
      const result = await persistVault();
      showToast(result, result.includes("instead") || result.includes("export") ? "warning" : "success");
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Save failed. Your in-memory changes remain open.", "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addSecret(secret: Secret): Promise<boolean> {
    if (!service.current.hasAccessPin) return false;
    if (editingSecret) {
      service.current.updateSecret(secret);
      showToast("Secret updated. Save the vault to persist your changes.");
    } else {
      service.current.addSecret(secret);
      showToast("New secret added. Save the vault to persist your changes.");
    }
    setHasUnsavedChanges(true);
    setSecrets(service.current.getSecrets());
    return true;
  }

  function closeSecretDialog() {
    setIsAddDialogOpen(false);
    setEditingSecret(null);
  }

  function requestSecretDeletion(secret: Secret) {
    closeSecretDialog();
    setDeleteCandidate(secret);
  }

  function lockVault() {
    gateResolver.current?.(false);
    gateResolver.current = null;
    resumeActionAfterReset.current = null;
    setGateAction(null);
    setGatePassword("");
    setGateConfirmation("");
    setResetMasterPassword("");
    setGateError("");
    setPendingSecretId(null);
    setSkipPinPrompts(false);
    service.current.lock();
    fileHandle.current = null;
    setSecrets([]);
    setPassword("");
    setSearch("");
    setCategoryFilter("All");
    setShowValues({});
    setScreen("home");
    router.replace("/");
    setIsAddDialogOpen(false);
    setEditingSecret(null);
    setDeleteCandidate(null);
    setHasUnsavedChanges(false);
    showToast("Vault locked.");
  }

  const presentCategories = Array.from(new Set(secrets.map((secret) => secret.category)));
  const showCategoryFilters = secrets.length > 0;
  const activeCategoryFilter = presentCategories.includes(categoryFilter as SecretCategory) ? categoryFilter : "All";
  const filtered = secrets.filter((secret) =>
    `${secret.title} ${secret.category} ${secret.username ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase()) &&
    (!showCategoryFilters || activeCategoryFilter === "All" || secret.category === activeCategoryFilter)
  );

  if (screen === "dashboard" && selectedTier) {
    const activeVaultId = service.current.getVaultId();
    const shownGateAction = gateAction ?? (service.current.hasAccessPin ? null : "setup");
    const gateTitle = shownGateAction === "setup" ? "Create a PIN"
      : shownGateAction === "reset" ? "Reset the PIN"
          : shownGateAction === "reveal" ? "Confirm revealing this secret"
            : shownGateAction === "delete" ? "Confirm deleting this secret"
              : shownGateAction === "copy" ? "Confirm copying this secret"
                : "Confirm access";

    return (
      <main className={`safe-area-top mx-auto w-full max-w-5xl px-3 pt-6 pb-16 sm:px-6 sm:py-8 ${hasUnsavedChanges ? "pb-28" : ""}`}>
        <header className="mb-6 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="brand-mark">S</span>
              <span className="text-sm font-semibold tracking-wide text-slate-500">SECRET VAULT</span>
            </div>
            <h1 className="mt-4 text-3xl font-bold tracking-tight">Your vault</h1>
            <p className="mt-1 text-sm text-slate-500">{secrets.length} saved {secrets.length === 1 ? "secret" : "secrets"}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <ThemeToggle />
            <button
              type="button"
              disabled={busy}
              onClick={lockVault}
              aria-label="Log out"
              title="Log out"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Icon name="logOut" className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <strong>Encrypted in your browser.</strong> This app never uploads vault contents.
        </div>

        <div className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
          <label className="flex items-start gap-2 text-sm text-slate-600">
            <input
              type="checkbox"
              checked={skipPinPrompts}
              disabled={busy}
              onChange={(event) => {
                const skip = event.target.checked;
                setSkipPinPrompts(skip);
                persistSkipPinPrompts(activeVaultId, skip);
              }}
              className="mt-1"
            />
            <span>Don’t ask for the PIN before revealing, copying, or deleting secrets on this device.</span>
          </label>
          {skipPinPrompts && (
            <p className="mt-2 pl-6 text-xs leading-5 text-amber-700">
              With this enabled, anyone using the unlocked vault can reveal, copy, or delete secrets without the PIN.
            </p>
          )}
        </div>

        <section className="mx-auto w-full space-y-3">
          <input className="field w-full" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search secrets..." aria-label="Search secrets" />
          {showCategoryFilters && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter secrets by category">
              {(["All", ...presentCategories] as Array<SecretCategory | "All">).map((category) => (
                <button
                  key={category}
                  type="button"
                  aria-pressed={activeCategoryFilter === category}
                  onClick={() => setCategoryFilter(category)}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition ${activeCategoryFilter === category ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-700 hover:bg-slate-300"}`}
                ><Icon name={category === "All" ? "filter" : "tag"} />{category === "All" ? "All" : categoryFilterLabels[category]}</button>
              ))}
            </div>
          )}
          {filtered.length === 0 && <p className="rounded-xl bg-white p-5 text-center text-sm text-slate-500">{secrets.length === 0 ? "No secrets yet. Add your first secret using the + button." : "No secrets match your search or category."}</p>}
          {filtered.map((secret) => (
            <article key={secret.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex gap-2">
                  <h3 className="truncate font-semibold m-auto">{secret.title}</h3>
                  <span className="mt-1 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{secret.category}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingSecret(secret);
                    setIsAddDialogOpen(true);
                  }}
                  className="button-small"
                  aria-label={`Edit ${secret.title}`}
                ><Icon name="edit" />Edit</button>
              </div>
              {secret.username && <p className="mt-3 break-all text-sm text-slate-500">{secret.username}</p>}
              <div className="mt-2 min-w-0">
                <code className="block w-full break-all rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  {showValues[secret.id] ? secret.password : "••••••••••••"}
                </code>
                <div className="mt-2 flex justify-end gap-2">
                  <button className="button-secondary" onClick={() => {
                    if (showValues[secret.id]) {
                      setShowValues((old) => ({ ...old, [secret.id]: false }));
                    } else {
                      void requestGate("reveal", secret.id);
                    }
                  }}><Icon name={showValues[secret.id] ? "eyeOff" : "eye"} />{showValues[secret.id] ? "Hide" : "Reveal"}</button>
                  <button className="button-primary" onClick={() => void requestGate("copy", secret.id)}><Icon name="copy" />Copy</button>
                </div>
              </div>
              {secret.url && <p className="mt-2 truncate text-xs text-slate-500">{secret.url}</p>}
              {secret.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{secret.notes}</p>}
            </article>
          ))}
        </section>

        <button
          type="button"
          disabled={busy || !service.current.hasAccessPin}
          onClick={() => {
            setEditingSecret(null);
            setIsAddDialogOpen(true);
          }}
          aria-label="Add a secret"
          className={`fixed right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-slate-900 text-3xl font-light leading-none text-white shadow-lg transition hover:bg-slate-700 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-slate-400 disabled:opacity-50 sm:right-8 ${hasUnsavedChanges ? "bottom-24 sm:bottom-24" : "bottom-5 sm:bottom-8"}`}
        >
          <Icon name="plus" className="h-7 w-7" />
        </button>

        {isAddDialogOpen && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="add-secret-title"
              className="max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-y-auto sm:max-h-[calc(100dvh-2rem)]"
            >
              <SecretForm
                key={editingSecret?.id ?? "new-secret"}
                initialSecret={editingSecret ?? undefined}
                onAdd={addSecret}
                onCancel={closeSecretDialog}
                onDelete={requestSecretDeletion}
              />
            </div>
          </div>
        )}

        {deleteCandidate && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="delete-secret-title" className="card w-full max-w-md space-y-4 shadow-2xl">
              <div>
                <h2 id="delete-secret-title" className="text-lg font-semibold">Delete this secret?</h2>
                <p className="mt-2 break-words text-sm text-slate-600">
                  Delete <strong>{deleteCandidate.title}</strong>? Save the vault to persist this change.
                </p>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button type="button" onClick={() => setDeleteCandidate(null)} className="button-secondary w-full sm:w-auto"><Icon name="close" />Cancel</button>
                <button
                  type="button"
                  onClick={() => {
                    const id = deleteCandidate.id;
                    setDeleteCandidate(null);
                    void requestGate("delete", id);
                  }}
                  className="button-primary w-full bg-rose-700 hover:bg-rose-800 sm:w-auto"
                ><Icon name="trash" />Delete secret</button>
              </div>
            </div>
          </div>
        )}

        {shownGateAction && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4">
            <form
              role="dialog"
              aria-modal="true"
              aria-labelledby="pin-title"
              onSubmit={submitGate}
              className="card max-h-[calc(100dvh-1.5rem)] w-full max-w-md space-y-4 overflow-y-auto shadow-2xl sm:max-h-[calc(100dvh-2rem)]"
            >
              <div>
                <h2 id="pin-title" className="text-lg font-semibold">{gateTitle}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {shownGateAction === "setup"
                    ? "Create a separate PIN of at least 6 characters for revealing, copying, and deleting secrets. It must differ from your master password."
                    : shownGateAction === "reset"
                      ? "Verify your master password and choose a new PIN that differs from it."
                      : "Enter the PIN you created for this vault."}
                </p>
              </div>

              {shownGateAction === "reset" && (
                <label className="field-label">
                  Master password
                  <input
                    autoFocus
                    required
                    minLength={12}
                    className="field"
                    type="password"
                    autoComplete="current-password"
                    value={resetMasterPassword}
                    onChange={(event) => setResetMasterPassword(event.target.value)}
                  />
                </label>
              )}

              <label className="field-label">
                {shownGateAction === "setup" || shownGateAction === "reset" ? "New PIN" : "PIN"}
                <input
                  autoFocus={shownGateAction !== "reset"}
                  required
                  minLength={shownGateAction === "setup" || shownGateAction === "reset" ? 6 : undefined}
                  className="field"
                  type="password"
                  autoComplete={shownGateAction === "setup" || shownGateAction === "reset" ? "new-password" : "off"}
                  value={gatePassword}
                  onChange={(event) => setGatePassword(event.target.value)}
                />
              </label>

              {(shownGateAction === "setup" || shownGateAction === "reset") && (
                <label className="field-label">
                  Confirm PIN
                  <input
                    required
                    minLength={6}
                    className="field"
                    type="password"
                    autoComplete="new-password"
                    value={gateConfirmation}
                    onChange={(event) => setGateConfirmation(event.target.value)}
                  />
                </label>
              )}

              {gateError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{gateError}</p>}

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                {shownGateAction !== "setup" && shownGateAction !== "reset" ? (
                  <button type="button" onClick={beginAccessPasswordReset} className="min-h-10 self-start text-left text-sm text-slate-500 hover:underline">
                    <Icon name="key" />Forgot PIN? Reset with master password
                  </button>
                ) : <span />}
                <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
                  {shownGateAction !== "setup" && (
                    <button type="button" onClick={cancelGate} className="button-secondary flex-1 sm:flex-none"><Icon name="close" />Cancel</button>
                  )}
                  <button
                    type="submit"
                    disabled={busy || ((shownGateAction === "setup" || shownGateAction === "reset") && (gatePassword.length < 6 || gatePassword !== gateConfirmation))}
                    className="button-primary flex-1 sm:flex-none"
                  >
                    <Icon name={shownGateAction === "setup" || shownGateAction === "reset" ? "key" : "check"} />
                    {busy ? "Checking..." : shownGateAction === "setup" ? "Create PIN" : shownGateAction === "reset" ? "Reset and continue" : "Continue"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
        {hasUnsavedChanges && (
          <div className="save-bar fixed inset-x-0 bottom-0 z-20 border border-slate-700 bg-slate-900 text-white shadow-[0_-8px_24px_rgba(16,24,40,.12)]">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-medium text-white"><span aria-hidden="true" className="mr-2 inline-block h-2 w-2 rounded-full bg-amber-400" />Unsaved changes</p>
              <button type="button" disabled={busy} onClick={() => void saveVault()} className="button-secondary min-h-9 shrink-0 border-white bg-white px-5 py-1.5 text-slate-900">
                <Icon name="save" />{busy ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        )}
        <Toast toast={toast} onDismiss={dismissToast} />
      </main>
    );
  }

  if (!selectedTier) {
    return (
      <main className="safe-area-top relative flex min-h-screen w-full items-center justify-center px-3 py-6 sm:px-4 sm:py-12">
        <div className="safe-area-fixed-top fixed right-4 top-4 z-10"><ThemeToggle /></div>
        <section className="w-full max-w-3xl">
          <div className="mb-8 text-center">
            <div className="brand-mark mx-auto">S</div>
            <p className="mt-4 text-xs font-semibold tracking-[.22em] text-slate-500">PRIVATE BY DESIGN</p>
            <h1 className="mt-3 text-4xl font-bold tracking-tight">Secret Vault</h1>
            <p className="mt-3 text-slate-500">Choose the vault experience that fits you.</p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <article className="card flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-semibold">Free</h2>
                <p className="mt-1 text-sm text-slate-500">One encrypted vault file that you keep on your device.</p>
              </div>
              <ul className="space-y-2 text-sm text-slate-600">
                <li className="flex items-center gap-2"><Icon name="check" />One encrypted vault file</li>
                <li className="flex items-center gap-2"><Icon name="check" />Unlock with your master password</li>
              </ul>
              {freeVaultExists && <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">Select your existing encrypted vault file to continue. Secret contents are not stored by this app in browser databases.</p>}
              <button
                type="button"
                onClick={() => chooseTier("free")}
                className="button-primary mt-auto w-full"
              ><Icon name={freeVaultExists ? "key" : "plus"} />{freeVaultExists ? "Continue with Free" : "Start Free"}</button>
            </article>

            <article className="card flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-semibold">Paid</h2>
                <p className="mt-1 text-sm text-slate-500">Use the existing file-based multi-vault experience.</p>
              </div>
              <ul className="space-y-2 text-sm text-slate-600">
                <li className="flex items-center gap-2"><Icon name="check" />All from free tier</li>
                <li className="flex items-center gap-2"><Icon name="check" />Multiple vaults</li>
                <li className="flex items-center gap-2"><Icon name="check" />Create and switch between vaults</li>
                {/* <li className="flex items-center gap-2"><Icon name="check" />Import and export vault files</li> */}
              </ul>
              {/* {!PAID_TIER_ENABLED && <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">Paid tier is coming soon.</p>} */}
              <button
                type="button"
                disabled={!PAID_TIER_ENABLED}
                onClick={() => chooseTier("paid")}
                className="button-secondary mt-auto w-full"
              ><Icon name="vault" />{PAID_TIER_ENABLED ? "Continue with Paid" : "Coming soon"}</button>
            </article>
          </div>
          <p className="mt-6 text-center text-xs leading-5 text-slate-400">Vault contents stay in your encrypted file. The app does not sync or recover it.</p>
          <div className="mt-4 text-center">
            <Link href="/about" className="text-sm font-medium text-slate-500 underline-offset-4 hover:underline">About Secret Vault</Link>
          </div>
        </section>
        <Toast toast={toast} onDismiss={dismissToast} />
      </main>
    );
  }

  return (
    <main className="safe-area-top relative flex min-h-screen w-full items-center justify-center px-3 py-6 sm:px-4 sm:py-12">
      <div className="safe-area-fixed-top fixed right-4 top-4 z-10"><ThemeToggle /></div>
      <section className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="brand-mark mx-auto">S</div>
          <p className="mt-4 text-xs font-semibold tracking-[.22em] text-slate-500">PRIVATE BY DESIGN</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight">Secret Vault</h1>
          <p className="mt-3 text-slate-500">Your secrets. Your file. Your control.</p>
        </div>

        <div className="card space-y-5">
          <div>
            <h2 className="text-lg font-semibold">{selectedTier === "free" ? (freeVaultExists ? "Unlock your Free vault" : "Create your Free vault") : "Open your vault"}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {selectedTier === "free"
                ? freeVaultExists ? "Enter your master password. The app will reopen your file when supported, or ask you to select it." : "Create one vault file. Keep it somewhere safe; you will need it to unlock your vault."
                : "Create a new encrypted file or unlock an existing one."}
            </p>
          </div>

          {selectedTier === "paid" && recentVaults.length > 0 && (
            <div className="space-y-2">
              <p className="field-label">Recent vaults</p>
              <ul className="space-y-2">
                {recentVaults.map((vault) => (
                  <li key={vault.vaultId} className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      aria-pressed={selectedRecentVaultId === vault.vaultId}
                      onClick={() => selectRecentVault(vault.vaultId)}
                      className={`min-w-0 flex-1 rounded-lg border px-3 py-2 text-left text-sm ${selectedRecentVaultId === vault.vaultId ? "border-slate-900 bg-slate-50 font-medium" : "border-slate-200"}`}
                    >
                      <span className="flex min-w-0 items-center gap-2"><Icon name="vault" className="h-4 w-4 shrink-0" /><span className="block truncate">{vault.name}</span></span>
                      {selectedRecentVaultId === vault.vaultId && <span className="text-xs text-slate-500">Selected by default</span>}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => forgetRecentVault(vault.vaultId)}
                      className="inline-flex min-h-11 min-w-12 items-center justify-center gap-1 px-2 text-xs text-slate-500 hover:underline"
                      aria-label={`Remove ${vault.name} from recent vaults`}
                    >
                      <Icon name="trash" />Forget
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-xs leading-5 text-slate-500">
                    {process.env.NEXT_PUBLIC_ENABLE_PERSISTENT_FILE_HANDLES === "true"
                      ? "The app will try to reopen this file; your browser may ask for permission again."
                      : "Choose the matching vault file each time. File access is not remembered."}
              </p>
            </div>
          )}

          {selectedTier === "free" && freeVaultExists && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
              <Icon name="vault" className="mr-2 inline h-4 w-4" />Select the file for your single Free vault.
            </div>
          )}

          <label className="field-label">
            Master password
            <input
              className="field"
              type="password"
              autoComplete="current-password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 12 characters"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (selectedTier === "free" && !freeVaultExists) void createVault();
                  else void openVault();
                }
              }}
            />
          </label>

          {selectedTier === "free" ? (
            freeVaultExists ? (
              <button disabled={busy || password.length < 12} onClick={openVault} className="button-primary w-full">
                <Icon name="key" />{busy ? "Unlocking..." : "Unlock vault"}
              </button>
            ) : (
              <button disabled={busy || password.length < 12} onClick={createVault} className="button-primary w-full">
                <Icon name="plus" />{busy ? "Creating..." : "Create new vault"}
              </button>
            )
          ) : (
            <>
              <button disabled={busy || password.length < 12} onClick={createVault} className="button-primary w-full">
                <Icon name="plus" />{busy ? "Please wait..." : "Create new vault"}
              </button>
              <button disabled={busy || password.length < 12} onClick={openVault} className="button-secondary w-full">
                <Icon name={selectedRecentVaultId ? "key" : "folderOpen"} />{selectedRecentVaultId ? "Unlock selected vault" : "Choose an existing vault"}
              </button>
            </>
          )}

          {(selectedTier === "paid" || selectedTier === "free") && (
            <>
              {selectedTier === "paid" && <div className="border-t border-slate-100 pt-4">
                <label className="field-label">
                  <span className="inline-flex items-center gap-2"><Icon name="upload" />Or import a `.vault` file</span>
                  <input
                    type="file"
                    accept=".vault,.vault.json,.json,application/json"
                    disabled={busy || password.length < 12}
                    className="mt-2 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-medium"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void openImportedFile(file);
                      event.target.value = "";
                    }}
                  />
                </label>
              </div>}
              {selectedTier === "free" && <button
                type="button"
                disabled={busy || password.length < 12}
                onClick={() => {
                  expectedVaultIdForImport.current = freeVaultId;
                  recentFileInput.current?.click();
                }}
                className="button-secondary w-full"
              ><Icon name="upload" />Open an existing vault file</button>}
            </>
          )}
          <input
            ref={recentFileInput}
            type="file"
            accept=".vault,.vault.json,.json,application/json"
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              const expectedVaultId = expectedVaultIdForImport.current;
              expectedVaultIdForImport.current = null;
              if (file) void openImportedFile(file, expectedVaultId);
              event.target.value = "";
            }}
          />
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={() => { setScreen("home"); router.push("/"); }} className="button-small">
            <Icon name="folderOpen" />Change plan
          </button>
          <p className="text-right text-xs leading-5 text-slate-400">
            {selectedTier === "free"
              ? "Keep your encrypted vault file safe. There is no sync or recovery."
              : "Keep a secure backup of your vault file. Lost files or passwords cannot be recovered."}
          </p>
        </div>
        <p className="mt-5 text-center">
          <Link href="/about" className="text-sm font-medium text-slate-500 underline-offset-4 hover:underline">About Secret Vault</Link>
        </p>
      </section>
      <Toast toast={toast} onDismiss={dismissToast} />
    </main>
  );
}
