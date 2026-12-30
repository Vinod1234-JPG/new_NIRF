export type DashboardManualKey =
  | "super_admin"
  | "dean"
  | "department_admin"
  | "coordinator"
  | "faculty"
  | "workbook"
  | "analytics"
  | "evidence"
  | "audit_logs"
  | "developer";

export interface ManualControlItem {
  label: string;
  description: string;
}

export interface ManualSection {
  title: string;
  summary?: string;
  items: ManualControlItem[];
}

export interface DashboardManual {
  key: DashboardManualKey;
  title: string;
  audience: string;
  overview: string;
  sections: ManualSection[];
}

export const DASHBOARD_MANUALS: Record<DashboardManualKey, DashboardManual> = {
  super_admin: {
    key: "super_admin",
    title: "Super Admin Dashboard — User Manual",
    audience: "Principal / NIRF Convener / Super Admin",
    overview:
      "Manage departments, reporting cycles, Excel uploads, department allocations, team logins, and official Excel/ZIP exports across the institution.",
    sections: [
      {
        title: "Section 1: Top Filter Bar & Header Buttons",
        items: [
          {
            label: "Cycle Dropdown (Top Bar)",
            description:
              "Selects which assessment year/cycle (or All Cycles) all numbers, Blue/Red colors, charts, and exports show.",
          },
          {
            label: "Department Filter (Top Bar)",
            description:
              "Switch between All Departments (whole college) or one specific department (e.g., CSE, MCA, MATHE).",
          },
          {
            label: "Show All Departments ✕",
            description:
              "Appears when filtered to a single department; click to return immediately to All Departments.",
          },
          {
            label: "Export Official XLSX",
            description:
              "Opens the Export window to download individual original-format .xlsx files, a single department .zip, or an all-departments .zip organized into department folders.",
          },
          {
            label: "Export College Consolidated",
            description:
              "Downloads a single consolidated Excel workbook combining data across all departments.",
          },
          {
            label: "Add Excel File",
            description:
              "Opens the Upload window where you can pick single/multiple .xlsx or .xls files (or Select Folder), set scope and departments, optionally import existing rows, and pick the target cycle.",
          },
          {
            label: "Add Department",
            description:
              "Creates a new institutional department using an uppercase short Code (e.g., CSE) and full Department Name.",
          },
          {
            label: "All Departments (<count>)",
            description:
              "Opens a quick pop-up list of every department with search, Edit, and Archive controls.",
          },
          {
            label: "Invite Team Member",
            description:
              "Creates accounts for Dean, Department HOD, or Coordinator with an immediate password or a one-time invitation link.",
          },
        ],
      },
      {
        title: "Section 2: Summary Cards (4 KPI Boxes)",
        items: [
          {
            label: "Total Records",
            description:
              "Displays verified database rows committed in the active cycle and department filter.",
          },
          {
            label: "Categories Covered (X / Y)",
            description:
              "Counts how many writable Excel worksheets have at least 1 saved row compared to total writable sheets.",
          },
          {
            label: "Departments & Cycles + Cycle",
            description:
              "Shows department and cycle totals. Click + Cycle to add a new assessment cycle (name + year).",
          },
          {
            label: "Calculated Formulas & NIRF Score",
            description:
              "Shows live calculated Excel formula cells. Official Perception (PR) marks stay honestly Unavailable until external survey marks are entered.",
          },
        ],
      },
      {
        title: "Section 3: Progress Chart & Uploaded Excel Dashboards",
        items: [
          {
            label: "Table Only / Graph + Analysis",
            description:
              "Switches the chart between a bar chart and an accessible data table. Clicking any department bar focuses on that department.",
          },
          {
            label: "Removed Modules",
            description:
              "Lists removed Excel modules. Restore brings one back with its worksheets, records and documents, at the same approval stages.",
          },
          {
            label: "Archive All (Excel + DB)",
            description:
              "Archives all uploaded Excel modules, sheets, documents, and database rows across every role so you can start fresh. Nothing is deleted.",
          },
          {
            label: "Analytics Center →",
            description:
              "Opens the dedicated Analytics & Reports page for module breakdowns and formula summaries.",
          },
          {
            label: "Module Title / Open →",
            description:
              "Opens that workbook so you can inspect sheets, add/edit cells inline, or import/export data.",
          },
          {
            label: "Update",
            description:
              "Uploads an updated version of that workbook's Excel template file cleanly.",
          },
          {
            label: "Depts",
            description:
              "Changes which department(s) can view and work on that Excel module (All Departments or selected departments).",
          },
          {
            label: "Remove",
            description:
              "Removes only that workbook from the dashboards and archives its records after confirmation. Nothing is deleted.",
          },
        ],
      },
      {
        title: "Section 4: Live Formulas, Team Memberships, Departments & Audit Trail",
        items: [
          {
            label: "Live Formula & Aggregate Calculations",
            description:
              "Automatically computes Excel totals, ratios, and percentages directly from saved database rows.",
          },
          {
            label: "Reset Password / Link · Disable / Enable · Delete",
            description:
              "Inside Institutional Memberships: reset a user's password or recovery link, pause/enable login access, or delete an account.",
          },
          {
            label: "Department Edit / Delete",
            description:
              "Inside Institutional Departments: rename a department code/name or remove unused departments.",
          },
          {
            label: "Full Audit Trail →",
            description:
              "Opens Activity & Audit Logs showing the complete tamper-proof history of changes.",
          },
        ],
      },
    ],
  },
  dean: {
    key: "dean",
    title: "Dean Monitoring Dashboard — User Manual",
    audience: "Dean (Institutional Monitoring & Quality)",
    overview:
      "Monitor all departments in one place, open and edit records across any department, delete unwanted Excel modules, and download official Excel/ZIP exports.",
    sections: [
      {
        title: "Section 1: Top Filter Bar & Main Action Buttons",
        items: [
          {
            label: "Cycle Dropdown (Top Bar)",
            description:
              "Switches which assessment year/cycle all record counts, Blue/Red badges, live formulas, and downloads reflect.",
          },
          {
            label: "Department Filter (Top Bar)",
            description:
              "Switch between All Departments (college-wide view) or any single department (e.g., CSE, MCA, MATHE).",
          },
          {
            label: "Show All Departments ✕",
            description:
              "Appears when filtered to one department; click to switch back to All Departments.",
          },
          {
            label: "Export Official XLSX",
            description:
              "Opens the Excel Export window to download individual .xlsx workbooks, a single department .zip bundle, or an all-departments .zip organized in folders.",
          },
          {
            label: "Export College Consolidated",
            description:
              "Downloads a single college-wide consolidated Excel workbook across all departments.",
          },
        ],
      },
      {
        title: "Section 2: Summary Cards (4 KPI Boxes)",
        items: [
          {
            label: "Records in Scope",
            description:
              "Total active database records committed across the selected department and cycle.",
          },
          {
            label: "Categories Covered (X / Y)",
            description:
              "Shows how many writable Excel worksheets currently have saved data (Blue) out of total sheets.",
          },
          {
            label: "Departments & Cycles",
            description:
              "Displays how many departments and reporting cycles are configured across the college.",
          },
          {
            label: "Calculated Formulas & NIRF Score",
            description:
              "Shows live calculated Excel formula counts; official Perception (PR) marks remain honestly Unavailable until external survey results exist.",
          },
        ],
      },
      {
        title: "Section 3: Progress Chart & Uploaded Excel Dashboards",
        items: [
          {
            label: "Table Only / Graph + Analysis",
            description:
              "Switches the Department Progress chart between bar chart view and table view; clicking a department bar drills into that department.",
          },
          {
            label: "Removed Modules",
            description:
              "Lists removed Excel modules. Restore brings one back with its worksheets, records and documents, at the same approval stages.",
          },
          {
            label: "Archive All (Excel + DB)",
            description:
              "Archives all uploaded Excel workbooks and database records across all roles after confirmation (same control as Super Admin). Nothing is deleted.",
          },
          {
            label: "Analytics Center →",
            description:
              "Opens Analytics & Reports for visual breakdowns and live formula panels.",
          },
          {
            label: "Workbook Title / <count> rec → / Open →",
            description:
              "Opens that workbook so Dean can inspect sheets, add rows, edit cells inline, or import/export Excel records for any department.",
          },
          {
            label: "Remove (on each Workbook card)",
            description:
              "Removes that single Excel workbook from the dashboards and archives its sheets and rows after confirmation. Nothing is deleted.",
          },
        ],
      },
      {
        title: "Section 4: Live Formulas, Activity Log & Role Boundaries",
        items: [
          {
            label: "Live Formula & Aggregate Calculations",
            description:
              "Displays calculated Excel formula values updated automatically from committed database rows.",
          },
          {
            label: "Full Audit Trail →",
            description:
              "Opens the full Activity & Audit Logs page.",
          },
          {
            label: "Super Admin Only Controls",
            description:
              "Creating/editing departments or cycles, uploading new Excel templates, changing Depts allocations, and inviting/disabling/deleting users remain restricted to Super Admin.",
          },
        ],
      },
    ],
  },
  department_admin: {
    key: "department_admin",
    title: "Department Admin (HOD) Dashboard — User Manual",
    audience: "Head of Department (Locked to Your Own Department)",
    overview:
      "Create department coordinators, assign specific Excel worksheets to them, monitor Blue/Red sheet completion, and maintain your department's records.",
    sections: [
      {
        title: "Section 1: Top Header & Add Coordinator",
        items: [
          {
            label: "Cycle Dropdown (Top Bar)",
            description:
              "Switch which assessment cycle/year you are checking or updating. Your department scope stays locked automatically.",
          },
          {
            label: "Add Coordinator",
            description:
              "Opens the Coordinator setup window: enter Full Name, Institutional Email, and optionally an initial password (8+ chars) for instant sign-in, or leave password blank to generate a one-time invitation link (with Copy Link).",
          },
        ],
      },
      {
        title: "Section 2: Summary Cards (3 KPI Boxes)",
        items: [
          {
            label: "Department Records",
            description:
              "Total database rows currently saved for your department in the selected cycle.",
          },
          {
            label: "Department Coordinators",
            description:
              "Total coordinator accounts belonging to your department.",
          },
          {
            label: "Department Input Categories",
            description:
              "Total writable worksheets allocated to your department that you can assign across coordinators.",
          },
        ],
      },
      {
        title: "Section 3: Department NIRF Coordinators Table",
        items: [
          {
            label: "Assigned Categories Pills (Blue / Red)",
            description:
              "Shows every worksheet assigned to each coordinator. Blue = Updated (has data); Red = Not Updated (0 rows).",
          },
          {
            label: "Assign Categories",
            description:
              "Opens the sheet assignment modal: use All Options to select everything, Clear All to unselect all, filter box to search sheets, module checkboxes to toggle whole workbooks, or individual sheet checkboxes -> Save Assignments.",
          },
          {
            label: "Disable / Enable",
            description:
              "Temporarily disables or re-enables a coordinator account while keeping all audit logs intact.",
          },
        ],
      },
      {
        title: "Section 4: Department Excel Modules & Source Categories",
        items: [
          {
            label: "Open Worksheets →",
            description:
              "Opens that workbook so you can enter forms, edit cells inline, or import/export Excel sheets for your department.",
          },
          {
            label: "Update Template (Single-Dept Modules Only)",
            description:
              "Lets you upload a newer .xlsx structure for workbooks owned exclusively by your department (shared college-wide workbooks display Shared Institutional).",
          },
          {
            label: "Live Formula & Aggregate Calculations",
            description:
              "Shows computed NIRF Excel totals and percentages for your department.",
          },
          {
            label: "Departmental Source Categories Cards",
            description:
              "Filter and click any sheet card to jump directly into that sheet's data table.",
          },
        ],
      },
      {
        title: "Section 5: Coordinator Preview & Department Audit History",
        items: [
          {
            label: "Coordinator Space (Left Sidebar)",
            description:
              "Lets you open Coordinator Space and use the Inspect coordinator assignments dropdown to preview the exact sheets any coordinator sees.",
          },
          {
            label: "View Full History →",
            description:
              "Opens Activity & Audit Logs filtered to your department's events.",
          },
        ],
      },
    ],
  },
  coordinator: {
    key: "coordinator",
    title: "Coordinator Space — User Manual",
    audience: "Department NIRF Coordinator",
    overview:
      "Your focused workspace displaying only the Excel modules and worksheets assigned to your account by your Department HOD.",
    sections: [
      {
        title: "Section 1: Top Cycle Filter & Summary Cards (3 KPI Boxes)",
        items: [
          {
            label: "Cycle Dropdown (Top Bar)",
            description:
              "Chooses which assessment cycle/year you are viewing and entering data into.",
          },
          {
            label: "Assigned Categories",
            description:
              "Total worksheets assigned to you by your Department HOD.",
          },
          {
            label: "Records in Scope",
            description:
              "Total saved database records currently matching your assigned scope.",
          },
          {
            label: "Recent Operations",
            description:
              "Count of your recently logged saves, updates, and Excel imports.",
          },
        ],
      },
      {
        title: "Section 2: Assigned Excel Modules & Category Cards",
        items: [
          {
            label: "Inspect Coordinator Assignments (HOD Preview Only)",
            description:
              "Shown only if your Department HOD opens Coordinator Space to inspect each coordinator's assigned sheets.",
          },
          {
            label: "Filter Categories Search Box",
            description:
              "Type module code, sheet name, or keyword to quickly narrow down your assigned sheets.",
          },
          {
            label: "Assigned Excel Modules Pills",
            description:
              "Click any module badge (such as TLR_13 or RESULTANALYSIS1S) to open that Excel workbook directly.",
          },
          {
            label: "Blue (Updated) / Red (Not Updated) Badges",
            description:
              "Blue means the sheet has saved records for this cycle; Red means 0 rows exist yet and data entry/import is still needed.",
          },
          {
            label: "Open Forms & Records →",
            description:
              "Opens that exact worksheet inside the workbook page where you can Add Record, edit cells inline, import Excel files, or download a blank template.",
          },
        ],
      },
      {
        title: "Section 3: Your Activity & Audit History",
        items: [
          {
            label: "Your Activity & Audit History Table",
            description:
              "Displays your latest 6 recorded actions with timestamp (DD/MM/YYYY), action type, and worksheet name.",
          },
          {
            label: "Full Audit Log →",
            description:
              "Opens Activity & Audit Logs (/audit-logs) to search and inspect your complete personal audit trail.",
          },
        ],
      },
    ],
  },
  workbook: {
    key: "workbook",
    title: "Workbook & Source Sheet Workspace — User Manual",
    audience: "Authorized Role View (Super Admin, Dean, HOD, or Coordinator)",
    overview:
      "View worksheet tabs, add or inline-edit records, import or export exact-format Excel workbooks, inspect live Excel formulas, and clean duplicates.",
    sections: [
      {
        title: "Section 1: Top Workbook Buttons",
        items: [
          {
            label: "Export Original Template / Download Sheet Template",
            description:
              "Downloads an exact-format .xlsx copy of the template (with live committed data for Admin/Dean/HOD, or a clean blank sheet template for Coordinators).",
          },
          {
            label: "Export Official Data (Super Admin / Coordinator)",
            description:
              "Downloads the data entered in this module as an Excel file, with the calculated values. The Super Admin gets approved rows; a Coordinator gets the rows of the sheets assigned to them.",
          },
          {
            label: "Update Template (Super Admin / Single-Dept HOD)",
            description:
              "Replaces the stored Excel template structure with a newer .xlsx file cleanly.",
          },
          {
            label: "Import Workbook (.xlsx)",
            description:
              "Uploads an entire multi-sheet .xlsx or .xls workbook: click Preview & Validate first to verify columns and check duplicates, then Commit Validated Records.",
          },
          {
            label: "Import Sheet XLSX",
            description:
              "Same validated Preview -> Commit Excel import workflow focused only on the currently selected worksheet tab.",
          },
          {
            label: "Add Record",
            description:
              "Opens a form to enter and save one validated row directly into the active sheet.",
          },
        ],
      },
      {
        title: "Section 2: Worksheet Tabs & Status Cards",
        items: [
          {
            label: "Worksheet Tabs (Updated · X / Not Updated · 0)",
            description:
              "Click any tab (or press Left/Right arrows) to switch sheets in the workbook. Blue pills have >=1 saved row; Red pills have 0 rows.",
          },
          {
            label: "KPI Cards & Live Excel Formula Panel",
            description:
              "Shows Records in Active Scope, Source Input Columns (calculated formula fields stay locked read-only), Live Formulas status, and calculated summary values.",
          },
          {
            label: "Accessible Table / Chart View",
            description:
              "Toggles the Record Breakdown section between bar chart view and an accessible data table.",
          },
        ],
      },
      {
        title: "Section 3: Data Table Toolbar, Inline Editing & Row Actions",
        items: [
          {
            label: "Search records...",
            description:
              "Filters table rows matching your keyword across any column in the sheet.",
          },
          {
            label: "Remove (next to Details)",
            description:
              "Takes a wrongly entered row out of the list, the totals and the exports. Nothing is erased: tick Show archived and press Restore to bring it back.",
          },
          {
            label: "Show archived",
            description:
              "Displays removed rows so you can inspect or restore them.",
          },
          {
            label: "Columns (<count>)",
            description:
              "Opens column checkboxes so you can show or hide columns on screen; click Done when finished.",
          },
          {
            label: "Remove <N> Duplicates (Super Admin / Dean / HOD)",
            description:
              "Appears automatically when duplicate active rows are detected so you can remove extras in one click.",
          },
          {
            label: "Inline Cell Editing (Inside Table Cells)",
            description:
              "Click any editable (non-formula) cell or press Enter/F2, type the new value or choose from the dropdown, then press Enter or click outside to save (press Escape to cancel).",
          },
          {
            label: "Details → Edit Record / Archive / Restore",
            description:
              "Click Details on any row to view every field in a modal, Edit Record in a full form, or Archive/Restore the row.",
          },
          {
            label: "Rows & Pagination (Previous / Next / Show More Rows)",
            description:
              "Change page size (100 / 200 / 500) or move smoothly across pages for large tables.",
          },
        ],
      },
    ],
  },
  analytics: {
    key: "analytics",
    title: "Analytics & Reporting Center — User Manual",
    audience: "Super Admin, Dean, HOD & Coordinator (Scoped to Authorized Access)",
    overview:
      "Inspect real-time database record coverage, live Excel formula calculations, and module-by-module record counts across your selected cycle and department filters.",
    sections: [
      {
        title: "Section 1: Top Header & KPI Cards",
        items: [
          {
            label: "Accessible Table / Chart View Button",
            description:
              "Switches the Record Distribution by NIRF Module section between an interactive bar chart and a structured data table.",
          },
          {
            label: "Authorized Records in Scope",
            description:
              "Total committed database records matching your role, cycle, and department filters.",
          },
          {
            label: "Populated Input Categories (X / Y)",
            description:
              "Counts how many writable worksheets currently contain at least 1 saved row.",
          },
          {
            label: "Evaluated Formulas & Score / Perception Survey Marks",
            description:
              "Shows calculated Excel formula counts; Perception Survey Marks stays honestly Unavailable unless verified external NIRF survey marks exist.",
          },
        ],
      },
      {
        title: "Section 2: Module Distribution & Live Formula Panel",
        items: [
          {
            label: "Record Distribution by NIRF Module",
            description:
              "Visualizes committed record counts per workbook (never fabricated scores).",
          },
          {
            label: "Live Evaluated Excel Formulas & Rollups",
            description:
              "Shows real-time computed spreadsheet rollups evaluated directly from your saved database rows.",
          },
        ],
      },
    ],
  },
  evidence: {
    key: "evidence",
    title: "Supporting Evidence Document Vault — User Manual",
    audience: "Super Admin, Dean, HOD & Coordinator (Scoped by Role & Department)",
    overview:
      "Browse private supporting documents (such as appointment orders, sanction letters, and checklists) stored securely in Supabase Storage (nirf-evidence).",
    sections: [
      {
        title: "Section 1: Search & Private Document Cards",
        items: [
          {
            label: "Search evidence documents...",
            description:
              "Filters displayed attachment metadata instantly by document name or private storage path.",
          },
          {
            label: "Document Cards",
            description:
              "Displays file name, private bucket path, upload date, and Private Bucket access badge scoped strictly by PostgreSQL RLS.",
          },
        ],
      },
    ],
  },
  audit_logs: {
    key: "audit_logs",
    title: "Activity & Audit Logs — User Manual",
    audience: "All Authenticated Portal Roles (Scoped by Role & Department)",
    overview:
      "Inspect the server-generated, append-only ledger of record edits, workbook imports/exports, coordinator assignments, and module removals.",
    sections: [
      {
        title: "Section 1: Search, Action Filter & Ledger Table",
        items: [
          {
            label: "Search actions, roles, categories...",
            description:
              "Filters visible audit entries by action name, actor role, or worksheet name.",
          },
          {
            label: "All Actions Dropdown",
            description:
              "Narrows logs down to a single event type (such as record.created, record.updated, workbook.imported, module.removed, assignment.set).",
          },
          {
            label: "Audit Ledger Columns",
            description:
              "Shows Timestamp (DD/MM/YYYY), Action, Actor Role, Department, Category, and record Revision number.",
          },
        ],
      },
    ],
  },
  developer: {
    key: "developer",
    title: "Developer Configuration Console — User Manual",
    audience: "Platform Developer",
    overview:
      "Access full Super Admin operations alongside user login diagnostics, runtime health checks, Excel schema exploration, formula auditing (2,282 cells), and branding controls.",
    sections: [
      {
        title: "Tab 1 & Tab 2: Super Admin Hub & All Users & Logins",
        items: [
          {
            label: "Super Admin Hub (all features)",
            description:
              "Full Super Admin workspace inside the Developer Console to manage departments, cycles, Excel uploads/deletes, exports, and team invitations.",
          },
          {
            label: "All Users & Logins — Search & Role Filter Buttons",
            description:
              "Filter every institutional account by role (all, developer, super_admin, dean, department_admin, coordinator, no_role) or search by name, email, or department, and click Refresh to reload live status.",
          },
          {
            label: "Set password / Reset link",
            description:
              "Directly assign a new login password for immediate access or generate a one-time Supabase recovery link (with Copy link).",
          },
        ],
      },
      {
        title: "Tab 3 & Tab 4: System Health & Excel Module Schema Explorer",
        items: [
          {
            label: "System & Runtime Health",
            description:
              "Verifies live Supabase connectivity, active session role, module counts, and runtime readiness.",
          },
          {
            label: "Excel Module Schema Explorer",
            description:
              "Select any module and worksheet to inspect every column's key, label, type, dropdown options, and Editable Input vs Computed (Read-Only) flag.",
          },
        ],
      },
      {
        title: "Tab 5, Tab 6 & Tab 7: Formula Registry, Branding & Audit History",
        items: [
          {
            label: "Formula Registry (2,282)",
            description:
              "Filter all 2,282 registered NIRF Excel formulas by workbook, status, and keyword, inspect circular/truncation dependency checks, and page through results with Previous / Next.",
          },
          {
            label: "Theme, Branding & Flags — Publish Branding Config",
            description:
              "Update institution display name and switch between Donezo Forest Green and Institutional Navy presets, inspect Configuration Diff Preview, and save live to Supabase nirf_config.",
          },
          {
            label: "System Audit & Config History — Refresh History",
            description:
              "Inspect saved branding configuration snapshots and system audit logs.",
          },
        ],
      },
    ],
  },
  faculty: {
    key: "faculty",
    title: "Faculty Workspace — User Manual",
    audience: "Department Faculty",
    overview:
      "Access department Excel worksheets specifically unlocked for your Faculty account, enter/edit structured rows, upload filled .xlsx sheets, and resolve flagged reviewer queries.",
    sections: [
      {
        title: "Section 1: Header & Unlocked Overview",
        items: [
          {
            label: "Sync Unlocked Sheets",
            description:
              "Refreshes your department's unlocked worksheet assignments, record counts, and any reviewer queries assigned to your sheets.",
          },
          {
            label: "View Analytics",
            description:
              "Opens Analytics & Reports scoped strictly to your unlocked department sheets.",
          },
        ],
      },
      {
        title: "Section 2: Unlocked Worksheets & Excel Uploads",
        items: [
          {
            label: "Your Unlocked Excel Worksheets Cards",
            description:
              "Displays only the sheets unlocked by your Coordinator or HOD with Blue/Red status pills. Click Open / Upload Excel to add rows manually, download the single-sheet template, or import your filled .xlsx workbook. Dashboard and summary sheets are shown under Calculated Results: the portal fills them.",
          },
          {
            label: "Calculated Results",
            description:
              "Shows the totals and scores the portal calculates from your department's sheets. A sheet turns Blue (Calculated) when every sheet it needs has data; while it is Red, the empty sheets are named. Click View sheet to open it, or Download Results (.xlsx) to save them. You never fill these sheets.",
          },
          {
            label: "Queries & Mistakes Flagged on Your Sheets",
            description:
              "Shows correction queries sent by Dean, Super Admin, or HOD. Click Fix Mistake in Sheet to jump straight to that row and Resolve After Fix.",
          },
        ],
      },
    ],
  },
};
