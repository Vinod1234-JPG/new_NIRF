"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Eye,
  EyeOff,
  ArrowRight,
  Lock,
  Mail,
  GraduationCap,
  Building2,
  Users,
  Database,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Info,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { usePlatform } from "@/context/platform-context";
import { UserRole } from "@/types/auth";

interface RoleLoginProps {
  role: UserRole;
  roleTitle: string;
  roleBadge: string;
  roleDescription: string;
  dashboardPath: string;
  defaultEmail?: string;
  features: string[];
}

export function RoleLoginCard({
  role,
  roleTitle,
  roleBadge,
  roleDescription,
  dashboardPath,
  features,
}: RoleLoginProps) {
  const router = useRouter();
  const { backendConfigured, refreshWorkspace } = usePlatform();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [activateMode, setActivateMode] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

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
          setInfoMsg("Invitation verified. Choose a password to activate your account.");
          window.history.replaceState(null, "", window.location.pathname);
        } else if (sessErr) {
          setError(sessErr.message);
        }
      } else if (tokenHash && (linkType === "invite" || linkType === "recovery")) {
        const { error: otpErr } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: linkType,
        });
        if (!otpErr) {
          setActivateMode(true);
          setInfoMsg("Invitation verified. Choose a password to activate your account.");
          window.history.replaceState(null, "", window.location.pathname);
        } else {
          setError(otpErr.message);
        }
      } else if (authCode) {
        const { error: codeErr } = await supabase.auth.exchangeCodeForSession(authCode);
        if (!codeErr) {
          setActivateMode(true);
          setInfoMsg("Invitation verified. Choose a password to activate your account.");
          window.history.replaceState(null, "", window.location.pathname);
        } else {
          setError(codeErr.message);
        }
      }
    };

    void activateFromLink();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setActivateMode(true);
        setInfoMsg("Choose a new password for your institutional account.");
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [backendConfigured]);

  const getRoleIcon = () => {
    switch (role) {
      case "developer":
        return Database;
      case "super_admin":
        return ShieldCheck;
      case "dean":
        return GraduationCap;
      case "department_admin":
        return Building2;
      case "coordinator":
        return Users;
      default:
        return ShieldCheck;
    }
  };

  const Icon = getRoleIcon();

  const verifyServerMembershipAndRedirect = async () => {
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

    if (data.membership.role !== role) {
      const supabase = createClient();
      await supabase.auth.signOut();
      throw new Error(
        `Access denied for ${roleBadge}: your account is assigned to "${data.membership.role.replace(
          "_",
          " "
        )}". Sign in through your assigned role portal.`
      );
    }

    await refreshWorkspace();
    router.push(dashboardPath);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);

    try {
      if (!backendConfigured) {
        throw new Error(
          "Supabase Auth backend is not configured in .env.local (current host is a local placeholder). Connect your Supabase project and apply migrations before authenticating."
        );
      }

      if (!email.trim() || !password) {
        throw new Error("Enter both your institutional email and password.");
      }

      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        throw new Error(signInError.message);
      }

      // Check MFA requirements for privileged roles (Developer, Super Admin, Dean, HOD)
      const { data: aal } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (role !== "coordinator" && aal?.nextLevel === "aal2" && aal?.currentLevel !== "aal2") {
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

      await verifyServerMembershipAndRedirect();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Authentication failed. Verify your institutional credentials."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaFactorId || !mfaCode.trim()) return;
    setError(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const { data: challenge, error: chErr } =
        await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
      if (chErr || !challenge) throw new Error(chErr?.message || "MFA challenge failed.");

      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId,
        challengeId: challenge.id,
        code: mfaCode.trim(),
      });
      if (verErr) throw new Error(verErr.message);

      await verifyServerMembershipAndRedirect();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid verification code.");
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setError(null);
    setInfoMsg(null);
    if (!backendConfigured) {
      setError(
        "Password reset requires a configured Supabase Auth backend environment."
      );
      return;
    }
    if (!email.trim()) {
      setError("Enter your institutional email address first to receive a reset link.");
      return;
    }
    const supabase = createClient();
    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      { redirectTo: `${window.location.origin}/${role.replace("_", "-")}/login` }
    );
    if (resetErr) {
      if (/rate limit|429/i.test(resetErr.message)) {
        setError(
          "Supabase email rate limit reached. Ask your Super Admin or Department HOD to set your password or generate a direct recovery link in their portal."
        );
      } else {
        setError(resetErr.message);
      }
    } else {
      setInfoMsg("If this institutional account exists, a reset email has been dispatched.");
    }
  };

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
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
      await verifyServerMembershipAndRedirect();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to set password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4 sm:p-6 lg:p-8">
      <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-12 bg-surface rounded-3xl shadow-xl border border-border overflow-hidden">
        {/* Left Brand & Role Context Panel */}
        <div className="md:col-span-5 bg-forest-900 text-white p-8 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute -right-12 -top-12 w-48 h-48 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />
          <div className="absolute -left-12 -bottom-12 w-48 h-48 bg-forest-700/20 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10">
            <div className="flex items-center gap-3 mb-8">
              <div className="w-12 h-12 rounded-2xl bg-forest-800 border border-emerald-400/30 text-white flex items-center justify-center font-extrabold text-xl shadow-sm">
                <Icon className="h-6 w-6 text-emerald-300" />
              </div>
              <div>
                <h1 className="font-extrabold text-white text-lg tracking-tight leading-tight">
                  NIRF Portal
                </h1>
                <span className="text-xs font-semibold text-emerald-300">
                  MIT Mysore
                </span>
              </div>
            </div>

            <div className="space-y-3 mb-6">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-500/30 text-emerald-300">
                <Icon className="h-3.5 w-3.5" />
                {roleBadge}
              </span>
              <h2 className="text-2xl font-extrabold text-white tracking-tight">
                {roleTitle}
              </h2>
              <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
                {roleDescription}
              </p>
            </div>

            <div className="space-y-2.5 pt-4 border-t border-forest-800">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Authorized Scope
              </p>
              {features.map((feat, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 text-xs text-emerald-100"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-8 border-t border-forest-800/80 text-xs text-emerald-300/80 relative z-10">
            <p className="font-semibold text-white">
              Maharaja Institute of Technology Mysore
            </p>
            <p>NIRF Engineering Data Visualization & Management Portal</p>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 mb-6">
              <div>
                <h3 className="text-xl font-extrabold text-text-primary tracking-tight">
                  Sign In to {roleBadge}
                </h3>
                <p className="text-xs sm:text-sm text-text-muted mt-1">
                  Enter your invitation-activated institutional credentials
                </p>
              </div>
              <Link
                href="/auth/login"
                className="text-xs text-forest-800 hover:text-forest-900 font-bold underline underline-offset-4 shrink-0"
              >
                All Portals
              </Link>
            </div>

            {!backendConfigured && (
              <div
                role="status"
                className="mb-5 p-3.5 rounded-2xl bg-semantic-warning-bg border border-amber-300 flex items-start gap-2.5 text-xs text-amber-900"
              >
                <Info className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Backend Auth Pending Configuration</p>
                  <p className="mt-0.5">
                    This workspace is connected to a placeholder environment URL. Configure Supabase Auth credentials and apply database migrations to sign in.
                  </p>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-2xl bg-semantic-error-bg border border-rose-300 flex items-start gap-2.5 text-xs text-semantic-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {infoMsg && (
              <div
                role="status"
                className="mb-5 p-3.5 rounded-2xl bg-semantic-success-bg border border-emerald-300 flex items-start gap-2.5 text-xs text-semantic-success"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            {activateMode ? (
              <form onSubmit={handleSetPassword} className="space-y-5">
                <div>
                  <label
                    htmlFor="new-password"
                    className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-2"
                  >
                    Create Your Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-text-muted">
                      <Lock className="h-4 w-4" />
                    </div>
                    <input
                      id="new-password"
                      type="password"
                      minLength={8}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl border border-border text-sm font-medium text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-forest-800"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="confirm-password"
                    className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-2"
                  >
                    Confirm Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-text-muted">
                      <Lock className="h-4 w-4" />
                    </div>
                    <input
                      id="confirm-password"
                      type="password"
                      minLength={8}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl border border-border text-sm font-medium text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-forest-800"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold text-sm shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  <span>{loading ? "Activating..." : "Set Password & Activate Account"}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            ) : mfaFactorId ? (
              <form onSubmit={handleVerifyMfa} className="space-y-5">
                <div>
                  <label
                    htmlFor="mfa-code"
                    className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-2"
                  >
                    Authenticator Verification Code (AAL2 Required)
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-text-muted">
                      <KeyRound className="h-4 w-4" />
                    </div>
                    <input
                      id="mfa-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      required
                      placeholder="6-digit authenticator code"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl border border-border text-sm font-mono text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-forest-800"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold text-sm shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  <span>{loading ? "Verifying MFA..." : "Verify & Continue"}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <label
                    htmlFor={`email-${role}`}
                    className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-2"
                  >
                    Institutional Email
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-text-muted">
                      <Mail className="h-4 w-4" />
                    </div>
                    <input
                      id={`email-${role}`}
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="name@mitmysore.ac.in"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl border border-border text-sm font-medium text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-forest-800"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      htmlFor={`password-${role}`}
                      className="block text-xs font-bold text-text-secondary uppercase tracking-wider"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={handlePasswordReset}
                      className="text-xs text-forest-800 hover:text-forest-900 font-semibold underline-offset-2 hover:underline"
                    >
                      Reset password
                    </button>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-text-muted">
                      <Lock className="h-4 w-4" />
                    </div>
                    <input
                      id={`password-${role}`}
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="Enter your password"
                      className="w-full min-h-[44px] pl-10 pr-12 py-2.5 rounded-xl border border-border text-sm font-medium text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-forest-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute inset-y-0 right-0 px-3.5 flex items-center text-text-muted hover:text-text-primary"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold text-sm shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  <span>
                    {loading ? "Authenticating..." : `Sign In to ${roleBadge}`}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>

          <div className="mt-8 pt-6 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
            <span>Server-verified role &amp; MFA enforcement</span>
            <Link href="/" className="font-bold text-forest-800 hover:underline">
              Return to Portal Gateway
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
