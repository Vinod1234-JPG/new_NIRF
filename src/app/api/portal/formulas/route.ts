import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { checkRateLimit } from "@/lib/rate-limit";
import { identity } from "@/features/portal/server";

export const dynamic = "force-dynamic";
export const preferredRegion = "bom1";

interface FormulaEntry {
  workbook: string;
  sheet: string;
  cell: string;
  expression: string;
  normalizedExpression: string;
  status: string;
  dependencyValidation: string;
  dependencyIssues?: string[];
  functions?: string[];
  scope?: string;
}

let cachedRegistry: FormulaEntry[] | null = null;
let cachedByWorkbook: Map<string, FormulaEntry[]> | null = null;
let cachedSummary: {
  total: number;
  byWorkbook: Record<string, number>;
  byStatus: Record<string, number>;
} | null = null;

function loadRegistry(): {
  entries: FormulaEntry[];
  byWorkbook: Map<string, FormulaEntry[]>;
  summary: {
    total: number;
    byWorkbook: Record<string, number>;
    byStatus: Record<string, number>;
  };
} {
  if (cachedRegistry && cachedByWorkbook && cachedSummary) {
    return { entries: cachedRegistry, byWorkbook: cachedByWorkbook, summary: cachedSummary };
  }
  const regPath = path.resolve(
    process.cwd(),
    "artifacts/phase-0/formula-registry.json"
  );
  if (!fs.existsSync(regPath)) {
    return {
      entries: [],
      byWorkbook: new Map(),
      summary: {
        total: 0,
        byWorkbook: { TLR: 0, RP: 0, GO: 0, OI: 0, PR: 0 },
        byStatus: {
          NOT_EVALUATED: 0,
          PENDING_CORRECTION: 0,
          PENDING_SOURCE_DEPENDENCY: 0,
        },
      },
    };
  }
  const raw = fs.readFileSync(regPath, "utf-8");
  cachedRegistry = JSON.parse(raw) as FormulaEntry[];

  const byWorkbook: Record<string, number> = { TLR: 0, RP: 0, GO: 0, OI: 0, PR: 0 };
  const workbookMap = new Map<string, FormulaEntry[]>();
  const byStatus: Record<string, number> = {
    NOT_EVALUATED: 0,
    PENDING_CORRECTION: 0,
    PENDING_SOURCE_DEPENDENCY: 0,
  };
  for (const e of cachedRegistry) {
    if (e.workbook in byWorkbook) byWorkbook[e.workbook]++;
    if (e.status in byStatus) byStatus[e.status]++;
    const list = workbookMap.get(e.workbook) || [];
    list.push(e);
    workbookMap.set(e.workbook, list);
  }
  cachedByWorkbook = workbookMap;
  cachedSummary = { total: cachedRegistry.length, byWorkbook, byStatus };
  return { entries: cachedRegistry, byWorkbook: cachedByWorkbook, summary: cachedSummary };
}

export async function GET(request: Request) {
  try {
    // The registry is derived from the confidential source workbooks: signed-in members only.
    const { membership, backendConfigured, error } = await identity();
    if (!membership) {
      return NextResponse.json(
        { error: error || "Sign in required" },
        { status: backendConfigured ? 401 : 503 }
      );
    }

    const clientIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "anonymous";
    const rl = checkRateLimit(`formulas:${clientIp}`, 180, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const { entries, byWorkbook, summary } = loadRegistry();
    const url = new URL(request.url);
    const workbook = (url.searchParams.get("workbook") || "").toUpperCase();
    const status = url.searchParams.get("status") || "";
    const sheet = url.searchParams.get("sheet") || "";
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
    const limit = Math.min(100, Math.max(10, Number(url.searchParams.get("limit")) || 25));

    const sourceEntries =
      workbook && workbook !== "ALL" ? byWorkbook.get(workbook) || [] : entries;

    const filtered = sourceEntries.filter((e) => {
      if (status && status !== "ALL" && e.status !== status) return false;
      if (sheet && sheet !== "ALL" && e.sheet !== sheet) return false;
      if (q) {
        const hay = `${e.workbook} ${e.sheet} ${e.cell} ${e.normalizedExpression} ${(e.functions || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const items = filtered
      .slice(page * limit, page * limit + limit)
      .map((e) => ({
        workbook: e.workbook,
        sheet: e.sheet,
        cell: e.cell,
        normalizedExpression: e.normalizedExpression,
        status: e.status,
        dependencyValidation: e.dependencyValidation,
        dependencyIssues: e.dependencyIssues || [],
        functions: e.functions || [],
        scope: e.scope,
      }));

    return NextResponse.json(
      {
        summary,
        total: filtered.length,
        page,
        limit,
        items,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=300, stale-while-revalidate=3600",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to read formula registry artifact." },
      { status: 500 }
    );
  }
}
