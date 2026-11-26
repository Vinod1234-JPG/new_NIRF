const fs = require("fs");
const path = require("path");
const ExcelJS = require("exceljs");
const catalog = require("../src/features/portal/catalog.json");

function colIdx(letters) {
  let index = 0;
  for (let i = 0; i < letters.length; i++) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index;
}

function isFormulaCell(cell) {
  return (
    cell &&
    cell.value &&
    typeof cell.value === "object" &&
    "formula" in cell.value
  );
}

function isFooterNoteRow(row) {
  const raw = String(row.getCell(1).text || "").trim().toLowerCase();
  return (
    raw.startsWith("method note") ||
    raw.startsWith("important") ||
    raw.startsWith("caution") ||
    raw.startsWith("note:") ||
    raw.startsWith("approved by") ||
    raw.startsWith("date")
  );
}

async function buildCleanTemplates() {
  const srcDir = path.resolve(__dirname, "..", "References", "Excels");
  const outDir = path.resolve(__dirname, "..", "src", "templates", "excels");
  fs.mkdirSync(outDir, { recursive: true });

  for (const mod of catalog.modules) {
    const srcPath = path.join(srcDir, mod.filename);
    const outPath = path.join(outDir, mod.filename);
    if (!fs.existsSync(srcPath)) {
      throw new Error("Missing source template: " + srcPath);
    }

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(srcPath);

    for (const ws of wb.worksheets) {
      const cat = catalog.categories.find(
        (c) =>
          c.module === mod.code &&
          c.name.toLowerCase() === ws.name.trim().toLowerCase()
      );
      if (!cat) continue;
      if (cat.view === "guidance" || cat.view === "analytics") {
        // Keep Read Me, Dashboard, Summary, and Denominator sheets 100% intact with formulas
        continue;
      }

      const maxInputCol = Math.max(...cat.fields.map((f) => colIdx(f.key)));

      ws.eachRow((row, rowNumber) => {
        if (rowNumber <= 4) return;
        if (isFooterNoteRow(row)) return;

        for (const f of cat.fields) {
          if (f.computed) continue;
          const cn = colIdx(f.key);
          if (cn > maxInputCol) continue;
          const cell = row.getCell(cn);
          if (isFormulaCell(cell)) continue;

          // Keep Sl. No. numbering in Column A (1, 2, 3...)
          if (cn === 1 && /^(sl\.?\s*no\.?|sr\.?\s*no\.?)$/i.test(f.label)) {
            continue;
          }
          // Keep standard row period labels in FRU Data & Quality QP (Previous Year 1 / Previous FY 1)
          if (
            (cat.id === "tlr-fru-data" || cat.id === "rp-quality-qp") &&
            cn === 1
          ) {
            continue;
          }
          // Keep standard checklist prompts in PCS Facilities Checklist & Survey Readiness Evidence
          if (
            cat.id === "oi-pcs-facilities-checklist" &&
            ["A", "B", "C"].includes(f.key)
          ) {
            continue;
          }
          if (
            cat.id === "pr-survey-readiness-evidence" &&
            ["A", "B", "C", "D"].includes(f.key)
          ) {
            continue;
          }

          cell.value = null;
        }
      });
    }

    await wb.xlsx.writeFile(outPath);
    console.log("Built clean official template:", mod.filename);
  }
}

buildCleanTemplates().catch((err) => {
  console.error(err);
  process.exit(1);
});
