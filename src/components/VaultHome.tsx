"use client";

import { useEffect, useRef, useState } from "react";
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

  async function saveVault() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const content = await service.current.save();
      const handle = fileHandle.current;

      if (handle) {
        const permitted = await ensureWritePermission(handle);
        if (!permitted) {
          downloadVaultFile(content);
          setMessage("Write permission was not granted. An encrypted export was downloaded instead.");
        } else {
          await writePhysicalVault(handle, content);
          setMessage("Vault saved successfully.");
        }
      } else {
        downloadVaultFile(content);
        setMessage("Encrypted vault export started. Save it and replace your previous file.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Save failed. Your in-memory changes remain open.");
    } finally {
      setBusy(false);
    }
  }

  function addSecret(secret: Secret) {
    service.current.addSecret(secret);
    setSecrets(service.current.getSecrets());
    setMessage("Secret added. Save the vault to persist your changes.");
  }

  function deleteSecret(id: string) {
    if (!window.confirm("Delete this secret? Save the vault to persist the change.")) return;
    service.current.deleteSecret(id);
    setSecrets(service.current.getSecrets());
    setMessage("Secret deleted. Save the vault to persist your changes.");
  }

  function lockVault() {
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
          <button onClick={lockVault} className="button-secondary">Lock vault <span aria-hidden>↗</span></button>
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
                      <button className="button-small" onClick={() => setShowValues((old) => ({ ...old, [secret.id]: !old[secret.id] }))}>{showValues[secret.id] ? "Hide" : "Reveal"}</button>
                      <button className="button-small" onClick={async () => {
                        if (!secret.password) return;
                        try {
                          await navigator.clipboard.writeText(secret.password);
                          setMessage("Secret copied. Remember to clear your clipboard.");
                        } catch {
                          setMessage("Clipboard access is unavailable in this browser.");
                        }
                      }}>Copy</button>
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
