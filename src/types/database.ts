export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      roles: {
        Row: {
          id: string;
          name: string;
          description: string | null;
        };
        Insert: {
          id: string;
          name: string;
          description?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          description?: string | null;
        };
      };
      departments: {
        Row: {
          id: string;
          code: string;
          name: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          name: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          name?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          phone: string | null;
          designation: string | null;
          role_id: string;
          department_id: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name: string;
          phone?: string | null;
          designation?: string | null;
          role_id: string;
          department_id?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string;
          phone?: string | null;
          designation?: string | null;
          role_id?: string;
          department_id?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
      assessment_cycles: {
        Row: {
          id: string;
          name: string;
          nirf_year: number;
          academic_year: string;
          financial_year: string;
          status: "draft" | "active" | "closed" | "archived";
          cutoff_date: string | null;
          submission_deadline: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          nirf_year: number;
          academic_year: string;
          financial_year: string;
          status?: "draft" | "active" | "closed" | "archived";
          cutoff_date?: string | null;
          submission_deadline?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          nirf_year?: number;
          academic_year?: string;
          financial_year?: string;
          status?: "draft" | "active" | "closed" | "archived";
          cutoff_date?: string | null;
          submission_deadline?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      workbook_templates: {
        Row: {
          id: string;
          code: string;
          name: string;
          weightage: number;
          filename: string;
          created_at: string;
        };
      };
      worksheet_records: {
        Row: {
          id: string;
          workbook_instance_id: string;
          worksheet_definition_id: string;
          department_id: string | null;
          row_index: number;
          logical_key: string | null;
          revision_hash: string | null;
          created_by: string | null;
          updated_at: string;
        };
      };
      cell_values: {
        Row: {
          id: string;
          record_id: string;
          coordinate: string;
          raw_value: string | null;
          formatted_value: string | null;
          data_type: string;
          is_formula: boolean;
          formula_expression: string | null;
          updated_at: string;
        };
      };
      submissions: {
        Row: {
          id: string;
          cycle_id: string;
          department_id: string;
          workbook_code: string;
          status: string;
          current_revision: number;
          submitted_by: string | null;
          submitted_at: string | null;
          verified_by: string | null;
          verified_at: string | null;
          approved_by: string | null;
          approved_at: string | null;
          created_at: string;
          updated_at: string;
        };
      };
      audit_logs: {
        Row: {
          id: number;
          actor_id: string | null;
          ip_address: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          payload_diff: Json | null;
          created_at: string;
        };
      };
    };
  };
}
