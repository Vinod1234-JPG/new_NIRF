"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { usePlatform } from "@/context/platform-context";
import { sanitizeNextRedirectPath } from "@/lib/rbac";
import { UserRole } from "@/types/auth";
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

interface RoleOption {
  role: UserRole;
  label: string;
  icon: PortalIconName;
  dashboardPath: string;
}

const ROLES: RoleOption[] = [
  {
    role: "super_admin",
    label: "Super Admin",
    icon: "shield",
    dashboardPath: "/super-admin",
  },
  {
    role: "dean",
    label: "Dean Quality",
    icon: "star",
    dashboardPath: "/dean",
  },
  {
    role: "department_admin",
    label: "Department HOD",
    icon: "users",
    dashboardPath: "/department-admin",
  },
  {
    role: "coordinator",
    label: "NIRF Coordinator",
    icon: "cal",
    dashboardPath: "/coordinator",
  },
  {
    role: "faculty",
    label: "Faculty",
    icon: "doc",
    dashboardPath: "/faculty",
  },
];

export default function InstitutionalAccessPage() {
  const router = useRouter();
  const { backendConfigured, refreshWorkspace } = usePlatform();
  const { theme, toggleTheme } = usePortalTheme(styles.rip);

  const [step, setStep] = useState<"role" | "credentials">("role");
  const [selectedRoleIndex, setSelectedRoleIndex] = useState<number>(-1);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [roleError, setRoleError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [shakeTrigger, setShakeTrigger] = useState(0);

  // Invite/recovery activation & MFA states (preserving existing RoleLoginCard capabilities)
  const [activateMode, setActivateMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");

  const [toastMsg, setToastMsg] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const roleRefs = useRef<Array<HTMLDivElement | null>>([]);
  const signBtnRef = useRef<HTMLButtonElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Move focus to page heading on route entry (without visible box)
  useEffect(() => {
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  // Pre-select role and advance to Step 2 if ?role= is passed in query params
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const roleParam = params.get("role");
    if (roleParam) {
      const idx = ROLES.findIndex((r) => r.role === roleParam);
      if (idx >= 0) {
        setSelectedRoleIndex(idx);
        setStep("credentials");
      }
    }
  }, []);

  // Focus email input when transitioning to Step 2
  useEffect(() => {
    if (step === "credentials" && !activateMode && !mfaFactorId) {
      const id = window.setTimeout(() => {
        emailInputRef.current?.focus({ preventScroll: true });
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [step, activateMode, mfaFactorId]);

  // Handle Supabase invite / recovery links
  useEffect(() => {
    if (!backendConfigured || typeof window === "undefined") return;
    const hash = window.location.hash.replace(/^#/, "");
    const search = window.location.search.replace(/^\?/, "");
    const hashParams = new URLSearchParams(hash);
    const queryParams = new URLSearchParams(search);

    const accessToken = hashParams.get("access_token");
    const refreshToken = hashParams.get("refresh_token");
    const linkType = hashParams.get("type") || queryParams.get("type");
    const tokenHash = queryParams.get("token_hash");
    const authCode = queryParams.get("code");

    const supabase = createClient();

    const activateFromLink = async () => {
      if (accessToken && refreshToken) {
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (!sessErr && (linkType === "invite" || linkType === "recovery")) {
          setActivateMode(true);
          setInfoMessage(
            "Invitation verified. Choose a password to activate your account."
          );
          window.history.replaceState(null, "", window.location.pathname);
        } else if (sessErr) {
          setServerError(sessErr.message);
        }
      } else if (
        tokenHash &&
        (linkType === "invite" || linkType === "recovery")
      ) {
        const { error: otpErr } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: linkType,
        });
        if (!otpErr) {
          setActivateMode(true);
          setInfoMessage(
            "Invitation verified. Choose a password to activate your account."
          );
          window.history.replaceState(null, "", window.location.pathname);
        } else {
          setServerError(otpErr.message);
        }
      } else if (authCode) {
        const { error: codeErr } =
          await supabase.auth.exchangeCodeForSession(authCode);
        if (!codeErr) {
          setActivateMode(true);
          setInfoMessage(
            "Invitation verified. Choose a password to activate your account."
          );
          window.history.replaceState(null, "", window.location.pathname);
        } else {
          setServerError(codeErr.message);
        }
      }
    };

    void activateFromLink();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setActivateMode(true);
        setInfoMessage("Choose a new password for your institutional account.");
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [backendConfigured]);

  const showToast = (message: string) => {
    setToastMsg(message);
    setToastVisible(true);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
    }, 2800);
  };

  const launchConfetti = () => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !signBtnRef.current
    ) {
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.className = styles.cfCanvas;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      return;
    }
    const cs = window.getComputedStyle(document.documentElement);
    const cols = [
      cs.getPropertyValue("--accent").trim() || "currentColor",
      cs.getPropertyValue("--gold").trim() || "currentColor",
      cs.getPropertyValue("--text").trim() || "currentColor",
      cs.getPropertyValue("--accent-text").trim() || "currentColor",
    ];
    const rect = signBtnRef.current.getBoundingClientRect();
    const ps = Array.from({ length: 70 }, () => ({
      x: rect.left + rect.width / 2,
      y: rect.top,
      vx: (Math.random() - 0.5) * 14,
      vy: -Math.random() * 12 - 4,
      s: 4 + Math.random() * 5,
      c: cols[Math.floor(Math.random() * cols.length)],
      r: Math.random() * 6,
      vr: (Math.random() - 0.5) * 0.4,
    }));
    let frame = 0;
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of ps) {
        p.vy += 0.35;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.99;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (++frame < 55) {
        window.requestAnimationFrame(tick);
      } else {
        canvas.remove();
      }
    };
    window.requestAnimationFrame(tick);
  };

  const triggerShake = () => {
    setShakeTrigger((prev) => prev + 1);
  };

  const selectRole = (idx: number, advance = false) => {
    setSelectedRoleIndex(idx);
    setRoleError("");
    setServerError(null);
    if (advance) {
      setStep("credentials");
    }
  };

  const handleContinueToCredentials = () => {
    if (selectedRoleIndex < 0) {
      setRoleError("Please select a role.");
      triggerShake();
      return;
    }
    setRoleError("");
    setServerError(null);
    setStep("credentials");
  };

  const handleChangeRole = () => {
    setStep("role");
    setEmailError("");
    setPasswordError("");
    setServerError(null);
    setInfoMessage(null);
  };

  const handleRoleKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    idx: number
  ) => {
    const key = e.key;
    let next: number | null = null;
    if (key === "ArrowDown" || key === "ArrowRight") {
      next = (idx + 1) % ROLES.length;
    } else if (key === "ArrowUp" || key === "ArrowLeft") {
      next = (idx + ROLES.length - 1) % ROLES.length;
    } else if (key === " " || key === "Enter") {
      e.preventDefault();
      selectRole(idx, true);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      selectRole(next, false);
      roleRefs.current[next]?.focus();
    }
  };

  const verifyServerMembershipAndRedirect = async (roleOption: RoleOption) => {
    const res = await fetch("/api/portal?action=session", {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json();

    if (!data.backendConfigured) {
      throw new Error(
        data.error ||
          "Supabase authentication backend is not yet configured in environment settings."
      );
    }

    if (!data.membership) {
      throw new Error(
        data.error ||
          "Signed in, but no active institutional role membership was verified for your account."
      );
    }

    if (data.membership.role !== roleOption.role) {
      const supabase = createClient();
      await supabase.auth.signOut();
      throw new Error(
        `Access denied for ${roleOption.label}: your account is assigned to “${String(
          data.membership.role
        ).replace("_", " ")}”. Select your assigned role to sign in.`
      );
    }

    await refreshWorkspace();
    launchConfetti();
    const rawNext =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("next")
        : null;
    const safeNext = sanitizeNextRedirectPath(rawNext, roleOption.role);
    router.push(safeNext || roleOption.dashboardPath);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setInfoMessage(null);

    let valid = true;
    if (selectedRoleIndex < 0) {
      setRoleError("Please select a role.");
      setStep("role");
      valid = false;
    } else {
      setRoleError("");
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setEmailError("Enter your email address.");
      valid = false;
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailError("Enter a valid email address.");
      valid = false;
    } else {
      setEmailError("");
    }

    if (!password) {
      setPasswordError("Enter your password.");
      valid = false;
    } else {
      setPasswordError("");
    }

    if (!valid) {
      triggerShake();
      return;
    }

    const chosenRole = ROLES[selectedRoleIndex];
    setLoading(true);

    if (!backendConfigured) {
      window.setTimeout(() => {
        setLoading(false);
        showToast("Demo mode: no real authentication");
        launchConfetti();
      }, 1000);
      return;
    }

    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (signInError) {
        throw new Error(signInError.message);
      }

      const { data: aal } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (
        chosenRole.role !== "coordinator" &&
        chosenRole.role !== "faculty" &&
        aal?.nextLevel === "aal2" &&
        aal?.currentLevel !== "aal2"
      ) {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const totp = factors?.totp?.[0];
        if (!totp) {
          throw new Error(
            "Multi-factor authentication (TOTP) must be enrolled for privileged institutional access."
          );
        }
        setMfaFactorId(totp.id);
        setLoading(false);
        return;
      }

      await verifyServerMembershipAndRedirect(chosenRole);
    } catch (err) {
      setServerError(
        err instanceof Error
          ? err.message
          : "Authentication failed. Verify your institutional credentials."
      );
      triggerShake();
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaFactorId || !mfaCode.trim() || selectedRoleIndex < 0) return;
    setServerError(null);
    setLoading(true);
    try {
      const supabase = createClient();
      const { data: challenge, error: chErr } =
        await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
      if (chErr || !challenge) {
        throw new Error(chErr?.message || "MFA challenge failed.");
      }
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId,
        challengeId: challenge.id,
        code: mfaCode.trim(),
      });
      if (verErr) throw new Error(verErr.message);

      await verifyServerMembershipAndRedirect(ROLES[selectedRoleIndex]);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Invalid verification code."
      );
      triggerShake();
    } finally {
      setLoading(false);
    }
  };

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    if (newPassword.length < 8) {
      setServerError("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setServerError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updErr) throw new Error(updErr.message);
      setActivateMode(false);
      const res = await fetch("/api/portal?action=session", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      const data = await res.json();
      if (data.membership?.role) {
        const matched = ROLES.find((r) => r.role === data.membership.role);
        await refreshWorkspace();
        launchConfetti();
        router.push(matched ? matched.dashboardPath : "/");
      } else {
        setInfoMessage("Password updated. Select your role and sign in.");
      }
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Failed to set password."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (
    e: React.MouseEvent<HTMLAnchorElement>
  ) => {
    e.preventDefault();
    setServerError(null);
    setInfoMessage(null);

    if (!backendConfigured) {
      showToast("Demo mode");
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailError(
        "Enter your institutional email address first to receive a reset link."
      );
      return;
    }
    setEmailError("");

    const supabase = createClient();
    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
      trimmedEmail,
      { redirectTo: `${window.location.origin}/auth/login` }
    );
    if (resetErr) {
      if (/rate limit|429/i.test(resetErr.message)) {
        setServerError(
          "Supabase email rate limit reached. Ask your Super Admin or Department HOD to set your password or generate a recovery link in their portal."
        );
      } else {
        setServerError(resetErr.message);
      }
    } else {
      setInfoMessage(
        "If this institutional account exists, a reset email has been dispatched."
      );
      showToast("Password reset link dispatched");
    }
  };

  const activeRole = selectedRoleIndex >= 0 ? ROLES[selectedRoleIndex] : null;

  return (
    <div
      data-theme={theme}
      className={cn(
        styles.portalRoot,
        playfairDisplay.variable,
        cormorantGaramond.variable,
        interSans.variable
      )}
    >
      <div className={styles.bgfx} aria-hidden="true" />

      <main id="main-content" className={styles.accessShell}>
        <div className={styles.accWrap}>
          <div className={styles.acc}>
            {/* Left Photo Panel — Always Dark, visible on desktop and compact banner on mobile */}
            <div className={styles.lp}>
              <i className={styles.lpi} aria-hidden="true" />
              <span className={styles.diag} aria-hidden="true" />

              <div className={styles.lpContent}>
                <span
                  className={styles.emblem}
                  style={{ width: 64, height: 64, margin: "0 auto" }}
                >
                  <Image
                    src="/images/mit-logo.png"
                    alt="Maharaja Institute of Technology Mysore logo"
                    width={64}
                    height={64}
                    priority
                  />
                </span>
                <div className={styles.lpBrandName}>
                  Maharaja Institute
                  <br />
                  of Technology
                  <br />
                  Mysore
                </div>
              </div>

              <p className={styles.tag}>
                Empowering Excellence
                <br />
                Through <em>Data-Driven Insights</em>
              </p>

              <span className={styles.corner} aria-hidden="true" />
            </div>

            {/* Right Form Panel — 2-Step Role Selector -> Sign In */}
            <div className={styles.rp}>
              <div className={styles.rpTopBar}>
                <Link href="/" className={styles.backLink}>
                  <span style={{ transform: "rotate(180deg)", display: "inline-flex" }}>
                    <PortalIcon name="arrow" />
                  </span>
                  <span>Back to Portal Home</span>
                </Link>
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
              </div>

              <div className={styles.eye}>NIRF PORTAL</div>
              <h1
                id="ah"
                ref={headingRef}
                tabIndex={-1}
                className={styles.rpHeading}
              >
                Institutional Access
              </h1>
              <p className={styles.rpSub}>
                {activateMode
                  ? "Activate your institutional account"
                  : mfaFactorId
                  ? "Complete multi-factor verification"
                  : step === "role"
                  ? "Select your role to continue"
                  : "Enter your credentials to sign in"}
              </p>

              {serverError && (
                <div role="alert" className={styles.errBanner}>
                  {serverError}
                </div>
              )}

              {infoMessage && (
                <div role="status" className={styles.infoBanner}>
                  {infoMessage}
                </div>
              )}

              {activateMode ? (
                <form onSubmit={handleSetPassword} noValidate className={styles.stepPanel}>
                  <div className={styles.fld}>
                    <label htmlFor="new-pw" className={styles.srOnly}>
                      Create your password
                    </label>
                    <span className={styles.fldIcon} aria-hidden="true">
                      <PortalIcon name="lock" />
                    </span>
                    <input
                      id="new-pw"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Create password (min. 8 characters)"
                    />
                    <button
                      type="button"
                      className={styles.eyeb}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      <PortalIcon name={showPassword ? "eyeoff" : "eye"} />
                    </button>
                  </div>
                  <div className={styles.fld}>
                    <label htmlFor="confirm-pw" className={styles.srOnly}>
                      Confirm password
                    </label>
                    <span className={styles.fldIcon} aria-hidden="true">
                      <PortalIcon name="lock" />
                    </span>
                    <input
                      id="confirm-pw"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                    />
                    <button
                      type="button"
                      className={styles.eyeb}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      <PortalIcon name={showPassword ? "eyeoff" : "eye"} />
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className={cn(styles.btn, styles.fill, styles.sign)}
                  >
                    <span>{loading ? "Activating" : "Activate Account"}</span>
                    {loading ? (
                      <span className={styles.spin} aria-hidden="true" />
                    ) : (
                      <PortalIcon name="arrow" />
                    )}
                  </button>
                </form>
              ) : mfaFactorId ? (
                <form onSubmit={handleVerifyMfa} noValidate className={styles.stepPanel}>
                  <div className={styles.fld}>
                    <label htmlFor="mfa-code" className={styles.srOnly}>
                      Authenticator verification code
                    </label>
                    <span className={styles.fldIcon} aria-hidden="true">
                      <PortalIcon name="key" />
                    </span>
                    <input
                      id="mfa-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="Enter 6-digit authenticator code"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className={cn(styles.btn, styles.fill, styles.sign)}
                  >
                    <span>{loading ? "Verifying MFA" : "Verify & Continue"}</span>
                    {loading ? (
                      <span className={styles.spin} aria-hidden="true" />
                    ) : (
                      <PortalIcon name="arrow" />
                    )}
                  </button>
                </form>
              ) : step === "role" ? (
                /* STEP 1: Role Selector */
                <div className={styles.stepPanel}>
                  <div
                    className={styles.roles}
                    role="radiogroup"
                    aria-labelledby="ah"
                  >
                    {ROLES.map((item, idx) => {
                      const isSelected = selectedRoleIndex === idx;
                      const tabIndex =
                        selectedRoleIndex < 0
                          ? idx === 0
                            ? 0
                            : -1
                          : isSelected
                          ? 0
                          : -1;
                      return (
                        <div
                          key={item.role}
                          ref={(el) => {
                            roleRefs.current[idx] = el;
                          }}
                          className={styles.role}
                          role="radio"
                          aria-checked={isSelected}
                          tabIndex={tabIndex}
                          style={{ "--i": idx } as React.CSSProperties}
                          onClick={() => selectRole(idx, true)}
                          onKeyDown={(e) => handleRoleKeyDown(e, idx)}
                        >
                          <PortalIcon name={item.icon} />
                          <span>{item.label}</span>
                          <span className={styles.roleCh} aria-hidden="true">
                            <PortalIcon name={isSelected ? "check" : "chev"} />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <p className={styles.err} role="alert">
                    {roleError}
                  </p>

                  <div className={styles.dv} aria-hidden="true">
                    <i />
                  </div>

                  <button
                    key={shakeTrigger}
                    type="button"
                    onClick={handleContinueToCredentials}
                    className={cn(
                      styles.btn,
                      styles.fill,
                      styles.sign,
                      shakeTrigger > 0 && styles.shake
                    )}
                  >
                    <span>Continue</span>
                    <PortalIcon name="arrow" />
                  </button>
                </div>
              ) : (
                /* STEP 2: Credentials Login Form for Chosen Role */
                <form onSubmit={handleSubmit} noValidate className={styles.stepPanel}>
                  {activeRole && (
                    <div className={styles.selectedRoleBar}>
                      <div className={styles.selectedRoleInfo}>
                        <PortalIcon name={activeRole.icon} />
                        <span>{activeRole.label}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleChangeRole}
                        className={styles.changeRoleBtn}
                      >
                        Change role
                      </button>
                    </div>
                  )}

                  <div className={styles.dv} aria-hidden="true">
                    <i />
                  </div>

                  <div className={styles.fld}>
                    <label htmlFor="em" className={styles.srOnly}>
                      Email address
                    </label>
                    <span className={styles.fldIcon} aria-hidden="true">
                      <PortalIcon name="mail" />
                    </span>
                    <input
                      ref={emailInputRef}
                      id="em"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (emailError) setEmailError("");
                      }}
                      placeholder="Enter your email address"
                      aria-invalid={Boolean(emailError)}
                      aria-describedby="eEm"
                    />
                    <p id="eEm" className={styles.err} aria-live="polite">
                      {emailError}
                    </p>
                  </div>

                  <div className={styles.fld}>
                    <label htmlFor="pw" className={styles.srOnly}>
                      Password
                    </label>
                    <span className={styles.fldIcon} aria-hidden="true">
                      <PortalIcon name="lock" />
                    </span>
                    <input
                      id="pw"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (passwordError) setPasswordError("");
                      }}
                      placeholder="Enter your password"
                      aria-invalid={Boolean(passwordError)}
                      aria-describedby="ePw"
                    />
                    <button
                      type="button"
                      className={styles.eyeb}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      <PortalIcon name={showPassword ? "eyeoff" : "eye"} />
                    </button>
                    <p id="ePw" className={styles.err} aria-live="polite">
                      {passwordError}
                    </p>
                  </div>

                  <p className={styles.forgot}>
                    <a href="#reset-password" onClick={handleForgotPassword}>
                      Forgot password?
                    </a>
                  </p>

                  <button
                    key={shakeTrigger}
                    ref={signBtnRef}
                    type="submit"
                    disabled={loading}
                    className={cn(
                      styles.btn,
                      styles.fill,
                      styles.sign,
                      shakeTrigger > 0 && styles.shake
                    )}
                  >
                    <span>{loading ? "Signing in" : "Sign In"}</span>
                    {loading ? (
                      <span className={styles.spin} aria-hidden="true" />
                    ) : (
                      <PortalIcon name="arrow" />
                    )}
                  </button>
                </form>
              )}

              <p className={styles.note}>
                <PortalIcon name="shield" />
                <span>Secure Access · Institutional Use Only</span>
              </p>
            </div>
          </div>
        </div>
      </main>

      <div
        className={cn(styles.toast, toastVisible && styles.toastOn)}
        role="status"
        aria-live="polite"
      >
        {toastMsg}
      </div>
    </div>
  );
}
