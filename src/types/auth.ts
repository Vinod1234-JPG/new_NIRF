export type UserRole =
  | "developer"
  | "super_admin"
  | "dean"
  | "department_admin"
  | "coordinator"
  | "faculty";

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  designation?: string;
  role: UserRole;
  departmentId?: string;
  departmentCode?: string;
  departmentName?: string;
  isActive: boolean;
  createdAt: string;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
}

export interface CoordinatorAssignment {
  id: string;
  coordinatorId: string;
  departmentId: string;
  workbookId: string;
  worksheetId?: string;
  allowedRange?: string;
  createdAt: string;
}
