import Link from "next/link";
import { PortalIcon } from "@/components/landing/portal-theme";

export default function NotFoundPage() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <div className="nirf-card max-w-md w-full p-8 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-[var(--r-md)] border border-border-strong bg-panel-2 text-accent-display flex items-center justify-center text-2xl">
          <PortalIcon name="shield" />
        </div>
        <p className="text-xs font-mono font-bold uppercase tracking-widest text-accent-text">
          Error 404
        </p>
        <h1 className="font-display text-2xl font-semibold text-text-primary">
          Page Not Found
        </h1>
        <p className="text-sm text-text-muted">
          The requested NIRF portal route does not exist or has moved.
        </p>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          <Link href="/" className="nirf-btn nirf-btn-primary">
            <span>Return to Home</span>
            <PortalIcon name="arrow" />
          </Link>
          <Link href="/auth/login" className="nirf-btn nirf-btn-secondary">
            <span>Institutional Access</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
