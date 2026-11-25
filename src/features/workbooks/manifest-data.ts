// Master Excel Workbooks & 36 Worksheets Manifest Data
// Extracted programmatically from original OOXML files on 24 Nov 2026

export interface SheetDefinition {
  name: string;
  dimensions: string;
  maxRow: number;
  maxColumn: number;
  formulaCount: number;
  mergedRanges: string[];
  headers: Array<{ row: number; values: string[] }>;
}

export interface WorkbookDefinition {
  code: "TLR" | "RP" | "GO" | "OI" | "PR";
  name: string;
  weightage: number;
  filename: string;
  sheetCount: number;
  formulaCount: number;
  sheets: Record<string, SheetDefinition>;
}

export const MASTER_WORKBOOKS: Record<string, WorkbookDefinition> = {
  "TLR": {
    code: "TLR",
    name: "NIRF Engineering Consolidated TLR Data Collection",
    weightage: 30,
    filename: "1. NIRF_Engineering_Consolidated_TLR_Data_Collection.xlsx",
    sheetCount: 7,
    formulaCount: 535,
    sheets: {
      "Read Me": {
        name: "Read Me",
        dimensions: "A1:D58",
        maxRow: 58,
        maxColumn: 4,
        formulaCount: 0,
        mergedRanges: ["A17:D17", "A23:D23", "C6:D6", "A22:D22", "C15:D15", "A35:D35", "A20:D20", "C5:D5", "A38:D38", "A29:D29", "C14:D14", "A52:D52", "A43:D43", "A19:D19", "A28:D28", "A44:D44", "A40:D40", "A31:D31", "C10:D10", "C16:D16", "A58:D58", "A34:D34", "A48:D48", "A30:D30", "A39:D39", "A24:D24", "C9:D9", "A49:D49", "A51:D51", "A36:D36", "A1:D1", "C12:D12", "A45:D45", "C11:D11", "A54:D54", "A25:D25", "A41:D41", "A46:D46", "C8:D8", "A37:D37", "A18:D18", "A27:D27", "A56:D56", "C7:D7", "A50:D50", "A21:D21", "A55:D55", "A57:D57", "C13:D13", "A2:D2", "A33:D33", "A47:D47", "A42:D42", "A32:D32"],
        headers: [
        { row: 1, values: ["NIRF ENGINEERING \u2013 CONSOLIDATED TLR DATA COLLECTION", "", "", ""] },
        { row: 2, values: ["Institution-wide workbook | TLR = SS (20) + FSR (30) + FQE (20) + FRU (30) | For circulation to departments and central sections", "", "", ""] },
        { row: 4, values: ["Section", "What to enter / responsibility", "Key control", ""] },
        { row: 5, values: ["Purpose", "Collect primary data for all four Teaching, Learning & Resources (TLR) components in one institution-wide workbook.", "Department and section inputs must be consolidated without duplication.", ""] }
      ]
      },
      "SS UG-PG Data": {
        name: "SS UG-PG Data",
        dimensions: "A1:N40",
        maxRow: 40,
        maxColumn: 14,
        formulaCount: 0,
        mergedRanges: ["A2:N2", "A1:N1"],
        headers: [
        { row: 1, values: ["TLR \u2013 A. STUDENT STRENGTH (SS): UG & PG PROGRAMMES", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["One row per distinct UG/PG programme. Enter approved intake and actual enrolled headcount across all years for the reporting academic year.", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Programme Name", "Programme Code", "Level (UG/PG)", "Degree / Programme Type", "Academic Year", "Approved Intake (NT)", "Total Enrolled \u2013 All Years (NE)", "Evidence Reference (DTE, VTU, AICTE Reference)", "Data Compiler", "HOD Verification", "Verification Date", "Remarks"] },
        { row: 5, values: ["1", "CSE", "B.E. CSE", "E158CS", "UG", "B.E. / B.Tech.", "2025-26", "180", "585", "AICTE", "Harish H K", "", "", ""] }
      ]
      },
      "SS PhD Data": {
        name: "SS PhD Data",
        dimensions: "A1:N250",
        maxRow: 250,
        maxColumn: 14,
        formulaCount: 0,
        mergedRanges: ["A2:N2", "A1:N1"],
        headers: [
        { row: 1, values: ["TLR \u2013 A. STUDENT STRENGTH (SS): Ph.D. SCHOLARS", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["One row per doctoral scholar. Mark inclusion in Np only after applying the NIRF definition and approved cut-off for the relevant cycle.", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department / Research Centre", "Scholar Name / Unique ID", "Mode", "Research Programme / Discipline", "Date of Admission", "Admission Academic Year", "Status at Previous AY End", "Include in Np? (Yes/No)", "Evidence Reference", "Data Compiler", "Research Coordinator Verification", "Verification Date", "Remarks"] },
        { row: 5, values: ["1", "MRF", "VINAYASHREE  A  S", "Part-time", "CSE", "2026-10-28 00:00:00", "2026-27", "Active", "Yes", "YES", "GAGAN P", "VERIFIED", "2026-11-17 00:00:00", ""] }
      ]
      },
      "Faculty Master": {
        name: "Faculty Master",
        dimensions: "A1:X504",
        maxRow: 504,
        maxColumn: 24,
        formulaCount: 500,
        mergedRanges: ["A2:X2", "A1:X1"],
        headers: [
        { row: 1, values: ["TLR \u2013 B & C. COMMON FACULTY MASTER: FSR AND FQE", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["HR and departments jointly complete one row per faculty member. This single master register drives both FSR and FQE summary calculations; do not duplicate faculty across departments.", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department (Administrative Mapping)", "Faculty Name", "Employee ID", "Designation", "Appointment Type (Regular/Contract/Ad-hoc)", "Full-time? (Yes/No)", "Date of Joining", "Date of Relieving", "Highest Qualification", "Qualification Discipline", "Ph.D. or Equivalent? (Yes/No)", "M.E./M.Tech.? (Yes/No)", "Taught Semester 1? (Yes/No)", "Taught Semester 2? (Yes/No)", "Academic Year Considered"] },
        { row: 5, values: ["1", "CSE", "Dr. Murali S", "CSTS14", "Professor", "Regular", "Yes", "2012-01-08 00:00:00", "", "Ph.D", "Computer Science & Engineering", "Yes", "Yes", "Yes", "Yes", "2025-26"] }
      ]
      },
      "FSR Denominator_Locked": {
        name: "FSR Denominator_Locked",
        dimensions: "A1:D9",
        maxRow: 9,
        maxColumn: 4,
        formulaCount: 3,
        mergedRanges: ["A1:D1", "B9:D9", "A2:D2"],
        headers: [
        { row: 1, values: ["TLR \u2013 B. FSR: STUDENT DENOMINATOR", "", "", ""] },
        { row: 2, values: ["N = NT + Np. Values are linked from the SS worksheets to avoid re-entry and inconsistent totals.", "", "", ""] },
        { row: 4, values: ["Component", "Value", "Source / calculation", "Verification / remarks"] },
        { row: 5, values: ["NT \u2013 Total approved UG/PG intake", "=SUM('SS UG-PG Data'!H5:H22)", "Linked total from SS UG-PG Data", ""] }
      ]
      },
      "FRU Data": {
        name: "FRU Data",
        dimensions: "A1:H17",
        maxRow: 17,
        maxColumn: 8,
        formulaCount: 9,
        mergedRanges: ["C11:H11", "C10:H10", "B17:H17", "A2:H2", "C9:H9", "A1:H1"],
        headers: [
        { row: 1, values: ["TLR \u2013 D. FINANCIAL RESOURCES AND UTILISATION (FRU)", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Accounts/Finance section to provide engineering-discipline-only figures for the previous three financial years. Enter audited/verified values in INR.", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Financial Year", "Capital Expenditure (INR) \u2013 eligible engineering discipline", "Exclude new-building construction? (Confirmed Yes/No)", "Operational / Recurring Expenditure (INR) \u2013 eligible engineering discipline", "Exclude hostel & allied-services maintenance? (Confirmed Yes/No)", "Engineering Student Count for Year", "Capital per Student (Formula)", "Operational per Student (Formula)"] },
        { row: 5, values: ["Previous FY 1 (oldest)", "2500000", "yes", "1650000", "yes", "525", "=IFERROR(B5/F5,0)", "=IFERROR(D5/F5,0)"] }
      ]
      },
      "TLR Dashboard": {
        name: "TLR Dashboard",
        dimensions: "A1:E33",
        maxRow: 33,
        maxColumn: 5,
        formulaCount: 23,
        mergedRanges: ["A2:E2", "A1:E1", "B28"],
        headers: [
        { row: 1, values: ["NIRF ENGINEERING \u2013 TLR INSTITUTIONAL CONSOLIDATION DASHBOARD", "", "", "", ""] },
        { row: 2, values: ["Live summary of SS, FSR, FQE and FRU primary data. Scores marked pending require official NIRF functions or institutional inputs.", "", "", "", ""] },
        { row: 4, values: ["TLR Component", "Primary data / indicator", "Consolidated value", "Marks available", "Score / status"] },
        { row: 5, values: ["A. Student Strength (SS)", "NT \u2013 approved UG/PG intake", "=SUM('SS UG-PG Data'!H5:H22)", "20", "Pending NIRF f(NT, NE), f(Np)"] }
      ]
      },
    }
  },
  "RP": {
    code: "RP",
    name: "NIRF Engineering RP Research Professional Practice Data Collection",
    weightage: 30,
    filename: "2. NIRF_Engineering_RP_Research_Professional_Practice_Data_Collection.xlsx",
    sheetCount: 9,
    formulaCount: 25,
    sheets: {
      "Read Me": {
        name: "Read Me",
        dimensions: "A1:D54",
        maxRow: 54,
        maxColumn: 4,
        formulaCount: 0,
        mergedRanges: ["A23:D23", "C6:D6", "A22:D22", "C15:D15", "A35:D35", "A53:D53", "A20:D20", "C5:D5", "A38:D38", "A29:D29", "C14:D14", "A52:D52", "A43:D43", "A19:D19", "A28:D28", "A44:D44", "A40:D40", "A31:D31", "C10:D10", "C16:D16", "A34:D34", "A48:D48", "A30:D30", "A39:D39", "A24:D24", "C9:D9", "A49:D49", "A51:D51", "A36:D36", "A1:D1", "C12:D12", "A45:D45", "C11:D11", "A54:D54", "A25:D25", "A41:D41", "C17:D17", "A46:D46", "C8:D8", "A37:D37", "A27:D27", "C7:D7", "A50:D50", "A26:D26", "A21:D21", "C13:D13", "A2:D2", "A33:D33", "A47:D47", "A42:D42", "A32:D32"],
        headers: [
        { row: 1, values: ["NIRF ENGINEERING \u2013 RESEARCH & PROFESSIONAL PRACTICE (RP)", "", "", ""] },
        { row: 2, values: ["Institution-wide primary-data collection workbook | RP = PU (35) + QP (40) + IPR (15) + FPPP (10)", "", "", ""] },
        { row: 4, values: ["Component / item", "Data to be collected and responsibility", "Important control / evidence", ""] },
        { row: 5, values: ["Purpose", "Collect institution-level and department-wise source data for publications, publication quality, patents, research funding and consultancy.", "Use the reporting period and definitions notified by the Institute NIRF Coordinator.", ""] }
      ]
      },
      "FRQ Faculty Base": {
        name: "FRQ Faculty Base",
        dimensions: "A1:J7",
        maxRow: 7,
        maxColumn: 10,
        formulaCount: 6,
        mergedRanges: ["A1:J1", "A2:J2"],
        headers: [
        { row: 1, values: ["RP \u2013 FRQ: FACULTY DENOMINATOR BASE", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Complete centrally using the faculty and student bases accepted under the current NIRF methodology. FRQ = maximum of nominal faculty at 1:15 or available faculty.", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Reporting Academic Year", "Total UG/PG/other student number used for FRQ (confirm definition)", "Nominal faculty at 1:15 (students \u00f7 15)", "Available faculty count used by NIRF", "FRQ = MAX(nominal, available)", "Faculty data source / reference of departmental Document", "Student data source / reference of Departmental Document", "Verified by", "Verification date", "Remarks"] },
        { row: 5, values: ["616", "=IFERROR(A5/15,0)", "20", "=MAX(B5,C5)", "File A-1", "Criteria- 4 file", "", "", "", ""] }
      ]
      },
      "Publications PU": {
        name: "Publications PU",
        dimensions: "A1:R1004",
        maxRow: 1004,
        maxColumn: 18,
        formulaCount: 0,
        mergedRanges: ["A2:R2", "A1:R1"],
        headers: [
        { row: 1, values: ["RP \u2013 A. COMBINED METRIC FOR PUBLICATIONS (PU)", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["One row per publication. Use third-party source records and enter the weighted publication value only where the accepted source provides it.", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Publication Title", "DOI / Persistent Identifier", "Publication Type", "Journal / Conference / Source (Name of the Journal?Conference/ Proceedings/ Book Title/ Publisher)", "Authors (as published)", "MIT Mysore Author(s)", "Publication Year", "Third-party Index / Database", "Third-party Record ID / URL (Scopus EID/ Direct Scopus record link, Accession Number / Direct WoS record link, DOI, Document ID/ Direct IEEE Xplore link)", "NIRF-Eligible Publication Weight (as per applicable methodology) (source-reported)", "Included in P? (Yes/No)", "Retraction Status", "Evidence / Source Export Reference", "Verified by Department"] },
        { row: 5, values: ["1", "CSE", "Hybrid Ensemble LSTM Framework for crop yield prediction using ground based sensor data", "doi.org/10.1051/itmconf/20269003011", "Conference", "ITM Web of Conferences", "Prof.Ambika K B, Dr.Prema N S ", "Ambika K B", "2025-26", "Web of Science", "https://www.itm-conferences.org/articles/itmconf/pdf/2026/10/itmconf_ic3aid2026_03011.pdf", "yes", "yes", "No", "yes", "yes"] }
      ]
      },
      "Retractions": {
        name: "Retractions",
        dimensions: "A1:K74",
        maxRow: 74,
        maxColumn: 11,
        formulaCount: 0,
        mergedRanges: ["A2:K2", "A1:K1"],
        headers: [
        { row: 1, values: ["RP \u2013 PU/QP: RETRACTED PUBLICATIONS AND CITATIONS", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Record each retracted publication once. Enter citation-count information for the QP reporting period in the Quality QP sheet.", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Publication Title", "DOI / Identifier", "Original Publication Year", "Retraction Date", "Retraction Notice / Source", "Included in Pret? (Yes/No)", "Third-party Evidence Reference", "Verified by", "Remarks"] },
        { row: 5, values: ["1", "", "", "", "", "", "", "", "", "", ""] }
      ]
      },
      "Quality QP": {
        name: "Quality QP",
        dimensions: "A1:J13",
        maxRow: 13,
        maxColumn: 10,
        formulaCount: 3,
        mergedRanges: ["A1:J1", "B13:J13", "A2:J2"],
        headers: [
        { row: 1, values: ["RP \u2013 B. COMBINED METRIC FOR QUALITY OF PUBLICATIONS (QP)", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Enter institution-level third-party metrics for each of the previous three years. Follow the accepted source's definition of TOP25P and Cret.", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Year / Reporting Period", "Total Citation Count (CC) \u2013 third-party source", "Top 25 Percentile Citation Metric (TOP25P) \u2013 third-party source", "Retracted Citation Count (Cret)", "Source / Database", "Institution Profile / ID", "Data Retrieval Date", "Report / Export Reference", "Verified by", "Remarks"] },
        { row: 5, values: ["Previous Year 1 (oldest)", "94", "94", "0", "Scopus", "CSTS14", "", "", "", ""] }
      ]
      },
      "Patents IPR": {
        name: "Patents IPR",
        dimensions: "A1:R54",
        maxRow: 54,
        maxColumn: 18,
        formulaCount: 0,
        mergedRanges: ["A2:R2", "A1:R1"],
        headers: [
        { row: 1, values: ["RP \u2013 C. IPR AND PATENTS: PUBLISHED AND GRANTED", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["One row per patent family/application. Mark publication and grant events separately where they occurred in the previous three years.", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department / Research Centre", "Patent Title", "Application Number", "Publication Number", "Grant Number", "Inventor(s)", "Patent Applicant / Assignee", "Filing Date", "Publication Date", "Grant Date", "Published in Previous 3 Years? (Yes/No)", "Granted in Previous 3 Years? (Yes/No)", "Patent Office / Jurisdiction", "Official Status", "Evidence Reference"] },
        { row: 5, values: ["1", "CSE", "Smart voice assistant learning device for visually impaired students", "407129-001", "", "407129-001", "Akshath M J, Radhika M N, Bharath M R", "Akshath M J", "2024-02-09 00:00:00", "", "2024-04-05 00:00:00", "Yes", "Yes", "Design office kolkata", "Granted", "Certificate"] }
      ]
      },
      "Research Funding": {
        name: "Research Funding",
        dimensions: "A1:O24",
        maxRow: 24,
        maxColumn: 15,
        formulaCount: 0,
        mergedRanges: ["A1:O1", "A2:O2"],
        headers: [
        { row: 1, values: ["RP \u2013 D. FPPP: RESEARCH FUNDING RECEIPTS", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Record each eligible receipt transaction for the previous three financial years. Enter amounts actually received, not sanctioned or committed amounts.", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Name of the PI", "Project Title", "Funding Agency", "Sanction / Project ID", "Project Period", "Financial Year of Receipt", "Amount Actually Received (INR)", "Receipt Date", "Bank / Ledger Voucher Reference", "Funding Type", "Evidence Reference", "Verified by Accounts", "Remarks"] },
        { row: 5, values: ["1", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] }
      ]
      },
      "Consultancy": {
        name: "Consultancy",
        dimensions: "A1:M24",
        maxRow: 24,
        maxColumn: 13,
        formulaCount: 0,
        mergedRanges: ["A2:M2", "A1:M1"],
        headers: [
        { row: 1, values: ["RP \u2013 D. FPPP: CONSULTANCY RECEIPTS", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Record each eligible consultancy receipt transaction for the previous three financial years. Enter amounts actually received, not contract value or billed amount.", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Consultant Name", "Consultancy Project / Assignment", "Client Organisation", "Agreement / Work Order ID", "Financial Year of Receipt", "Amount Actually Received (INR)", "Receipt Date", "Bank / Ledger Voucher Reference", "Evidence Reference", "Verified by Accounts / Consultancy Cell", "Remarks"] },
        { row: 5, values: ["1", "CSE", "INDEAMINDS ", "MRF WEB PORTAL", "MITM", "", "", "", "", "", "", "", ""] }
      ]
      },
      "RP Summary": {
        name: "RP Summary",
        dimensions: "A1:E30",
        maxRow: 30,
        maxColumn: 5,
        formulaCount: 16,
        mergedRanges: ["A2:E2", "A1:E1", "B30:E30"],
        headers: [
        { row: 1, values: ["NIRF ENGINEERING \u2013 RP INSTITUTIONAL SUMMARY", "", "", "", ""] },
        { row: 2, values: ["Consolidated raw indicators and score inputs for RP = PU (35) + QP (40) + IPR (15) + FPPP (10). Apply only official NIRF normalization functions.", "", "", "", ""] },
        { row: 4, values: ["Component", "Indicator", "Consolidated value", "Marks available", "Calculation / status"] },
        { row: 5, values: ["PU", "P \u2013 weighted publications", "=SUMIFS('Publications PU'!L5:L1004,'Publications PU'!M5:M1004,\\\"Yes\\\")", "35", "Sum of source-reported weights for included publications"] }
      ]
      },
    }
  },
  "GO": {
    code: "GO",
    name: "NIRF Engineering GO Graduation Outcome Data Collection",
    weightage: 20,
    filename: "3. NIRF_Engineering_GO_Graduation_Outcome_Data_Collection.xlsx",
    sheetCount: 6,
    formulaCount: 1676,
    sheets: {
      "Read Me": {
        name: "Read Me",
        dimensions: "A1:D40",
        maxRow: 40,
        maxColumn: 4,
        formulaCount: 0,
        mergedRanges: ["A23:D23", "A17:D17", "C6:D6", "A22:D22", "C15:D15", "A35:D35", "A20:D20", "A38:D38", "C5:D5", "A29:D29", "C14:D14", "A19:D19", "A28:D28", "A40:D40", "A31:D31", "C10:D10", "A34:D34", "A30:D30", "A39:D39", "A24:D24", "C9:D9", "A36:D36", "A1:D1", "C12:D12", "C11:D11", "A25:D25", "A16:D16", "C8:D8", "A37:D37", "A18:D18", "A27:D27", "C7:D7", "A26:D26", "A21:D21", "C13:D13", "A33:D33", "A2:D2", "A32:D32"],
        headers: [
        { row: 1, values: ["NIRF ENGINEERING \u2013 GRADUATION OUTCOME (GO)", "", "", ""] },
        { row: 2, values: ["Institution-wide data collection workbook | GO = GPH (40) + GUE (15) + GMS (25) + GPHD (20)", "", "", ""] },
        { row: 4, values: ["Component", "Data requirement / responsible section", "Important definition / control", ""] },
        { row: 5, values: ["Purpose", "Collect programme-wise primary data for placement, higher studies, university examination results, median salary and Ph.D. graduations.", "Use the three academic years and cut-off rules prescribed for the current NIRF cycle.", ""] }
      ]
      },
      "GPH Placement Higher Studies": {
        name: "GPH Placement Higher Studies",
        dimensions: "A1:O800",
        maxRow: 800,
        maxColumn: 15,
        formulaCount: 1592,
        mergedRanges: ["A1:O1", "A2:O2"],
        headers: [
        { row: 1, values: ["GO \u2013 A. PLACEMENT AND HIGHER STUDIES (GPH)", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Enter one row per programme per graduating cohort for each of the previous three years. Use unique student headcounts and a consistent eligible graduating cohort denominator.", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Programme", "Level (UG/PG)", "Academic Year / Graduating Cohort", "Total Graduating Students (denominator)", "Students Placed (unique headcount)", "Placement % (Np)", "Students Selected for Higher Studies (unique headcount)", "Higher Studies % (Nhs)", "Placement Evidence Reference", "Higher Studies Evidence Reference", "Verified by T&P / HOD", "Verification Date", "Remarks"] },
        { row: 5, values: ["1", "CSE", "B.E. CSE", "UG", "2025-26", "203", "87", "=IFERROR(G5/F5*100,0)", "15", "=IFERROR(I5/F5*100,0)", "", "", "", "", ""] }
      ]
      },
      "GUE Exam Results": {
        name: "GUE Exam Results",
        dimensions: "A1:M74",
        maxRow: 74,
        maxColumn: 13,
        formulaCount: 70,
        mergedRanges: ["A2:M2", "A1:M1"],
        headers: [
        { row: 1, values: ["GO \u2013 B. UNIVERSITY EXAMINATIONS (GUE)", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Enter one row per programme and cohort/year for each of the previous three years. Count students passing within the stipulated programme duration.", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Programme", "Level (UG/PG)", "Academic Year / Examination Cohort", "Approved Intake for Cohort", "No. of Students Passing in Stipulated Time", "Pass Percentage (Ng)", "Examination / Result Reference of VTU/ COE", "Verified by Exam Section", "HOD Verification", "Verification Date", "Remarks"] },
        { row: 5, values: ["1", "CSE", "B.E. CSE", "UG", "2025-26", "203", "199", "=IFERROR(G5/F5*100,0)", "VTU", "", "", "", ""] }
      ]
      },
      "GMS Median Salary": {
        name: "GMS Median Salary",
        dimensions: "A1:N992",
        maxRow: 992,
        maxColumn: 14,
        formulaCount: 0,
        mergedRanges: ["A2:N2", "A1:N1"],
        headers: [
        { row: 1, values: ["GO \u2013 C. MEDIAN SALARY (GMS)", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Enter one row per eligible placed graduate for each of the previous three years. Use annual salary/CTC in INR and anonymised student identifiers. Restrict access to this sheet.", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Programme", "Level (UG/PG)", "Graduating Academic Year", "Student USN", "Employer", "Annual Salary / CTC (INR)", "Salary Basis (Annual CTC / Other)", "Placement Verified? (Yes/No)", "Offer / Appointment Evidence Reference", "Verified by T&P", "Verification Date", "Remarks"] },
        { row: 5, values: ["1", "CSE", "B.E. CSE", "UG", "2025-26", "4mh22cs125", "code young", "8.3", "", "Yes", "Yes", "", "", ""] }
      ]
      },
      "GPHD PhD Graduates": {
        name: "GPHD PhD Graduates",
        dimensions: "A1:O74",
        maxRow: 74,
        maxColumn: 15,
        formulaCount: 0,
        mergedRanges: ["A1:O1", "A2:O2"],
        headers: [
        { row: 1, values: ["GO \u2013 D. NUMBER OF Ph.D. STUDENTS GRADUATED (GPHD)", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Enter one row per Ph.D. degree awarded during the previous three years. Reconcile the list with approved Annual Reports and Convocation Reports.", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Department", "Research Centre", "Scholar Name ", "Scholar ID/ USN", "Research Area / Programme", "Ph.D. Award Year", "Date of Degree Award", "Included in Previous 3 Years? (Yes/No)", "Convocation / Annual Report Reference", "University / Awarding Authority", "If Others, Specify University Name", "Verified by Research / Registrar", "Verification Date", "Remarks"] },
        { row: 5, values: ["1", "CSE", "CSE", "Aghughasi victor Lkechukwu", "", "Medical Imaging", "2024-25", "2025-01-18 00:00:00", "Yes", "Convocation Certificate", "University of Mysore", "", "", "", ""] }
      ]
      },
      "GO Summary": {
        name: "GO Summary",
        dimensions: "A1:E22",
        maxRow: 22,
        maxColumn: 5,
        formulaCount: 14,
        mergedRanges: ["A2:E2", "A1:E1", "B22:E22"],
        headers: [
        { row: 1, values: ["NIRF ENGINEERING \u2013 GRADUATION OUTCOME (GO) SUMMARY", "", "", "", ""] },
        { row: 2, values: ["Institutional consolidation | GO = GPH (40) + GUE (15) + GMS (25) + GPHD (20). Verify official reporting rules and conversion functions before sign-off.", "", "", "", ""] },
        { row: 4, values: ["Component", "Indicator", "Consolidated value", "Marks available", "Calculation / status"] },
        { row: 5, values: ["GPH", "Graduating students (3-year total)", "=SUM('GPH Placement Higher Studies'!F5:F304)", "40", "Sum of programme/cohort graduating denominators; check for non-duplicated cohorts"] }
      ]
      },
    }
  },
  "OI": {
    code: "OI",
    name: "NIRF Engineering OI Outreach Inclusivity Data Collection",
    weightage: 10,
    filename: "4. NIRF_Engineering_OI_Outreach_Inclusivity_Data_Collection.xlsx",
    sheetCount: 7,
    formulaCount: 36,
    sheets: {
      "Read Me": {
        name: "Read Me",
        dimensions: "A1:F50",
        maxRow: 50,
        maxColumn: 6,
        formulaCount: 0,
        mergedRanges: ["A41:F41", "A46:F46", "A37:F37", "A27:F27", "A45:E45", "A50:F50", "A18:F18", "A26:F26", "A21:F21", "A33:F33", "A2:F2", "A47:F47", "A5:F5", "A23:F23", "A22:F22", "A17:F17", "A35:F35", "A20:F20", "A29:F29", "A43:F43", "A38:F38", "A28:F28", "A19:F19", "A44:F44", "A42:E42", "A31:F31", "A40:F40", "A32:E32", "A34:F34", "A48:F48", "A30:F30", "A39:F39", "A24:F24", "A49:F49", "A36:F36", "A1:F1", "A25:F25"],
        headers: [
        { row: 1, values: ["NIRF ENGINEERING \u2013 OUTREACH & INCLUSIVITY (OI)", "", "", "", "", ""] },
        { row: 2, values: ["Institutional primary-data collection workbook | OI = RD (30) + WD (30) + ESCS (20) + PCS (20) | Ranking weight: 0.10", "", "", "", "", ""] },
        { row: 4, values: ["Purpose", "", "", "", "", ""] },
        { row: 5, values: ["Collect, validate and consolidate primary data for the four OI components using the definitions and formulas supplied.", "", "", "", "", ""] }
      ]
      },
      "RD Student Origin": {
        name: "RD Student Origin",
        dimensions: "A1:P504",
        maxRow: 504,
        maxColumn: 16,
        formulaCount: 6,
        mergedRanges: ["A2:G2", "A1:G1", "L13:P15"],
        headers: [
        { row: 1, values: ["RD \u2013 REGION DIVERSITY", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["One row per currently enrolled student in the applicable NIRF reference year. Use anonymised student IDs in the circulated workbook.", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["USN", "Programme", "Level (UG/PG/PhD)", "Year of Study ", "Semester", "Origin category (Indian/Foreign)", "Name of the State/UT (Indian students)", "Name of the Country (foreign students)", "Basis/source for origin classification", "Document Reference", "", "RD calculations", "", "", "", ""] },
        { row: 5, values: ["4MH23CS170", "B.E. CSE", "UG", "IV", "VII", "Indian", "Haryana", "", "Permanent Residential Address", "Criteria 4", "", "Total enrolled students", "=COUNTA(A5:A504)", "", "", ""] }
      ]
      },
      "WD Student Gender": {
        name: "WD Student Gender",
        dimensions: "A1:J498",
        maxRow: 498,
        maxColumn: 10,
        formulaCount: 4,
        mergedRanges: ["A2:G2", "A1:G1"],
        headers: [
        { row: 1, values: ["WD \u2013 WOMEN STUDENTS", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["One row per enrolled student for the same reference year used in RD.", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["USN", "Programme", "Level (UG/PG/PhD)", "Year of Study", "Semester ", "Gender as recorded in official MIS", "Source / report reference", "", "WD student calculations", ""] },
        { row: 5, values: ["4MH23CS001", "B.E. CSE", "UG", "IV", "VII", "Woman", "", "", "Total students", "=COUNTA(A5:A498)"] }
      ]
      },
      "WD Faculty Leadership": {
        name: "WD Faculty Leadership",
        dimensions: "A1:K56",
        maxRow: 56,
        maxColumn: 11,
        formulaCount: 5,
        mergedRanges: ["A2:F2", "A1:F1"],
        headers: [
        { row: 1, values: ["WD \u2013 WOMEN FACULTY & LEADERSHIP", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Enter each faculty member once. Record leadership role separately to avoid counting the same person twice in the faculty denominator.", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Faculty ID ", "Department", "Appointment category", "Gender as recorded in HR", "Included in faculty denominator? (Yes/No)", "Senior administrative role (if any)", "Role effective date / period", "HR source / order reference", "", "WD faculty calculations", ""] },
        { row: 5, values: ["CSTS52", "CSE", "Regular", "Woman", "Yes", "None", "", "", "", "Faculty denominator", "=COUNTIF(E5:E56,\\\"Yes\\\")"] }
      ]
      },
      "ESCS Fee Reimbursement": {
        name: "ESCS Fee Reimbursement",
        dimensions: "A1:O878",
        maxRow: 878,
        maxColumn: 15,
        formulaCount: 3,
        mergedRanges: ["A2:F2", "A1:F1", "L11:O14"],
        headers: [
        { row: 1, values: ["ESCS \u2013 FULL TUITION FEE REIMBURSEMENT", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["One row per UG student. Count only students receiving full tuition-fee reimbursement from the institution, subject to current NIRF instructions.", "", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Student ID (masked)", "Programme", "Academic year", "UG year of Study", "Annual tuition fee (\u20b9)", "Institution tuition reimbursement (\u20b9)", "Reimbursement type", "Full tuition reimbursed by institution? (Yes/No)", "Approval / scholarship order reference", "Accounts / student MIS source", "", "ESCS calculations", "", "", ""] },
        { row: 5, values: ["4MH25CS039", "B.E. CSE", "2025-26", "1", "90000", "45000", "50% of the tution fee  payed by college", "no", "MITM", "", "", "Total UG students", "=COUNTIF(B5:B504,\\\"<>\\\")", "", ""] }
      ]
      },
      "PCS Facilities Checklist": {
        name: "PCS Facilities Checklist",
        dimensions: "A1:N17",
        maxRow: 17,
        maxColumn: 14,
        formulaCount: 5,
        mergedRanges: ["A2:F2", "K12:N15", "A1:F1"],
        headers: [
        { row: 1, values: ["PCS \u2013 FACILITIES FOR PHYSICALLY CHALLENGED STUDENTS", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Editable evidence checklist. Replace/add items to match the exact prescribed NIRF questionnaire for the applicable cycle.", "", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Facility / accessibility provision", "What to verify / expected evidence", "Applicable? (Yes/No)", "Available & functional? (Yes/No/Partial)", "Location / coverage", "Evidence reference / file name", "Verification date & verifier", "Remarks / corrective action", "", "PCS checklist calculation", "", "", ""] },
        { row: 5, values: ["1", "Barrier-free access / step-free route", "Continuous accessible route from campus entry to key academic/admin facilities; site plan and photographs.", "Yes", "Yes", "Ground Floor", "", "", "", "", "Applicable facilities", "=COUNTIF(D5:D17,\\\"Yes\\\")", "", ""] }
      ]
      },
      "OI Summary": {
        name: "OI Summary",
        dimensions: "A1:F29",
        maxRow: 29,
        maxColumn: 6,
        formulaCount: 13,
        mergedRanges: ["A2:F2", "B28:D28", "A1:F1", "B26:D26", "B27:D27", "B29:D29", "B25:D25"],
        headers: [
        { row: 1, values: ["OI \u2013 INSTITUTIONAL CONSOLIDATION", "", "", "", "", ""] },
        { row: 2, values: ["Review raw data outputs, validate against source records and enter official normalized component scores only where required.", "", "", "", "", ""] },
        { row: 4, values: ["Component / indicator", "Raw value / ratio", "Score (marks)", "Method / validation note", "", ""] },
        { row: 5, values: ["RD \u2013 other-state student fraction", "='RD Student Origin'!M8", "", "Use official prescribed RD formula and definition; provisional raw score in RD sheet excludes home state.", "", ""] }
      ]
      },
    }
  },
  "PR": {
    code: "PR",
    name: "NIRF Engineering PR Perception Data Collection",
    weightage: 10,
    filename: "5. NIRF_Engineering_PR_Perception_Data_Collection.xlsx",
    sheetCount: 7,
    formulaCount: 10,
    sheets: {
      "Read Me": {
        name: "Read Me",
        dimensions: "A1:E33",
        maxRow: 33,
        maxColumn: 5,
        formulaCount: 0,
        mergedRanges: ["A21:E21", "A30:E30", "A29:E29", "A20:E20", "A24:E24", "A2:E2", "A26:E26", "A25:E25", "A28:E28", "A14:E16", "A19:E19", "A33:E33", "A1:E1", "A23:E23", "A32:E32", "A31:E31", "A22:E22", "A27:E27"],
        headers: [
        { row: 1, values: ["NIRF ENGINEERING \u2013 PERCEPTION (PR)", "", "", "", ""] },
        { row: 2, values: ["Institutional stakeholder intelligence and survey-readiness workbook | PR = 100 marks | Ranking weight = 0.10", "", "", "", ""] },
        { row: 4, values: ["Worksheet", "Suggested owner", "Purpose / data to maintain", "Key control", "Output"] },
        { row: 5, values: ["Stakeholder Universe", "Training & Placement / Alumni / Industry Relations / IQAC", "Maintain a broad, balanced and periodically refreshed list of employers, professionals from reputed organisations and academic peers.", "Use legitimate professional contact details; record source and last-verified date. Do not imply that inclusion guarantees a survey invitation or response.", "Structured stakeholder directory"] }
      ]
      },
      "Stakeholder Universe": {
        name: "Stakeholder Universe",
        dimensions: "A1:M504",
        maxRow: 504,
        maxColumn: 13,
        formulaCount: 0,
        mergedRanges: ["A2:M2", "A1:M1"],
        headers: [
        { row: 1, values: ["STAKEHOLDER UNIVERSE", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Master register for broad coverage across employers, professionals and academic peers.", "", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Stakeholder ID", "Stakeholder category", "Name", "Designation / role", "Organisation / institution", "Sector / discipline", "Region / state / country", "Organisation type", "Professional relevance / relationship", "Official work email / contact", "Source of contact", "Last verified date", "Status / notes"] },
        { row: 5, values: ["radhikakr2005@gmail.com", "Industry professional", " Ms. Radhika K", "Specialist", "Infosys, Mysore ", "Industry ", "Mysore", "Private sector", "Links", "9880118851", "Mobile", "2026-07-30 00:00:00", "Active"] }
      ]
      },
      "Employer Professional Contacts": {
        name: "Employer Professional Contacts",
        dimensions: "A1:L304",
        maxRow: 304,
        maxColumn: 12,
        formulaCount: 0,
        mergedRanges: ["A2:L2", "A1:L1"],
        headers: [
        { row: 1, values: ["EMPLOYER & PROFESSIONAL CONTACTS", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Detailed employer/professional register; one row per individual contact.", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Contact ID", "Organisation", "Name", "Designation", "Sector / industry", "Organisation type", "Region", "Role in recruitment / professional practice", "Relationship basis / source", "Official work contact", "Last interaction date", "Verification status"] },
        { row: 5, values: ["vinay@tejaspro.com", "TejasPro", "Vinay ", "CEO", "Industry", "Private sector", "Bengaluru", "CEO", "", "9513077230", "2026-11-16 00:00:00", "Verified"] }
      ]
      },
      "Academic Peer Contacts": {
        name: "Academic Peer Contacts",
        dimensions: "A1:L304",
        maxRow: 304,
        maxColumn: 12,
        formulaCount: 0,
        mergedRanges: ["A2:L2", "A1:L1"],
        headers: [
        { row: 1, values: ["ACADEMIC PEER CONTACTS", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Academic contacts across institutions, disciplines and regions; one row per individual.", "", "", "", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Contact ID", "Name", "Designation / academic role", "Institution", "Department / discipline", "Institution type", "Region / state / country", "Academic / research expertise", "Professional basis / source", "Official work contact", "Last verified date", "Status"] },
        { row: 5, values: ["suriakls@gmail.com", "Dr. Suresh L", "Professor and HOD", "RNS Institute of Technology ", "Education", "Engineering college", "Bangalore", "Research Expertise", "Institutional Website", "9686001199", "2026-07-30 00:00:00", "Verified"] }
      ]
      },
      "Update Verification Log": {
        name: "Update Verification Log",
        dimensions: "A1:I204",
        maxRow: 204,
        maxColumn: 9,
        formulaCount: 0,
        mergedRanges: ["A1:I1", "A2:I2"],
        headers: [
        { row: 1, values: ["UPDATE & VERIFICATION LOG", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Maintain a traceable record of stakeholder-list maintenance and data quality reviews.", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Review ID", "Review date", "Reviewer", "Stakeholder ID", "Action (Add/Verify/Update/Deactivate)", "Field(s) checked / changed", "Verification source", "Next review due", "Remarks / approval"] }
      ]
      },
      "Survey Readiness Evidence": {
        name: "Survey Readiness Evidence",
        dimensions: "A1:I14",
        maxRow: 14,
        maxColumn: 9,
        formulaCount: 0,
        mergedRanges: ["A1:I1", "A2:I2"],
        headers: [
        { row: 1, values: ["SURVEY READINESS & INSTITUTIONAL EVIDENCE", "", "", "", "", "", "", "", ""] },
        { row: 2, values: ["Factual institutional information and evidence that may support legitimate institutional communication.", "", "", "", "", "", "", "", ""] },
        { row: 4, values: ["Sl. No.", "Information area", "Factual information / claim to be verified", "Responsible section", "Evidence / document reference", "Last updated", "Verified by", "Verification date", "Remarks"] },
        { row: 5, values: ["1", "Institution profile", "Official name, location, autonomy/affiliation status and institutional history.", "", "", "", "", "", ""] }
      ]
      },
      "PR Summary": {
        name: "PR Summary",
        dimensions: "A1:D27",
        maxRow: 27,
        maxColumn: 4,
        formulaCount: 10,
        mergedRanges: ["A1:D1", "A18:D20", "B23:D23", "B26:D26", "B27:D27", "A2:D2", "B25:D25"],
        headers: [
        { row: 1, values: ["PR \u2013 INSTITUTIONAL COVERAGE SUMMARY", "", "", ""] },
        { row: 2, values: ["Internal monitoring only. This sheet does not calculate the official NIRF perception score.", "", "", ""] },
        { row: 4, values: ["Coverage indicator", "Count", "Target / review standard", "Interpretation / action"] },
        { row: 5, values: ["Total stakeholders in master register", "=COUNTA('Stakeholder Universe'!A5:A504)", "Periodic broadening", "Review breadth and duplicates."] }
      ]
      },
    }
  },
};
