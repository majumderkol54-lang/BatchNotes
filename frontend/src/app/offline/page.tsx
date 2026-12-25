"use client";

import { RefreshCw, WifiOff } from "lucide-react";
import Link from "next/link";

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-12 text-fg">
      <section className="w-full max-w-md rounded-2xl border border-border bg-surface p-7 text-center shadow-sm">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-xl bg-primary-soft text-primary">
          <WifiOff className="size-6" aria-hidden="true" />
        </div>

        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-fg-subtle">
          BatchNotes · Offline
        </p>
        <h1 className="mt-2 font-display text-2xl font-bold text-fg">
          You&apos;re offline. Notes need a connection.
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">
          BatchNotes does not store PDFs or study notes offline so your library stays accurate and private. Reconnect to Wi-Fi or mobile data and try again.
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-on-primary transition-opacity hover:opacity-90"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Retry connection
          </button>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border-strong bg-surface px-5 py-2.5 text-sm font-bold text-fg transition-colors hover:bg-sunken"
          >
            Back to Home
          </Link>
        </div>
      </section>
    </main>
  );
}
