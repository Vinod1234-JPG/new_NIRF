import type { SupabaseClient } from "@supabase/supabase-js";
import type { Category } from "./model";

/**
 * One worksheet belongs to one Faculty member per department (owner decision 2026-12-30): two people
 * filling the same sheet would mix or overwrite each other's data.
 * Returns the current holder's name for each of the given sheets that is already taken.
 */
export async function facultyHoldingSheets(
  admin: SupabaseClient,
  departmentId: string | null,
  categoryIds: string[],
  exceptUserId?: string | null
): Promise<{ holders: Map<string, string>; error: string | null }> {
  const holders = new Map<string, string>();
  if (!departmentId || categoryIds.length === 0) return { holders, error: null };
  // Disabled accounts count too: they keep their sheets and can be enabled again.
  const { data: faculty, error: memberError } = await admin
    .from("nirf_memberships")
    .select("user_id,full_name")
    .eq("role", "faculty")
    .eq("department_id", departmentId);
  if (memberError) return { holders, error: memberError.message };
  const names = new Map(
    ((faculty || []) as Array<{ user_id: string; full_name: string | null }>)
      .filter((f) => f.user_id !== exceptUserId)
      .map((f) => [f.user_id, f.full_name || "another Faculty member"])
  );
  if (names.size === 0) return { holders, error: null };
  const { data: rows, error } = await admin
    .from("nirf_assignments")
    .select("user_id,category_id")
    .in("user_id", [...names.keys()]);
  if (error) return { holders, error: error.message };
  const wanted = new Set(categoryIds);
  for (const row of (rows || []) as Array<{ user_id: string; category_id: string }>) {
    const name = names.get(row.user_id);
    if (name && wanted.has(row.category_id)) holders.set(row.category_id, name);
  }
  return { holders, error: null };
}

/** The message shown when a sheet is already with somebody else. */
export function sheetTakenMessage(holders: Map<string, string>, categories: Category[]): string {
  const list = [...holders].map(([id, name]) => {
    const sheet = categories.find((c) => c.id === id)?.name || id;
    return `"${sheet}" is already assigned to ${name}`;
  });
  const shown = list.slice(0, 5).join("; ") + (list.length > 5 ? `; and ${list.length - 5} more` : "");
  return `${shown}. One sheet can be given to only one Faculty member. Remove it from that person first. Nothing was changed.`;
}
