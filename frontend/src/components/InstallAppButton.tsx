"use client";

import { Download, PlusSquare, Share, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_STORAGE_KEY = "batchnotes_pwa_install_dismissed_at";
const DISMISS_TTL_MS = 14 * 24 * 60 * 60 * 1000;

let sharedPromptEvent: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();
let globalListenersAttached = false;

function ensureGlobalInstallListeners(): void {
  if (typeof window === "undefined" || globalListenersAttached) return;
  globalListenersAttached = true;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    sharedPromptEvent = event as BeforeInstallPromptEvent;
    promptListeners.forEach((cb) => cb());
  });

  window.addEventListener("appinstalled", () => {
    sharedPromptEvent = null;
    promptListeners.forEach((cb) => cb());
  });
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function isIosSafariBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return !isOtherBrowser && /Safari/.test(ua);
}

function isDismissedRecently(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    if (Date.now() - ts < DISMISS_TTL_MS) return true;
    window.localStorage.removeItem(DISMISS_STORAGE_KEY);
    return false;
  } catch {
    return false;
  }
}

function recordDismissal(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
  promptListeners.forEach((cb) => cb());
}

interface InstallAppButtonProps {
  className?: string;
  fullWidth?: boolean;
  label?: string;
}

export function InstallAppButton({
  className,
  fullWidth = false,
  label = "Install app",
}: InstallAppButtonProps) {
  const [canPrompt, setCanPrompt] = useState(false);
  const [iosSafari, setIosSafari] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [iosModalOpen, setIosModalOpen] = useState(false);

  useEffect(() => {
    ensureGlobalInstallListeners();

    const sync = () => {
      if (isStandaloneMode() || isDismissedRecently()) {
        setHidden(true);
        return;
      }
      setCanPrompt(Boolean(sharedPromptEvent));
      setIosSafari(isIosSafariBrowser());
      setHidden(false);
    };

    sync();
    promptListeners.add(sync);

    const mediaQuery = window.matchMedia("(display-mode: standalone)");
    const onDisplayChange = () => sync();
    mediaQuery.addEventListener("change", onDisplayChange);

    const onAppInstalled = () => {
      setHidden(true);
      setIosModalOpen(false);
    };
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      promptListeners.delete(sync);
      mediaQuery.removeEventListener("change", onDisplayChange);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  useEffect(() => {
    if (!iosModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIosModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [iosModalOpen]);

  if (hidden || (!canPrompt && !iosSafari)) {
    return null;
  }

  const handleClick = async () => {
    if (sharedPromptEvent) {
      const promptEvt = sharedPromptEvent;
      sharedPromptEvent = null;
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      if (choice.outcome === "dismissed") {
        recordDismissal();
      } else {
        setHidden(true);
      }
      promptListeners.forEach((cb) => cb());
      return;
    }

    if (iosSafari) {
      setIosModalOpen(true);
    }
  };

  const handleIosDismiss = () => {
    recordDismissal();
    setIosModalOpen(false);
    setHidden(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={cn(
          "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface px-4 py-2 text-xs font-bold whitespace-nowrap text-fg transition-colors hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
          fullWidth && "w-full",
          className,
        )}
      >
        <Download className="size-4 text-primary" aria-hidden="true" />
        <span>{label}</span>
      </button>

      {iosModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          onClick={() => setIosModalOpen(false)}
          className="fixed inset-0 z-[70] flex items-end justify-center bg-backdrop p-4 backdrop-blur-[2px] sm:items-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-border-strong bg-raised p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="ios-install-title" className="font-display text-lg font-bold text-fg">
                  Install BatchNotes
                </h2>
                <p className="mt-1 text-xs text-fg-muted">
                  Add BatchNotes to your iPhone or iPad Home Screen for full-screen access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIosModalOpen(false)}
                aria-label="Close install instructions"
                className="grid min-h-11 min-w-11 place-items-center rounded-lg text-fg-muted hover:bg-sunken hover:text-fg"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <ol className="mt-4 space-y-3 text-sm text-fg">
              <li className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5">
                <Share className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5">
                <PlusSquare className="size-4 shrink-0 text-accent" aria-hidden="true" />
                <span>
                  2. Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </li>
            </ol>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={handleIosDismiss}
                className="min-h-11 rounded-lg border border-border bg-surface px-4 py-2 text-xs font-medium text-fg-muted hover:bg-sunken hover:text-fg"
              >
                Don&apos;t show for 14 days
              </button>
              <button
                type="button"
                onClick={() => setIosModalOpen(false)}
                className="min-h-11 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary hover:opacity-90"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
