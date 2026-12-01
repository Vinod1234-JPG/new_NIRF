"use client";

import React from "react";
import { usePlatform, modules } from "@/context/platform-context";
import { cn } from "@/lib/utils";
import styles from "@/components/landing/landing.module.css";
import { landingDisplay, landingSans } from "@/components/landing/fonts";
import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import { RolePortals } from "@/components/landing/role-portals";
import { ModuleGrid } from "@/components/landing/module-grid";
import { LiveCoverage } from "@/components/landing/live-coverage";
import { TrustPrinciples } from "@/components/landing/trust-principles";
import { LandingFooter } from "@/components/landing/landing-footer";

export default function HomePage() {
  const {
    sessionStatus,
    member,
    branding,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
  } = usePlatform();

  // Unchanged condition from the previous "Live Data Coverage" card.
  const isSignedIn = Boolean(sessionStatus === "authenticated" && member);

  return (
    <div
      className={cn(
        styles.root,
        landingDisplay.variable,
        landingSans.variable,
        "px-4 sm:px-8 lg:px-12 pb-4"
      )}
    >
      <Hero
        institutionName={branding.institutionName}
        academicYear={branding.academicYear}
        modules={modules}
      />
      <HowItWorks />
      <RolePortals />
      <ModuleGrid modules={modules} />
      <LiveCoverage
        isSignedIn={isSignedIn}
        coveredCategoriesCount={coveredCategoriesCount}
        totalInputCategoriesCount={totalInputCategoriesCount}
        totalCommittedRecords={totalCommittedRecords}
      />
      <TrustPrinciples />
      <LandingFooter
        institutionName={branding.institutionName}
        academicYear={branding.academicYear}
      />
    </div>
  );
}
