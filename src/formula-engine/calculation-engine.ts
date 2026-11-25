export interface ModuleScores {
  tlrScore: number | null; // out of 100
  rpScore: number | null;  // out of 100
  goScore: number | null;  // out of 100
  oiScore: number | null;  // out of 100
  prScore: number | null;  // out of 100 (Official external NIRF score)
}

export interface WeightedScoreResult {
  isCalculable: boolean;
  overallScore: number | null;
  breakdown: {
    tlrWeighted: number | null;
    rpWeighted: number | null;
    goWeighted: number | null;
    oiWeighted: number | null;
    prWeighted: number | null;
  };
  status: "CALCULATED" | "PENDING_OFFICIAL_INPUTS" | "DEFECT_ISOLATED";
  notice?: string;
}

export class CalculationEngine {
  /**
   * Institutional composite weighted NIRF score
   * Formula: (TLR * 0.30) + (RP * 0.30) + (GO * 0.20) + (OI * 0.10) + (PR * 0.10)
   */
  static calculateCompositeScore(scores: ModuleScores): WeightedScoreResult {
    const { tlrScore, rpScore, goScore, oiScore, prScore } = scores;

    // In accordance with Section 15 of the Master Prompt:
    // If any component is null or unavailable, DO NOT convert to zero without authorization.
    if (
      tlrScore === null ||
      rpScore === null ||
      goScore === null ||
      oiScore === null ||
      prScore === null
    ) {
      return {
        isCalculable: false,
        overallScore: null,
        breakdown: {
          tlrWeighted: tlrScore !== null ? Math.round(tlrScore * 0.3 * 100) / 100 : null,
          rpWeighted: rpScore !== null ? Math.round(rpScore * 0.3 * 100) / 100 : null,
          goWeighted: goScore !== null ? Math.round(goScore * 0.2 * 100) / 100 : null,
          oiWeighted: oiScore !== null ? Math.round(oiScore * 0.1 * 100) / 100 : null,
          prWeighted: prScore !== null ? Math.round(prScore * 0.1 * 100) / 100 : null,
        },
        status: "PENDING_OFFICIAL_INPUTS",
        notice: "Institutional composite score is pending verified component scores or official PR survey results.",
      };
    }

    const tlrW = Math.round(tlrScore * 0.3 * 100) / 100;
    const rpW = Math.round(rpScore * 0.3 * 100) / 100;
    const goW = Math.round(goScore * 0.2 * 100) / 100;
    const oiW = Math.round(oiScore * 0.1 * 100) / 100;
    const prW = Math.round(prScore * 0.1 * 100) / 100;

    const overall = Math.round((tlrW + rpW + goW + oiW + prW) * 100) / 100;

    return {
      isCalculable: true,
      overallScore: overall,
      breakdown: {
        tlrWeighted: tlrW,
        rpWeighted: rpW,
        goWeighted: goW,
        oiWeighted: oiW,
        prWeighted: prW,
      },
      status: "CALCULATED",
    };
  }

  /**
   * Backend calculation for MEDIANIFS (resolving GO Summary C15)
   */
  static calculateMedianIfs(values: number[], criteria: boolean[]): number {
    const filtered = values.filter((_, idx) => criteria[idx] === true);
    if (filtered.length === 0) return 0;

    filtered.sort((a, b) => a - b);
    const mid = Math.floor(filtered.length / 2);

    if (filtered.length % 2 !== 0) {
      return filtered[mid];
    } else {
      return (filtered[mid - 1] + filtered[mid]) / 2;
    }
  }

  /**
   * Quarantined Circular Defect Handler
   * Quarantines RP Summary C16/C18 and GO Summary C17
   */
  static evaluateQuarantinedFormula(cellCoordinate: string): {
    status: "QUARANTINED_DEFECT" | "VALID";
    error?: string;
  } {
    if (cellCoordinate === "RP_Summary_C16" || cellCoordinate === "RP_Summary_C18") {
      return {
        status: "QUARANTINED_DEFECT",
        error: "Direct circular self-reference detected in RP Summary. Quarantined as PENDING_CORRECTION.",
      };
    }
    if (cellCoordinate === "GO_Summary_C17") {
      return {
        status: "QUARANTINED_DEFECT",
        error: "Direct circular self-reference detected in GO Summary C17 (=C17/3). Quarantined as PENDING_CORRECTION.",
      };
    }
    return { status: "VALID" };
  }
}
