export type ThemePalette = "forest" | "navy";

export interface FeatureFlags {
  enforcePrivilegedMfa: boolean;
  accessibleTableAlternativeDefault: boolean;
  showCalculationProvenance: boolean;
  enableCycleComparison: boolean;
}

export interface PlatformBranding {
  institutionName: string;
  portalName: string;
  palette: ThemePalette;
  primaryColor: string;
  accentColor: string;
  homeState: string;
  academicYear: string;
  features: FeatureFlags;
}

export interface ConfigurationVersion {
  version: string;
  tag: string;
  branding: PlatformBranding;
  publishedAt: string;
  publishedBy: string;
  isCurrent: boolean;
}

export const PALETTE_PRESETS: Record<ThemePalette, { label: string; primaryColor: string; accentColor: string; darkColor: string }> = {
  forest: {
    label: "Donezo Forest Green (Default)",
    primaryColor: "#114A38",
    accentColor: "#1E7E5F",
    darkColor: "#0C3628",
  },
  navy: {
    label: "Institutional Navy & Teal",
    primaryColor: "#14283F",
    accentColor: "#087F82",
    darkColor: "#0D1D30",
  },
};

export const initialBranding: PlatformBranding = {
  institutionName: "Maharaja Institute of Technology Mysore",
  portalName: "NIRF Engineering Data Visualization & Management Portal",
  palette: "forest",
  primaryColor: PALETTE_PRESETS.forest.primaryColor,
  accentColor: PALETTE_PRESETS.forest.accentColor,
  homeState: "Karnataka",
  academicYear: "2026 Cycle",
  features: {
    enforcePrivilegedMfa: true,
    accessibleTableAlternativeDefault: false,
    showCalculationProvenance: true,
    enableCycleComparison: true,
  },
};

export class ConfigurationEngine {
  private static currentBranding: PlatformBranding = { ...initialBranding, features: { ...initialBranding.features } };
  private static versions: ConfigurationVersion[] = [
    {
      version: "v1.0.0",
      tag: "Baseline Dashboard-First Specification",
      branding: { ...initialBranding, features: { ...initialBranding.features } },
      publishedAt: "2026-11-24T00:00:00.000Z",
      publishedBy: "System Baseline",
      isCurrent: true,
    },
  ];

  static getBranding(): PlatformBranding {
    return {
      ...this.currentBranding,
      features: { ...this.currentBranding.features },
    };
  }

  static getVersions(): ConfigurationVersion[] {
    return [...this.versions];
  }

  static diffBranding(prev: PlatformBranding, next: PlatformBranding): Array<{ field: string; before: string; after: string }> {
    const diffs: Array<{ field: string; before: string; after: string }> = [];
    if (prev.institutionName !== next.institutionName) {
      diffs.push({ field: "Institution Name", before: prev.institutionName, after: next.institutionName });
    }
    if (prev.portalName !== next.portalName) {
      diffs.push({ field: "Portal Display Name", before: prev.portalName, after: next.portalName });
    }
    if (prev.palette !== next.palette) {
      diffs.push({ field: "Theme Palette", before: prev.palette, after: next.palette });
    }
    if (prev.homeState !== next.homeState) {
      diffs.push({ field: "Home State", before: prev.homeState, after: next.homeState });
    }
    if (prev.academicYear !== next.academicYear) {
      diffs.push({ field: "Active Assessment Label", before: prev.academicYear, after: next.academicYear });
    }
    const flagKeys = Object.keys(prev.features) as Array<keyof FeatureFlags>;
    for (const k of flagKeys) {
      if (prev.features[k] !== next.features[k]) {
        diffs.push({ field: `Flag: ${k}`, before: String(prev.features[k]), after: String(next.features[k]) });
      }
    }
    return diffs;
  }

  static publishVersion(newBranding: PlatformBranding, tag: string, publishedBy: string): ConfigurationVersion {
    const versionNum = `v1.0.${this.versions.length}`;
    this.versions.forEach((v) => (v.isCurrent = false));

    const preset = PALETTE_PRESETS[newBranding.palette] || PALETTE_PRESETS.forest;
    const normalized: PlatformBranding = {
      ...newBranding,
      primaryColor: preset.primaryColor,
      accentColor: preset.accentColor,
      features: { ...newBranding.features },
    };

    const newVersion: ConfigurationVersion = {
      version: versionNum,
      tag,
      branding: normalized,
      publishedAt: new Date().toISOString(),
      publishedBy,
      isCurrent: true,
    };

    this.versions.unshift(newVersion);
    this.currentBranding = normalized;
    return newVersion;
  }

  static rollbackToVersion(versionTag: string): boolean {
    const target = this.versions.find((v) => v.version === versionTag);
    if (!target) return false;

    this.versions.forEach((v) => (v.isCurrent = v.version === versionTag));
    this.currentBranding = {
      ...target.branding,
      features: { ...target.branding.features },
    };
    return true;
  }
}
