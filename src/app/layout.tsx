import type { Metadata, Viewport } from "next";
import Script from "next/script";
import ServiceWorkerRegistration from "@/components/ServiceWorkerRegistration";
import "./globals.css";

export const metadata: Metadata = {
  title: "Secret Vault",
  description: "A local-first encrypted secret vault.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Secret Vault",
    statusBarStyle: "black-translucent"
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#171b2e"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <Script id="theme-init" strategy="beforeInteractive">
          {`try { if (localStorage.getItem("secret-vault-theme") === "dark") document.documentElement.classList.add("dark"); } catch {}`}
        </Script>
      </head>
      <body>
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
