import type { Metadata } from "next";
import "./globals.css";
import "@/components/landing/fonts-latin-ext.css";
import { PlatformProvider } from "@/context/platform-context";
import { PlatformShell } from "@/components/layout/platform-shell";
import {
  playfairDisplay,
  cormorantGaramond,
  interSans,
  jetbrainsMono,
} from "@/components/landing/fonts";

export const metadata: Metadata = {
  title: "NIRF Engineering Data Visualization & Management Portal - MIT Mysore",
  description:
    "Institutional NIRF Accreditation, Analytics & Data Management Platform — Maharaja Institute of Technology Mysore",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("nirf-theme");if(t!=="dark"&&t!=="light"){t=window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";}document.documentElement.setAttribute("data-theme",t);}catch(e){try{document.documentElement.setAttribute("data-theme",window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark");}catch(_){document.documentElement.setAttribute("data-theme","dark");}}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      data-palette="forest"
      suppressHydrationWarning
      className={`${interSans.variable} ${playfairDisplay.variable} ${cormorantGaramond.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-canvas text-text-primary antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <PlatformProvider>
          <PlatformShell>{children}</PlatformShell>
        </PlatformProvider>
      </body>
    </html>
  );
}
