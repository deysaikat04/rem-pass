"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import type { Secret, SecretCategory } from "@/types/vault";

const categories: SecretCategory[] = [
  "Password", "API Key", "Database", "SSH Key", "Private Note", "Other"
];

export default function SecretForm({ onAdd }: { onAdd: (secret: Secret) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<SecretCategory>("Password");
  const [username, setUsername] = useState("");
  const [secretValue, setSecretValue] = useState("");
  const [url, setUrl] = useState("");
  const [notes, setNotes] = useState("");

  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !secretValue || busy) return;

    const now = new Date().toISOString();
    setBusy(true);
    try {
      const added = await onAdd({
        id: crypto.randomUUID(),
        title: title.trim(),
        category,
        username: username || undefined,
        password: secretValue,
        url: url || undefined,
        notes: notes || undefined,
        createdAt: now,
        updatedAt: now
      });
      if (!added) return;

      setTitle("");
      setCategory("Password");
      setUsername("");
      setSecretValue("");
      setUrl("");
      setNotes("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Add a secret</h2>
        <p className="mt-1 text-sm text-slate-500">This entry is encrypted when you save the vault.</p>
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
          <input className="field" required type="password" value={secretValue} onChange={(e) => setSecretValue(e.target.value)} placeholder="Password, API key, token..." />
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
      <button disabled={busy} className="button-primary" type="submit">{busy ? "Waiting for password..." : "Add to vault"}</button>
    </form>
  );
}
