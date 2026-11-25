export type WorkbookCode = "TLR" | "RP" | "GO" | "OI" | "PR";

export interface WorkbookMetadata {
  code: WorkbookCode;
  filename: string;
  name: string;
  weightage: number;
  sheetCount: number;
  formulaCount: number;
}

export interface WorksheetMetadata {
  name: string;
  dimensions: string;
  maxRow: number;
  maxColumn: number;
  formulaCount: number;
  mergedRanges: string[];
}

export interface CellValuePayload {
  coordinate: string;
  rawValue: string | number | null;
  formattedValue?: string;
  dataType: "s" | "n" | "b" | "d" | "e" | "f";
  isFormula: boolean;
  formulaExpression?: string;
}

export type SubmissionStatus =
  | "NOT_STARTED"
  | "DRAFT"
  | "IN_PROGRESS"
  | "VALIDATION_FAILED"
  | "SUBMITTED"
  | "UNDER_DEPARTMENT_REVIEW"
  | "RETURNED_FOR_CORRECTION"
  | "DEPARTMENT_VERIFIED"
  | "UNDER_SUPER_ADMIN_REVIEW"
  | "SUPER_ADMIN_APPROVED"
  | "LOCKED"
  | "REOPENED";

export type RecordStatus =
  | "COMMITTED"
  | "VALIDATED"
  | "DRAFT"
  | "ERROR";

export interface CategoryRecord {
  id: string;
  moduleCode: WorkbookCode;
  categoryCode: string;
  categoryName: string;
  departmentCode: string;
  academicYear: string;
  data: Record<string, any>;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  createdByName: string;
  evidenceUrl?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: string;
  departmentCode?: string | null;
  action:
    | "LOGIN"
    | "RECORD_ADD"
    | "RECORD_EDIT"
    | "RECORD_DELETE"
    | "EXCEL_IMPORT"
    | "EXCEL_EXPORT"
    | "USER_CREATE"
    | "COORDINATOR_ASSIGN"
    | "CONFIG_CHANGE";
  module?: WorkbookCode | string;
  category?: string;
  recordId?: string;
  details: string;
  status: "SUCCESS" | "FAILED";
}
