import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export const dynamic = "force-dynamic";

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

function loadRegistry(): FormulaEntry[] {
  if (cachedRegistry) return cachedRegistry;
  const regPath = path.resolve(
    process.cwd(),
    "artifacts/phase-0/formula-registry.json"
  );
  if (!fs.existsSync(regPath)) return [];
  const raw = fs.readFileSync(regPath, "utf-8");
  cachedRegistry = JSON.parse(raw) as FormulaEntry[];
  return cachedRegistry;
}

export async function GET(request: Request) {
  try {
    const entries = loadRegistry();
    const url = new URL(request.url);
    const workbook = (url.searchParams.get("workbook") || "").toUpperCase();
    const status = url.searchParams.get("status") || "";
    const sheet = url.searchParams.get("sheet") || "";
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
    const limit = Math.min(100, Math.max(10, Number(url.searchParams.get("limit")) || 25));

    const summary = {
      total: entries.length,
      byWorkbook: {
        TLR: entries.filter((e) => e.workbook === "TLR").length,
        RP: entries.filter((e) => e.workbook === "RP").length,
        GO: entries.filter((e) => e.workbook === "GO").length,
        OI: entries.filter((e) => e.workbook === "OI").length,
        PR: entries.filter((e) => e.workbook === "PR").length,
      },
      byStatus: {
        NOT_EVALUATED: entries.filter((e) => e.status === "NOT_EVALUATED").length,
        PENDING_CORRECTION: entries.filter((e) => e.status === "PENDING_CORRECTION").length,
        PENDING_SOURCE_DEPENDENCY: entries.filter((e) => e.status === "PENDING_SOURCE_DEPENDENCY").length,
      },
    };

    const filtered = entries.filter((e) => {
      if (workbook && workbook !== "ALL" && e.workbook !== workbook) return false;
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

    return NextResponse.json({
      summary,
      total: filtered.length,
      page,
      limit,
      items,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to read formula registry artifact." },
      { status: 500 }
    );
  }
}
