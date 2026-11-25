export interface DepartmentDataSlice {
  departmentCode: string;
  studentStrengthUG: number;
  studentStrengthPG: number;
  doctoralScholars: number;
  regularFacultyCount: number;
  totalPlacements: number;
  totalHigherStudies: number;
  sponsoredResearchFunds: number;
}

export interface ConsolidatedInstitutionalReport {
  academicYear: string;
  participatingDepartments: string[];
  totalStudents: number;
  totalDoctoral: number;
  totalFaculty: number;
  facultyStudentRatio: number | null;
  totalPlacementsHigherStudies: number;
  totalResearchEarnings: number;
}

export class ConsolidationEngine {
  /**
   * Consolidate committed departmental data slices into institutional totals.
   * No human approval filter is applied; authorized committed records take effect immediately.
   * Missing faculty denominators return null (never zero or invented ratio).
   */
  static consolidate(
    slices: DepartmentDataSlice[],
    academicYear: string
  ): ConsolidatedInstitutionalReport {
    const totalStudents = slices.reduce(
      (sum, s) => sum + s.studentStrengthUG + s.studentStrengthPG,
      0
    );

    const totalDoctoral = slices.reduce((sum, s) => sum + s.doctoralScholars, 0);
    const totalFaculty = slices.reduce((sum, s) => sum + s.regularFacultyCount, 0);

    const fsr =
      totalFaculty > 0
        ? Math.round(((totalStudents + totalDoctoral) / totalFaculty) * 10) / 10
        : null;

    const totalPlacementsHigherStudies = slices.reduce(
      (sum, s) => sum + s.totalPlacements + s.totalHigherStudies,
      0
    );

    const totalResearchEarnings = slices.reduce(
      (sum, s) => sum + s.sponsoredResearchFunds,
      0
    );

    return {
      academicYear,
      participatingDepartments: slices.map((s) => s.departmentCode),
      totalStudents,
      totalDoctoral,
      totalFaculty,
      facultyStudentRatio: fsr,
      totalPlacementsHigherStudies,
      totalResearchEarnings,
    };
  }
}
