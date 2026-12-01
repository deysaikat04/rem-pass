"use client";

import { useEffect } from "react";
import Icon from "./Icon";

export type ToastTone = "success" | "warning" | "error";

export type ToastMessage = {
  id: number;
  text: string;
  tone: ToastTone;
};

const toneStyles: Record<ToastTone, string> = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warning: "border-orange-200 bg-orange-50 text-orange-950",
  error: "border-rose-200 bg-rose-50 text-rose-900"
};

export default function Toast({
  toast,
  onDismiss
}: {
  toast: ToastMessage | null;
  onDismiss: (id: number) => void;
}) {
  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => onDismiss(toast.id), 4500);
    return () => window.clearTimeout(timeout);
  }, [toast, onDismiss]);

  if (!toast) return null;

  return (
    <div className="safe-area-fixed-top pointer-events-none fixed inset-x-3 top-3 z-[60] flex justify-center sm:inset-x-auto sm:right-5 sm:top-5 sm:justify-end">
      <div
        role={toast.tone === "error" ? "alert" : "status"}
        aria-live={toast.tone === "error" ? "assertive" : "polite"}
        className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl border p-4 text-sm shadow-lg ${toneStyles[toast.tone]}`}
      >
        <span aria-hidden="true" className="mt-0.5 font-bold">{toast.tone === "success" ? "✓" : toast.tone === "warning" ? "!" : "×"}</span>
        <p className="min-w-0 flex-1 break-words">{toast.text}</p>
        <button type="button" onClick={() => onDismiss(toast.id)} className="-mr-1 -mt-1 inline-flex min-h-8 min-w-8 items-center justify-center rounded-md font-semibold" aria-label="Dismiss notification">
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
}
