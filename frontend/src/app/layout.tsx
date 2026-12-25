import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/AuthContext";
import { MotionRoot } from "@/components/MotionRoot";
import { ServiceWorkerRegistrar } from "@/components/ServiceWorkerRegistrar";
import { ToastProvider } from "@/components/ToastProvider";
import { API_ORIGIN } from "@/lib/api";
import "./globals.css";

// Fonts are self-hosted (latin subset, variable weights) so the build never
// depends on reaching the Google Fonts API.
const rethinkSans = localFont({
  src: "./fonts/RethinkSans-Variable.woff2",
  weight: "400 800",
  display: "swap",
  variable: "--font-rethink",
});

const figtree = localFont({
  src: "./fonts/Figtree-Variable.woff2",
  weight: "300 900",
  display: "swap",
  variable: "--font-figtree",
});

const jetbrains = localFont({
  src: "./fonts/JetBrainsMono-Variable.woff2",
  weight: "100 800",
  display: "swap",
  variable: "--font-jetbrains",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1b4378" },
    { media: "(prefers-color-scheme: dark)", color: "#071923" },
  ],
};

export const metadata: Metadata = {
  title: "BatchNotes — CSE 1–5 Academic Hub",
  description: "Collaborative study notes across CSE sections 1–5, structured and verified by AI.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "BatchNotes",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon.svg",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${rethinkSans.variable} ${figtree.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <head>
        {API_ORIGIN && <link rel="preconnect" href={API_ORIGIN} crossOrigin="anonymous" />}
      </head>
      <body className="min-h-screen bg-bg text-fg font-sans antialiased">
        <MotionRoot>
          <AuthProvider>
            <ToastProvider>
              {children}
              <ServiceWorkerRegistrar />
            </ToastProvider>
          </AuthProvider>
        </MotionRoot>
      </body>
    </html>
  );
}
