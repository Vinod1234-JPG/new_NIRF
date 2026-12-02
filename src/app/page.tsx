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
  type PortalIconName,
} from "@/components/landing/portal-theme";

const MODS: Array<{ icon: PortalIconName; code: string; name: string }> = [
  { icon: "chart", code: "TLR", name: "Teaching, Learning & Resources" },
  { icon: "cap", code: "RP", name: "Research & Professional Practice" },
  { icon: "gear", code: "GO", name: "Graduation Outcomes" },
  { icon: "star", code: "OI", name: "Outreach & Inclusivity" },
  { icon: "trophy", code: "PR", name: "Perception" },
];

const FLOW: Array<{ icon: PortalIconName; label: string }> = [
  { icon: "grid", label: "Import Excel" },
  { icon: "shield", label: "Validate Records" },
  { icon: "chart", label: "Review Analytics" },
  { icon: "dl", label: "Export Template" },
];

const CHIPS: Array<{ icon: PortalIconName; label: string }> = [
  { icon: "db", label: "Data Management" },
  { icon: "chart", label: "Analytics" },
  { icon: "shield", label: "Audit Tracking" },
  { icon: "users", label: "Role-Based Access" },
  { icon: "xl", label: "Excel Integration" },
];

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
  const [activeSection, setActiveSection] = useState<"home" | "framework" | "workflow">("home");
  const [frameworkVisible, setFrameworkVisible] = useState(false);
  const [workflowVisible, setWorkflowVisible] = useState(false);
  const [prePaused, setPrePaused] = useState(true);
  const [showSplash, setShowSplash] = useState(true);

  const heroRef = useRef<HTMLElement>(null);
  const heroImgRef = useRef<HTMLDivElement>(null);
  const progRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);
  const frameworkRef = useRef<HTMLElement>(null);
  const workflowRef = useRef<HTMLElement>(null);

  // Opening splash (~0.8s, skipped immediately under prefers-reduced-motion)
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setPrePaused(false);
      setShowSplash(false);
      setFrameworkVisible(true);
      setWorkflowVisible(true);
      return;
    }
    const t1 = window.setTimeout(() => setPrePaused(false), 750);
    const t2 = window.setTimeout(() => setShowSplash(false), 1350);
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

  // Scroll-triggered section reveals
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setFrameworkVisible(true);
      setWorkflowVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (entry.target.id === "framework") setFrameworkVisible(true);
          if (entry.target.id === "workflow") setWorkflowVisible(true);
          io.unobserve(entry.target);
        }
      },
      { threshold: 0.15 }
    );
    if (frameworkRef.current) io.observe(frameworkRef.current);
    if (workflowRef.current) io.observe(workflowRef.current);
    return () => io.disconnect();
  }, []);

  // Scroll progress bar, parallax, and scroll-spy throttled via rAF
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

      let current: "home" | "framework" | "workflow" = "home";
      const candidates: Array<{ id: "home" | "framework" | "workflow"; el: HTMLElement | null }> = [
        { id: "home", el: heroRef.current },
        { id: "framework", el: frameworkRef.current },
        { id: "workflow", el: workflowRef.current },
      ];
      for (const item of candidates) {
        if (item.el && item.el.getBoundingClientRect().top < window.innerHeight * 0.4) {
          current = item.id;
        }
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 6) {
        current = "workflow";
      }
      setActiveSection(current);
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

  // Module card 3D tilt (up to 10deg) + radial light spot
  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const card = e.currentTarget;
    const rect = card.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / rect.width - 0.5;
    const yRatio = (e.clientY - rect.top) / rect.height - 0.5;
    card.style.transform = `perspective(600px) rotateX(${-yRatio * 10}deg) rotateY(${xRatio * 10}deg) translateY(-4px)`;
    card.style.setProperty("--cx", `${e.clientX - rect.left}px`);
    card.style.setProperty("--cy", `${e.clientY - rect.top}px`);
  };

  const handleCardPointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.style.transform = "";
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
              unoptimized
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
                unoptimized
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
              aria-current={activeSection === "home" ? "page" : undefined}
              onClick={handleNavClick}
            >
              Home
            </a>
            <a href="#about" onClick={handleNavClick}>
              About
            </a>
            <a
              href="#framework"
              aria-current={activeSection === "framework" ? "page" : undefined}
              onClick={handleNavClick}
            >
              NIRF Framework
            </a>
            <a
              href="#workflow"
              aria-current={activeSection === "workflow" ? "page" : undefined}
              onClick={handleNavClick}
            >
              Workflow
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
            <span className={styles.cue} aria-hidden="true" />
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
                <a
                  href="#framework"
                  className={cn(styles.btn, styles.out)}
                  onPointerMove={handleCtaPointerMove}
                  onPointerLeave={handleCtaPointerLeave}
                >
                  <PortalIcon name="doc" />
                  <span>Explore Framework</span>
                </a>
              </div>
            </div>
          </section>

          <section
            ref={frameworkRef}
            className={cn(styles.sec, styles.fade, frameworkVisible && styles.fadeIn)}
            id="framework"
            aria-labelledby="mh"
          >
            <div className={styles.lab}>
              <h2 id="mh">NIRF Modules</h2>
            </div>
            <div className={styles.mods}>
              {MODS.map((mod, idx) => (
                <div
                  key={mod.code}
                  className={styles.card}
                  style={{ "--i": idx } as React.CSSProperties}
                  onPointerMove={handleCardPointerMove}
                  onPointerLeave={handleCardPointerLeave}
                >
                  <PortalIcon
                    name={mod.icon}
                    duotoneClassName={styles.duotone}
                  />
                  <b>{mod.code}</b>
                  <p>{mod.name}</p>
                </div>
              ))}
            </div>
          </section>

          <section
            ref={workflowRef}
            className={cn(styles.sec, styles.fade, workflowVisible && styles.fadeIn)}
            id="workflow"
            aria-labelledby="wh"
          >
            <div className={styles.lab}>
              <h2 id="wh">Four-Step Workflow</h2>
            </div>
            <div className={cn(styles.flow, workflowVisible && styles.flowGo)}>
              {FLOW.map((step, idx) => (
                <React.Fragment key={step.label}>
                  <div
                    className={styles.step}
                    style={{ "--n": idx } as React.CSSProperties}
                  >
                    <div className={styles.node}>
                      <PortalIcon name={step.icon} />
                      <b>{idx + 1}</b>
                    </div>
                    <span>{step.label}</span>
                  </div>
                  {idx < FLOW.length - 1 && (
                    <span className={styles.arr} aria-hidden="true">
                      <PortalIcon name="arrow" />
                    </span>
                  )}
                </React.Fragment>
              ))}
            </div>
          </section>
        </main>

        <footer className={styles.fs}>
          <div className={styles.chips}>
            {CHIPS.map((chip) => (
              <span key={chip.label}>
                <PortalIcon name={chip.icon} />
                {chip.label}
              </span>
            ))}
          </div>
          <div className={styles.wedge}>
            <b>QUALITY · EXCELLENCE · TRANSPARENCY</b>
          </div>
        </footer>
      </div>
    </div>
  );
}
