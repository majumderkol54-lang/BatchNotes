"use client";

import { RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || "202612251023";

export function ServiceWorkerRegistrar() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    let refreshing = false;
    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    let activeRegistration: ServiceWorkerRegistration | null = null;
    const registerSw = async () => {
      try {
        const reg = await navigator.serviceWorker.register(
          `/sw.js?v=${encodeURIComponent(BUILD_ID)}`,
          { scope: "/" },
        );
        activeRegistration = reg;

        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
          setDismissed(false);
        }

        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              setWaitingWorker(installing);
              setDismissed(false);
            }
          });
        });
      } catch {
        // Non-blocking: app continues working normally without SW.
      }
    };

    if (document.readyState === "complete") {
      void registerSw();
    } else {
      window.addEventListener("load", registerSw, { once: true });
    }

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      window.removeEventListener("load", registerSw);
      void activeRegistration;
    };
  }, []);

  if (!waitingWorker || dismissed) return null;

  const handleReload = () => {
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-border-strong bg-raised px-4 py-3 text-sm text-fg shadow-lg"
    >
      <span className="flex-1 font-medium">Update available, reload</span>
      <button
        type="button"
        onClick={handleReload}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-on-primary transition-opacity hover:opacity-90"
      >
        <RefreshCw className="size-3.5" aria-hidden="true" />
        Reload
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss update notification"
        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-sunken hover:text-fg"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
