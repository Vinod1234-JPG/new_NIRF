"use client";

import React, { useEffect, useState, useCallback } from "react";

export type PortalTheme = "dark" | "light";

const THEME_STORAGE_KEY = "nirf-theme";
export const THEME_CHANGE_EVENT = "nirf-theme-change";

function readInitialTheme(): PortalTheme {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "light" || attr === "dark") return attr;
  }
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Ignore restricted storage
  }
  if (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: light)").matches
  ) {
    return "light";
  }
  return "dark";
}

export function usePortalTheme(rippleClassName?: string) {
  const [theme, setThemeState] = useState<PortalTheme>("dark");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const resolved = readInitialTheme();
    setThemeState(resolved);
    document.documentElement.setAttribute("data-theme", resolved);
    setMounted(true);

    const onThemeSync = (e: Event) => {
      const detail = (e as CustomEvent<PortalTheme>).detail;
      if (detail === "dark" || detail === "light") {
        setThemeState(detail);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && (e.newValue === "dark" || e.newValue === "light")) {
        document.documentElement.setAttribute("data-theme", e.newValue);
        setThemeState(e.newValue);
      }
    };
    window.addEventListener(THEME_CHANGE_EVENT, onThemeSync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeSync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const applyTheme = useCallback((next: PortalTheme, persist: boolean) => {
    setThemeState(next);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", next);
    }
    if (persist) {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors in restricted contexts
      }
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent<PortalTheme>(THEME_CHANGE_EVENT, { detail: next }));
    }
  }, []);

  const toggleTheme = useCallback(
    (event?: React.MouseEvent<HTMLElement>) => {
      const next: PortalTheme = theme === "dark" ? "light" : "dark";
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (reducedMotion || !event || !rippleClassName || typeof document === "undefined") {
        applyTheme(next, true);
        return;
      }

      const rect = event.currentTarget.getBoundingClientRect();
      const rip = document.createElement("div");
      rip.className = rippleClassName;
      rip.style.left = `${rect.left + rect.width / 2}px`;
      rip.style.top = `${rect.top + rect.height / 2}px`;
      rip.setAttribute("data-ripple-target", next);
      document.body.appendChild(rip);

      window.setTimeout(() => applyTheme(next, true), 330);
      rip.addEventListener("animationend", () => {
        rip.style.transition = "opacity .3s";
        rip.style.opacity = "0";
        window.setTimeout(() => rip.remove(), 320);
      });
    },
    [theme, applyTheme, rippleClassName]
  );

  return { theme, mounted, toggleTheme };
}

export type PortalIconName =
  | "crest"
  | "inst"
  | "sun"
  | "moon"
  | "menu"
  | "doc"
  | "arrow"
  | "chev"
  | "check"
  | "chart"
  | "cap"
  | "gear"
  | "star"
  | "trophy"
  | "grid"
  | "shield"
  | "dl"
  | "db"
  | "users"
  | "xl"
  | "cal"
  | "code"
  | "mail"
  | "lock"
  | "eye"
  | "eyeoff"
  | "key";

export function PortalIcon({
  name,
  className = "",
  duotoneClassName = "",
}: {
  name: PortalIconName;
  className?: string;
  duotoneClassName?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={{ flex: "none" }}
    >
      {name === "crest" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v5M12 16v5M3 12h5M16 12h5" />
        </>
      )}
      {name === "inst" && (
        <path d="M3 9l9-5 9 5M5 9v9M9 9v9M15 9v9M19 9v9M3 21h18M3 18h18" />
      )}
      {name === "sun" && (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" />
        </>
      )}
      {name === "moon" && <path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z" />}
      {name === "menu" && <path d="M4 7h16M4 12h16M4 17h16" />}
      {name === "doc" && (
        <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5M9 13h6M9 17h4" />
      )}
      {name === "arrow" && <path d="M5 12h14M13 6l6 6-6 6" />}
      {name === "chev" && <path d="M9 6l6 6-6 6" />}
      {name === "check" && <path d="M5 12.5l4.5 4.5L19 7.5" />}
      {name === "chart" && (
        <>
          <path
            className={duotoneClassName}
            d="M4 14h3v6H4zM10 10h3v10h-3zM16 6h3v14h-3z"
          />
          <path d="M4 14h3v6H4zM10 10h3v10h-3zM16 6h3v14h-3zM4 8l5-4 4 3 6-4M16 3h3v3" />
        </>
      )}
      {name === "cap" && (
        <>
          <path className={duotoneClassName} d="M2 9l10-5 10 5-10 5z" />
          <path d="M2 9l10-5 10 5-10 5zM6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5M22 9v6" />
        </>
      )}
      {name === "gear" && (
        <>
          <circle className={duotoneClassName} cx="12" cy="12" r="3" />
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
          <circle cx="12" cy="12" r="6.5" />
        </>
      )}
      {name === "star" && (
        <>
          <path
            className={duotoneClassName}
            d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"
          />
          <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
        </>
      )}
      {name === "trophy" && (
        <>
          <path className={duotoneClassName} d="M7 4h10v5a5 5 0 01-10 0z" />
          <path d="M7 4h10v5a5 5 0 01-10 0zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3M12 14v4M8 21h8M9 18h6" />
        </>
      )}
      {name === "grid" && (
        <>
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M4 9h16M4 14h16M9 4v16M15 4v16" />
        </>
      )}
      {name === "shield" && (
        <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5" />
      )}
      {name === "dl" && (
        <path d="M12 4v11M7 11l5 5 5-5M4 20h16" />
      )}
      {name === "db" && (
        <>
          <ellipse cx="12" cy="6" rx="8" ry="3" />
          <path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
        </>
      )}
      {name === "users" && (
        <>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 010 7M18 14.3c2.2.6 3.5 2.4 3.5 5.7" />
        </>
      )}
      {name === "xl" && (
        <>
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="M9 9l6 6M15 9l-6 6" />
        </>
      )}
      {name === "cal" && (
        <>
          <rect x="4" y="5" width="16" height="16" rx="2" />
          <path d="M4 10h16M8 3v4M16 3v4M9 15l2 2 4-4" />
        </>
      )}
      {name === "code" && <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 5l-4 14" />}
      {name === "mail" && (
        <>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 7l9 6 9-6" />
        </>
      )}
      {name === "lock" && (
        <>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 018 0v3" />
        </>
      )}
      {name === "eye" && (
        <>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
      {name === "eyeoff" && (
        <>
          <path d="M3 3l18 18M10.6 6.1A9.5 9.5 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3 3.8M6.5 7.5C3.8 9.3 2 12 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 004.2 4.2" />
        </>
      )}
      {name === "key" && (
        <path d="M15.5 7.5a4.5 4.5 0 11-6.36 6.36L3 20v-3h3v-3h2.64a4.5 4.5 0 016.86-6.5z" />
      )}
    </svg>
  );
}
