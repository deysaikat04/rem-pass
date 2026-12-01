"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import type { Secret, SecretCategory } from "@/types/vault";
import Icon from "./Icon";

const categories: SecretCategory[] = [
  "Password", "API Key", "Database", "SSH Key", "Private Note", "Other"
];

export default function SecretForm({
  onAdd,
  onCancel,
  onDelete,
  initialSecret
}: {
  onAdd: (secret: Secret) => Promise<boolean>;
  onCancel?: () => void;
  onDelete?: (secret: Secret) => void;
  initialSecret?: Secret;
}) {
  const [title, setTitle] = useState(initialSecret?.title ?? "");
  const [category, setCategory] = useState<SecretCategory>(initialSecret?.category ?? "Password");
  const [username, setUsername] = useState(initialSecret?.username ?? "");
  const [secretValue, setSecretValue] = useState(initialSecret?.password ?? "");
  const [url, setUrl] = useState(initialSecret?.url ?? "");
  const [notes, setNotes] = useState(initialSecret?.notes ?? "");

  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !secretValue || busy) return;

    const now = new Date().toISOString();
    setBusy(true);
    let addedSuccessfully = false;
    try {
      const added = await onAdd({
        id: initialSecret?.id ?? crypto.randomUUID(),
        title: title.trim(),
        category,
        username: username || undefined,
        password: secretValue,
        url: url || undefined,
        notes: notes || undefined,
        createdAt: initialSecret?.createdAt ?? now,
        updatedAt: now
      });
      if (!added) return;

      setTitle("");
      setCategory("Password");
      setUsername("");
      setSecretValue("");
      setUrl("");
      setNotes("");
      addedSuccessfully = true;
    } finally {
      setBusy(false);
    }
    if (addedSuccessfully) onCancel?.();
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="add-secret-title" className="text-lg font-semibold">{initialSecret ? "Edit secret" : "Add a secret"}</h2>
          <p className="mt-1 text-sm text-slate-500">This entry is encrypted when you save the vault.</p>
        </div>
        {onCancel && (
          <button type="button" disabled={busy} onClick={onCancel} className="button-small" aria-label={initialSecret ? "Close edit secret dialog" : "Close add secret dialog"}>
            <Icon name="close" />Close
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field-label">
          Title *
          <input className="field" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Personal Gmail" />
        </label>
        <label className="field-label">
          Category
          <select className="field" value={category} onChange={(e) => setCategory(e.target.value as SecretCategory)}>
            {categories.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="field-label">
          Username / email
          <input className="field" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="name@example.com" />
        </label>
        <label className="field-label">
          Secret value *
          <input className="field" required type="text" value={secretValue} onChange={(e) => setSecretValue(e.target.value)} placeholder="Password, API key, token..." autoComplete="off" />
        </label>
        <label className="field-label sm:col-span-2">
          Website / URL
          <input className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </label>
        <label className="field-label sm:col-span-2">
          Notes
          <textarea className="field min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Additional private details..." />
        </label>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        {initialSecret && onDelete ? (
          <button type="button" disabled={busy} onClick={() => onDelete(initialSecret)} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 sm:w-auto">
            <Icon name="trash" />Delete secret
          </button>
        ) : <span />}
        <button disabled={busy} className="button-primary w-full sm:w-auto" type="submit">
          <Icon name={initialSecret ? "save" : "plus"} />
          {busy ? (initialSecret ? "Saving..." : "Adding...") : (initialSecret ? "Save changes" : "Add to vault")}
        </button>
      </div>
    </form>
  );
}
