"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import SecretForm from "./SecretForm";
import { VaultService } from "@/services/vault/vault-service";
import {
  createPhysicalVault,
  openPhysicalVault,
  readPhysicalVault,
  writePhysicalVault,
  ensureWritePermission,
  downloadVaultFile
} from "@/services/storage/file-storage";
import type { Secret } from "@/types/vault";
import {
  readRecentVaults,
  writeRecentVaults,
  type RecentVault
} from "@/services/storage/recent-vaults";

type GateAction = "setup" | "add" | "reveal" | "delete" | "copy" | "reset";

export default function VaultHome() {
  const service = useRef(new VaultService());
  const fileHandle = useRef<VaultFileHandle | null>(null);
  const recentFileInput = useRef<HTMLInputElement>(null);
  const expectedVaultIdForImport = useRef<string | null>(null);

  const [screen, setScreen] = useState<"home" | "dashboard">("home");
  const [password, setPassword] = useState("");
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showValues, setShowValues] = useState<Record<string, boolean>>({});
  const [recentVaults, setRecentVaults] = useState<RecentVault[]>([]);
  const [selectedRecentVaultId, setSelectedRecentVaultId] = useState<string | null>(null);
  const [gateAction, setGateAction] = useState<GateAction | null>(null);
  const [gatePassword, setGatePassword] = useState("");
  const [gateConfirmation, setGateConfirmation] = useState("");
  const [resetMasterPassword, setResetMasterPassword] = useState("");
  const [gateError, setGateError] = useState("");
  const [pendingSecret, setPendingSecret] = useState<Secret | null>(null);
  const [pendingSecretId, setPendingSecretId] = useState<string | null>(null);
  const gateResolver = useRef<((authorized: boolean) => void) | null>(null);
  const resumeActionAfterReset = useRef<GateAction | null>(null);

  useEffect(() => {
    const saved = readRecentVaults();
    setRecentVaults(saved.vaults);
    setSelectedRecentVaultId(saved.selectedVaultId);
  }, []);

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
  }

  function requestGate(action: Exclude<GateAction, "setup" | "reset">, secretId?: string): Promise<boolean> {
    if (!service.current.hasAccessPassword || gateResolver.current) return Promise.resolve(false);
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
    setPendingSecret(null);
    setPendingSecretId(null);
    resolve?.(authorized);
  }

  function applyAuthorizedAction(action: Exclude<GateAction, "setup" | "reset">) {
    if (action === "add" && pendingSecret) {
      service.current.addSecret(pendingSecret);
      setSecrets(service.current.getSecrets());
      setMessage("Secret added. Save the vault to persist your changes.");
    } else if (action === "reveal" && pendingSecretId) {
      setShowValues((old) => ({ ...old, [pendingSecretId]: true }));
    } else if (action === "delete" && pendingSecretId) {
      service.current.deleteSecret(pendingSecretId);
      setSecrets(service.current.getSecrets());
      setShowValues((old) => {
        const next = { ...old };
        delete next[pendingSecretId];
        return next;
      });
      setMessage("Secret deleted. Save the vault to persist the change.");
    } else if (action === "copy" && pendingSecretId) {
      const secret = service.current.getSecrets().find((item) => item.id === pendingSecretId);
      if (secret?.password) {
        void navigator.clipboard.writeText(secret.password)
          .then(() => setMessage("Secret copied. Remember to clear your clipboard."))
          .catch(() => setMessage("Clipboard access is unavailable in this browser."));
      }
    }
  }

  async function submitGate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const action = gateAction ?? (service.current.hasAccessPassword ? null : "setup");
    if (!action) return;

    if (action === "setup" || action === "reset") {
      if (gatePassword !== gateConfirmation) {
        setGateError("The access passwords do not match.");
        return;
      }
      if (gatePassword.length < 12) {
        setGateError("Use an access password with at least 12 characters.");
        return;
      }
    }

    setBusy(true);
    setGateError("");
    try {
      if (action === "setup") {
        setGateAction("setup");
        await service.current.setAccessPassword(gatePassword);
        const persistenceMessage = await persistVault();
        setMessage(`Access password created. ${persistenceMessage}`);
        setGateAction(null);
        setGatePassword("");
        setGateConfirmation("");
        return;
      }

      if (action === "reset") {
        await service.current.resetAccessPassword(resetMasterPassword, gatePassword);
        const persistenceMessage = await persistVault();
        const resumeAction = resumeActionAfterReset.current;
        resumeActionAfterReset.current = null;
        if (resumeAction && resumeAction !== "setup" && resumeAction !== "reset") {
          applyAuthorizedAction(resumeAction);
        }
        finishGate(true);
        setMessage(`Access password reset. ${persistenceMessage}`);
        return;
      }

      if (!(await service.current.verifyAccessPassword(gatePassword))) {
        setGateError("That access password is incorrect.");
        return;
      }
      applyAuthorizedAction(action);
      finishGate(true);
    } catch (error) {
      setGateError(error instanceof Error ? error.message : "Could not verify the access password.");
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
    if (password.length < 12) {
      setMessage("Use a master password with at least 12 characters.");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      // Open the picker during the user gesture, before asynchronous KDF work.
      const handle = await createPhysicalVault();
      const content = await service.current.create(password);

      fileHandle.current = handle;
      if (handle) {
        await writePhysicalVault(handle, content);
        setMessage("Vault created and saved to your selected location.");
      } else {
        downloadVaultFile(content);
        setMessage("Vault download started. Save it in Files or your chosen folder.");
      }

      rememberVault(service.current.getVaultId(), handle?.name ?? "my-vault.vault");

      setPassword("");
      setSecrets([]);
      setScreen("dashboard");
    } catch (error) {
      service.current.lock();
      setMessage(error instanceof Error ? error.message : "Could not create vault.");
    } finally {
      setBusy(false);
    }
  }

  async function openVault() {
    setMessage("");
    if (!window.showOpenFilePicker) {
      expectedVaultIdForImport.current = selectedRecentVaultId;
      recentFileInput.current?.click();
      return;
    }

    setBusy(true);
    try {
      const handle = await openPhysicalVault();
      if (!handle) return;

      const content = await readPhysicalVault(handle);
      await service.current.unlock(content, password, selectedRecentVaultId);
      fileHandle.current = handle;
      rememberVault(service.current.getVaultId(), handle.name);
      setSecrets(service.current.getSecrets());
      setPassword("");
      setScreen("dashboard");
      setMessage("Vault unlocked.");
    } catch (error) {
      service.current.lock();
      fileHandle.current = null;
      setMessage(error instanceof Error ? error.message : "Could not open vault.");
    } finally {
      setBusy(false);
    }
  }

  async function openImportedFile(file: File, expectedVaultId: string | null = null) {
    setBusy(true);
    setMessage("");
    try {
      const content = await file.text();
      await service.current.unlock(content, password, expectedVaultId);
      fileHandle.current = null;
      rememberVault(service.current.getVaultId(), file.name);
      setSecrets(service.current.getSecrets());
      setPassword("");
      setScreen("dashboard");
      setMessage("Vault unlocked. Export a new encrypted file after making changes.");
    } catch (error) {
      service.current.lock();
      setMessage(error instanceof Error ? error.message : "Could not unlock vault.");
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
        return "Write permission was not granted; an encrypted export was downloaded instead.";
      }
      await writePhysicalVault(handle, content);
      return "Vault saved successfully.";
    }

    downloadVaultFile(content);
    return "An encrypted export started. Save it and replace your previous file.";
  }

  async function saveVault() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      setMessage(await persistVault());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Save failed. Your in-memory changes remain open.");
    } finally {
      setBusy(false);
    }
  }

  async function addSecret(secret: Secret): Promise<boolean> {
    if (!service.current.hasAccessPassword) return false;
    setPendingSecret(secret);
    return requestGate("add");
  }

  function deleteSecret(id: string) {
    if (!window.confirm("Delete this secret? Save the vault to persist the change.")) return;
    void requestGate("delete", id);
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
    setPendingSecret(null);
    setPendingSecretId(null);
    service.current.lock();
    fileHandle.current = null;
    setSecrets([]);
    setPassword("");
    setSearch("");
    setShowValues({});
    setScreen("home");
    setMessage("Vault locked.");
  }

  const filtered = secrets.filter((secret) =>
    `${secret.title} ${secret.category} ${secret.username ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  if (screen === "dashboard") {
    const shownGateAction = gateAction ?? (service.current.hasAccessPassword ? null : "setup");
    const gateTitle = shownGateAction === "setup" ? "Create an access password"
      : shownGateAction === "reset" ? "Reset the access password"
        : shownGateAction === "add" ? "Confirm adding this secret"
          : shownGateAction === "reveal" ? "Confirm revealing this secret"
            : shownGateAction === "delete" ? "Confirm deleting this secret"
              : shownGateAction === "copy" ? "Confirm copying this secret"
                : "Confirm access";

    return (
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="brand-mark">S</span>
              <span className="text-sm font-semibold tracking-wide text-slate-500">SECRET VAULT</span>
            </div>
            <h1 className="mt-4 text-3xl font-bold tracking-tight">Your vault</h1>
            <p className="mt-1 text-sm text-slate-500">{secrets.length} saved {secrets.length === 1 ? "secret" : "secrets"}</p>
          </div>
          <button disabled={busy} onClick={lockVault} className="button-secondary">Lock vault <span aria-hidden>↗</span></button>
        </header>

        <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <strong>Encrypted local file.</strong> Your secrets are encrypted in the browser before they are written to your selected vault file. This app does not upload vault contents to a server.
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.15fr_.85fr]">
          <section className="space-y-5">
            <div className="card">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold">Saved secrets</h2>
                  <p className="text-sm text-slate-500">Search by title, category or username.</p>
                </div>
                <input className="field max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search secrets..." />
              </div>
              <div className="mt-4 space-y-3">
                {filtered.length === 0 && <p className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500">No secrets found. Add your first secret using the form.</p>}
                {filtered.map((secret) => (
                  <article key={secret.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate font-semibold">{secret.title}</h3>
                        <span className="mt-1 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{secret.category}</span>
                      </div>
                      <button onClick={() => deleteSecret(secret.id)} className="text-xs font-medium text-rose-600 hover:underline">Delete</button>
                    </div>
                    {secret.username && <p className="mt-3 break-all text-sm text-slate-500">{secret.username}</p>}
                    <div className="mt-2 flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded-lg bg-slate-50 px-3 py-2 text-sm">
                        {showValues[secret.id] ? secret.password : "••••••••••••"}
                      </code>
                      <button className="button-small" onClick={() => {
                        if (showValues[secret.id]) {
                          setShowValues((old) => ({ ...old, [secret.id]: false }));
                        } else {
                          void requestGate("reveal", secret.id);
                        }
                      }}>{showValues[secret.id] ? "Hide" : "Reveal"}</button>
                      <button className="button-small" onClick={() => void requestGate("copy", secret.id)}>Copy</button>
                    </div>
                    {secret.url && <p className="mt-2 truncate text-xs text-slate-500">{secret.url}</p>}
                    {secret.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{secret.notes}</p>}
                  </article>
                ))}
              </div>
            </div>
          </section>

          <aside className="space-y-5">
            <SecretForm onAdd={addSecret} />
            <div className="card">
              <h2 className="font-semibold">Save your changes</h2>
              <p className="mt-1 text-sm text-slate-500">Changes remain in memory until you save the encrypted vault file.</p>
              <button disabled={busy} onClick={saveVault} className="button-primary mt-4 w-full">
                {busy ? "Working..." : "Save encrypted vault"}
              </button>
              <button disabled={busy} onClick={() => downloadVaultFileFromCurrent()} className="button-secondary mt-2 w-full">
                Export another copy
              </button>
            </div>
          </aside>
        </div>

        {message && <p role="status" className="mt-5 rounded-lg bg-slate-100 p-3 text-sm text-slate-700">{message}</p>}

        {shownGateAction && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <form
              role="dialog"
              aria-modal="true"
              aria-labelledby="access-password-title"
              onSubmit={submitGate}
              className="card w-full max-w-md space-y-4 shadow-2xl"
            >
              <div>
                <h2 id="access-password-title" className="text-lg font-semibold">{gateTitle}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {shownGateAction === "setup"
                    ? "Create a separate password for adding, revealing, copying, and deleting secrets. It must differ from your master password. This is an action check, not a second encryption layer."
                    : shownGateAction === "reset"
                      ? "Verify your master password and choose a new, different access password."
                      : "Enter the separate access password you created for this vault."}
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
                {shownGateAction === "setup" || shownGateAction === "reset" ? "New access password" : "Access password"}
                <input
                  autoFocus={shownGateAction !== "reset"}
                  required
                  minLength={shownGateAction === "setup" || shownGateAction === "reset" ? 12 : undefined}
                  className="field"
                  type="password"
                  autoComplete={shownGateAction === "setup" || shownGateAction === "reset" ? "new-password" : "off"}
                  value={gatePassword}
                  onChange={(event) => setGatePassword(event.target.value)}
                />
              </label>

              {(shownGateAction === "setup" || shownGateAction === "reset") && (
                <label className="field-label">
                  Confirm access password
                  <input
                    required
                    minLength={12}
                    className="field"
                    type="password"
                    autoComplete="new-password"
                    value={gateConfirmation}
                    onChange={(event) => setGateConfirmation(event.target.value)}
                  />
                </label>
              )}

              {gateError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{gateError}</p>}

              <div className="flex flex-wrap items-center justify-between gap-3">
                {shownGateAction !== "setup" && shownGateAction !== "reset" ? (
                  <button type="button" onClick={beginAccessPasswordReset} className="text-sm text-slate-500 hover:underline">
                    Forgot access password?
                  </button>
                ) : <span />}
                <div className="ml-auto flex gap-2">
                  {shownGateAction !== "setup" && (
                    <button type="button" onClick={cancelGate} className="button-secondary">Cancel</button>
                  )}
                  <button
                    type="submit"
                    disabled={busy || ((shownGateAction === "setup" || shownGateAction === "reset") && gatePassword !== gateConfirmation)}
                    className="button-primary"
                  >
                    {busy ? "Checking..." : shownGateAction === "setup" ? "Create access password" : shownGateAction === "reset" ? "Reset and continue" : "Continue"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </main>
    );
  }

  async function downloadVaultFileFromCurrent() {
    try {
      const content = await service.current.save();
      downloadVaultFile(content);
      setMessage("Encrypted export started.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Export failed.");
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <section className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="brand-mark mx-auto">S</div>
          <p className="mt-4 text-xs font-semibold tracking-[.22em] text-slate-500">PRIVATE BY DESIGN</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight">Secret Vault</h1>
          <p className="mt-3 text-slate-500">Your secrets. Your file. Your control.</p>
        </div>

        <div className="card space-y-5">
          <div>
            <h2 className="text-lg font-semibold">Open your vault</h2>
            <p className="mt-1 text-sm text-slate-500">Create a new encrypted file or unlock an existing one.</p>
          </div>

          {recentVaults.length > 0 && (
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
                      <span className="block truncate">{vault.name}</span>
                      {selectedRecentVaultId === vault.vaultId && <span className="text-xs text-slate-500">Selected by default</span>}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => forgetRecentVault(vault.vaultId)}
                      className="text-xs text-slate-500 hover:underline"
                      aria-label={`Remove ${vault.name} from recent vaults`}
                    >
                      Forget
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-xs leading-5 text-slate-500">
                Choose the matching vault file each time. The browser does not keep file access between visits.
              </p>
            </div>
          )}

          <label className="field-label">
            Master password
            <input
              className="field"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 12 characters"
              onKeyDown={(e) => { if (e.key === "Enter") void openVault(); }}
            />
          </label>

          <button disabled={busy || password.length < 12} onClick={createVault} className="button-primary w-full">
            {busy ? "Please wait..." : "Create new vault"}
          </button>
          <button disabled={busy || password.length < 12} onClick={openVault} className="button-secondary w-full">
            {selectedRecentVaultId ? "Unlock selected vault" : "Choose an existing vault"}
          </button>

          <div className="border-t border-slate-100 pt-4">
            <label className="field-label">
              Or import a `.vault` file
              <input
                type="file"
                accept=".vault,application/json"
                disabled={busy || password.length < 12}
                className="mt-2 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-medium"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void openImportedFile(file);
                  event.target.value = "";
                }}
              />
            </label>
          </div>
          <input
            ref={recentFileInput}
            type="file"
            accept=".vault,application/json"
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

        {message && <p role="status" className="mt-4 rounded-lg bg-white p-3 text-center text-sm text-slate-700 shadow-sm">{message}</p>}

        <p className="mt-6 text-center text-xs leading-5 text-slate-400">
          This MVP stores no secrets on a server. Keep a secure backup of your vault file. If you lose the file or master password, your secrets cannot be recovered.
        </p>
      </section>
    </main>
  );
}
