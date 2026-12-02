"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/utils";
import styles from "@/components/landing/nirf-portal.module.css";
import {
  playfairDisplay,
  cormorantGaramond,
  interSans,
} from "@/components/landing/fonts";
import {
  usePortalTheme,
  PortalIcon,
} from "@/components/landing/portal-theme";

const PARTICLES = [
  { size: 4, x: "8%", dur: "11s", delay: "-2s", dx: "18px" },
  { size: 6, x: "16%", dur: "14s", delay: "-7s", dx: "-24px" },
  { size: 3, x: "23%", dur: "10s", delay: "-4s", dx: "12px" },
  { size: 5, x: "31%", dur: "16s", delay: "-9s", dx: "-16px" },
  { size: 4, x: "39%", dur: "12s", delay: "-1s", dx: "28px" },
  { size: 7, x: "47%", dur: "15s", delay: "-6s", dx: "-30px" },
  { size: 3, x: "55%", dur: "9s", delay: "-3s", dx: "14px" },
  { size: 5, x: "63%", dur: "13s", delay: "-8s", dx: "-20px" },
  { size: 4, x: "71%", dur: "17s", delay: "-11s", dx: "22px" },
  { size: 6, x: "79%", dur: "12s", delay: "-5s", dx: "-14px" },
  { size: 4, x: "87%", dur: "14s", delay: "-10s", dx: "19px" },
  { size: 5, x: "94%", dur: "11s", delay: "-2s", dx: "-26px" },
];

export default function HomePage() {
  const { theme, toggleTheme } = usePortalTheme(styles.rip);
  const [menuOpen, setMenuOpen] = useState(false);
  const [prePaused, setPrePaused] = useState(true);
  const [showSplash, setShowSplash] = useState(true);

  const heroRef = useRef<HTMLElement>(null);
  const heroImgRef = useRef<HTMLDivElement>(null);
  const progRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);

  // Opening splash (~0.8s, skipped immediately under prefers-reduced-motion)
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setPrePaused(false);
      setShowSplash(false);
      return;
    }
    const t1 = window.setTimeout(() => setPrePaused(false), 250);
    const t2 = window.setTimeout(() => setShowSplash(false), 600);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  // Close mobile drawer on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Scroll progress bar & parallax throttled via rAF
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;

    const updateOnScroll = () => {
      rafId = 0;
      const y = window.scrollY;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (progRef.current) {
        const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, y / maxScroll)) : 0;
        progRef.current.style.transform = `scaleX(${ratio})`;
      }
      if (!reduced && heroImgRef.current && y < 900) {
        heroImgRef.current.style.setProperty("--py", `${y * 0.12}px`);
      }
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateOnScroll);
      }
    };

    updateOnScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Hero cursor spotlight (rAF-throttled)
  const spotRafRef = useRef(0);
  const handleHeroPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (spotRafRef.current) return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    spotRafRef.current = window.requestAnimationFrame(() => {
      spotRafRef.current = 0;
      const heroEl = heroRef.current;
      const spotEl = spotRef.current;
      if (!heroEl || !spotEl) return;
      const rect = heroEl.getBoundingClientRect();
      spotEl.style.transform = `translate3d(${clientX - rect.left}px, ${clientY - rect.top}px, 0)`;
    });
  };

  // Magnetic CTA hover
  const handleCtaPointerMove = (e: React.PointerEvent<HTMLAnchorElement>) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const btn = e.currentTarget;
    const rect = btn.getBoundingClientRect();
    const tx = (e.clientX - rect.left - rect.width / 2) * 0.18;
    const ty = (e.clientY - rect.top - rect.height / 2) * 0.3;
    btn.style.transform = `translate(${tx}px, ${ty}px)`;
  };

  const handleCtaPointerLeave = (e: React.PointerEvent<HTMLAnchorElement>) => {
    e.currentTarget.style.transform = "";
  };

  const handleNavClick = () => {
    setMenuOpen(false);
  };

  return (
    <div
      data-theme={theme}
      className={cn(
        styles.portalRoot,
        prePaused && styles.prePause,
        playfairDisplay.variable,
        cormorantGaramond.variable,
        interSans.variable
      )}
    >
      <div className={styles.prog} ref={progRef} aria-hidden="true" />

      {showSplash && (
        <div className={styles.splash} aria-hidden="true">
          <span className={styles.emblem}>
            <Image
              src="/images/mit-logo.png"
              alt=""
              width={84}
              height={84}
            />
          </span>
          <i className={styles.splashBar} />
        </div>
      )}

      <div className={styles.bgfx} aria-hidden="true" />

      <div className={styles.shell}>
        <header className={styles.nav}>
          <a
            className={styles.brand}
            href="#home"
            aria-label="Maharaja Institute of Technology Mysore, home"
          >
            <span className={styles.emblem}>
              <Image
                src="/images/mit-logo.png"
                alt="Maharaja Institute of Technology Mysore logo"
                width={48}
                height={48}
                priority
              />
            </span>
            <span className={styles.bname}>
              Maharaja Institute
              <br />
              of Technology Mysore
            </span>
          </a>

          <span className={styles.vdiv} aria-hidden="true" />

          <nav
            id="primary-nav"
            className={cn(styles.links, menuOpen && styles.linksOpen)}
            aria-label="Primary"
          >
            <a
              href="#home"
              aria-current="page"
              onClick={handleNavClick}
            >
              Home
            </a>
            <a href="#about" onClick={handleNavClick}>
              About
            </a>
            <Link href="/auth/login" onClick={handleNavClick}>
              Access Portal
            </Link>
          </nav>

          <div className={styles.right}>
            <button
              type="button"
              className={styles.ib}
              aria-pressed={theme === "dark"}
              aria-label={
                theme === "dark"
                  ? "Dark theme on, switch to light"
                  : "Light theme on, switch to dark"
              }
              onClick={toggleTheme}
            >
              <PortalIcon name={theme === "dark" ? "moon" : "sun"} />
            </button>
            <span className={cn(styles.ib, styles.ibInst)} aria-hidden="true">
              <PortalIcon name="inst" />
            </span>
            <button
              type="button"
              className={cn(styles.ib, styles.burger)}
              aria-expanded={menuOpen}
              aria-controls="primary-nav"
              aria-label="Menu"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <PortalIcon name="menu" />
            </button>
          </div>
        </header>

        <main id="main-content">
          <section
            ref={heroRef}
            className={styles.hero}
            id="home"
            onPointerMove={handleHeroPointerMove}
          >
            <div ref={heroImgRef} className={styles.heroImg} aria-hidden="true">
              <div className={styles.heroImgInner} />
            </div>

            {PARTICLES.map((p, idx) => (
              <span
                key={idx}
                className={styles.ptc}
                aria-hidden="true"
                style={
                  {
                    "--s": `${p.size}px`,
                    "--x": p.x,
                    "--d": p.dur,
                    "--dl": p.delay,
                    "--dx": p.dx,
                  } as React.CSSProperties
                }
              />
            ))}

            <div ref={spotRef} className={styles.spot} aria-hidden="true" />
            <div className={styles.scrim} aria-hidden="true" />
            <div className={cn(styles.streak, styles.s1)} aria-hidden="true" />
            <div className={cn(styles.streak, styles.s2)} aria-hidden="true" />

            <div className={cn(styles.htxt, styles.stg)}>
              <div>
                <span className={styles.pill}>
                  <span className={styles.dot} aria-hidden="true" />
                  NIRF Engineering Data Portal
                </span>
              </div>

              <h1 className={styles.hl}>
                <span className={styles.hlLine}>NIRF DATA,</span>
                <span className={styles.hlLine}>GOVERNED WITH</span>
                <span className={styles.hlLine}>
                  <em className={styles.precision}>
                    <span>PRECISION</span>
                    <span className={styles.precisionSheen} aria-hidden="true">
                      PRECISION
                    </span>
                  </em>
                </span>
              </h1>

              <p className={styles.sub} id="about">
                A centralized platform for institutional data management, validation,
                analysis and reporting under NIRF framework.
              </p>

              <div className={styles.ctas}>
                <Link
                  href="/auth/login"
                  className={cn(styles.btn, styles.fill)}
                  onPointerMove={handleCtaPointerMove}
                  onPointerLeave={handleCtaPointerLeave}
                >
                  <span>Enter Portal</span>
                  <PortalIcon name="arrow" />
                </Link>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
