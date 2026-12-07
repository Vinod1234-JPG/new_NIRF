import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { loadEnvConfig } from "@next/env";
import fs from "node:fs";
import path from "node:path";

export type E2ERole = "developer" | "super_admin" | "dean" | "department_admin" | "coordinator";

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

export const LOGIN_PATH: Record<E2ERole, string> = {
  developer: "/developer/login",
  super_admin: "/super-admin/login",
  dean: "/dean/login",
  department_admin: "/department-admin/login",
  coordinator: "/coordinator/login",
};

export const HOME_PATH: Record<E2ERole, string> = {
  developer: "/developer",
  super_admin: "/super-admin",
  dean: "/dean",
  department_admin: "/department-admin",
  coordinator: "/coordinator",
};

/** State file shared between global setup, tests and teardown (git-ignored). */
export const STATE_FILE = path.join(__dirname, ".state.json");

export function adminClient(): SupabaseClient {
  loadEnvConfig(process.cwd());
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
