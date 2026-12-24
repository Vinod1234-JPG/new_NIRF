import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

export type E2ERole = "developer" | "super_admin" | "dean" | "department_admin" | "coordinator" | "faculty";

export interface E2EAccount {
  role: E2ERole;
  email: string;
  password: string;
  userId: string;
}

export interface E2EState {
  runId: string;
  departmentId: string;
  accounts: Record<E2ERole, E2EAccount>;
}

export const ROLES: E2ERole[] = ["developer", "super_admin", "dean", "department_admin", "coordinator"];

/** Every account global-setup creates (Faculty is used by the approval-workflow tests). */
export const SETUP_ROLES: E2ERole[] = [...ROLES, "faculty"];

export const LOGIN_PATH: Record<E2ERole, string> = {
  developer: "/developer/login",
  super_admin: "/super-admin/login",
  dean: "/dean/login",
  department_admin: "/department-admin/login",
  coordinator: "/coordinator/login",
  faculty: "/faculty/login",
};

export const HOME_PATH: Record<E2ERole, string> = {
  developer: "/developer",
  super_admin: "/super-admin",
  dean: "/dean",
  department_admin: "/department-admin",
  coordinator: "/coordinator",
  faculty: "/faculty",
};

/** State file shared between global setup, tests and teardown (git-ignored). */
export const STATE_FILE = path.join(__dirname, ".state.json");

/** Loads .env.local into process.env (CI passes real env vars instead). */
function loadLocalEnv() {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

export function adminClient(): SupabaseClient {
  loadLocalEnv();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "E2E tests need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (.env.local or CI secrets)."
    );
  }
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export function readState(): E2EState {
  return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as E2EState;
}
