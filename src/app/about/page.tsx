import type { Metadata } from "next";
import Link from "next/link";
import Icon from "@/components/Icon";
import ThemeToggle from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "About Secret Vault",
  description: "Learn how Secret Vault stores and protects your vault data."
};

const features = [
  {
    title: "Encrypted before storage",
    text: "Vault entries are encrypted in your browser with AES-256-GCM. Argon2id derives the key from your master password."
  },
  {
    title: "Your vault stays in a file you control",
    text: "Free creates one encrypted vault file. On supported browsers, the app can remember its file handle; otherwise, select the file when unlocking. Browsers without direct file access download an updated copy when you save. Paid supports multiple vault files, import, and export."
  },
  {
    title: "PIN prompts for sensitive actions",
    text: "A separate PIN can gate revealing, copying, and deleting entries. You can choose to skip those prompts on this device."
  },
  {
    title: "Organize your entries",
    text: "Search your secrets and filter by category, including passwords, API keys, databases, SSH keys, and notes."
  },
  {
    title: "Installable and offline-ready",
    text: "Install Secret Vault as a web app. After its first online load, the app shell can open offline; vault data is not included in the service worker cache."
  },
  {
    title: "Designed for your devices",
    text: "Use the responsive interface in light or dark mode on desktop, tablet, and mobile screens."
  }
];

export default function AboutPage() {
  return (
    <main className="safe-area-top relative min-h-screen px-3 py-6 sm:px-6 sm:py-12">
      <div className="safe-area-fixed-top fixed right-4 top-4 z-10"><ThemeToggle /></div>
      <section className="mx-auto w-full max-w-4xl">
        <Link href="/" className="button-small"><Icon name="folderOpen" />Back to plans</Link>
        <header className="my-8 max-w-2xl">
          <div className="flex items-center gap-3">
            <span className="brand-mark">S</span>
            <p className="text-sm font-semibold tracking-wide text-slate-500">SECRET VAULT</p>
          </div>
          <h1 className="mt-6 text-3xl font-bold tracking-tight sm:text-4xl">Your secrets stay yours.</h1>
          <p className="mt-3 text-base leading-7 text-slate-600">
            Secret Vault encrypts your entries in the browser and stores them in a vault file that you control. The app does not save vault contents in IndexedDB or sync them to a server. If enabled, IndexedDB can remember a file handle on supported browsers, but it never stores the vault contents.
          </p>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          {features.map((feature) => (
            <article key={feature.title} className="card">
              <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                <Icon name="check" />
              </div>
              <h2 className="font-semibold">{feature.title}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">{feature.text}</p>
            </article>
          ))}
        </div>

        <aside className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <h2 className="font-semibold">A note about backups</h2>
          <p className="mt-1">
            There is no account, cloud sync, or password recovery. Keep your encrypted vault file and master password safe. If the app downloads an updated copy after a change, replace your older backup with the new file.
          </p>
          <p className="mt-2 text-xs opacity-90">The PIN is an action prompt, not another layer of file encryption.</p>
        </aside>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 dark:border-slate-700">
          <p className="text-xs leading-5 text-slate-500">Secret Vault is an MVP and has not undergone an independent security audit.</p>
          <Link href="/" className="button-primary"><Icon name="vault" />Choose a plan</Link>
        </div>
      </section>
    </main>
  );
}
