import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/AuthContext";
import { MotionRoot } from "@/components/MotionRoot";
import { ToastProvider } from "@/components/ToastProvider";
import "@fontsource-variable/rethink-sans/wght.css";
import "@fontsource-variable/figtree/wght.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/latin-600.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "BatchNotes — CSE 1–5 Academic Hub",
  description: "Collaborative study notes across CSE sections 1–5, structured and verified by AI.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-bg text-fg font-sans antialiased">
        <MotionRoot>
          <AuthProvider>
            <ToastProvider>{children}</ToastProvider>
          </AuthProvider>
        </MotionRoot>
      </body>
    </html>
  );
}
