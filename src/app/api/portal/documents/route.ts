import { NextResponse } from "next/server";
import { z } from "zod";
import { identity, sameOrigin, withAdminPowers } from "@/features/portal/server";
import {
  getAdminSupabaseClient,
  isCategoryAllocatedToMembership,
  loadPipelineSettings,
  resolveCategoryMetadata,
} from "@/features/portal/custom-modules-server";
import {
  getVisibleApprovalStagesForRole,
  resolveInitialApprovalStage,
  resolveResubmitStage,
  returnedStageForRole,
} from "@/features/portal/pipeline";
import { readUploadForm } from "@/lib/upload-limit";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const preferredRegion = "bom1";

const BUCKET = "nirf-evidence";
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const MIGRATION_HINT =
  "Run the database migration 20261223000013_stepwise_approval_workflow.sql to enable document uploads.";

const uuid = z.string().uuid();
const fail = (message: string, status = 400) =>
  NextResponse.json({ error: message }, { status });

const DEPT_ROLES = new Set(["department_admin", "coordinator", "faculty"]);

/**
 * GET ?download=<id> — short-lived download link for a document the caller may see.
 */
export async function GET(request: Request) {
  const { client, membership: raw, backendConfigured, error } = await identity();
  if (!client || !raw) return fail(error || "Sign in required", backendConfigured ? 401 : 503);
  const membership = withAdminPowers(raw);
  const adminClient = getAdminSupabaseClient();
  if (!adminClient) return fail("Document storage is not configured.", 503);

  const id = new URL(request.url).searchParams.get("download") || "";
  if (!uuid.safeParse(id).success) return fail("Invalid document.");

  const { data: doc, error: docErr } = await adminClient
    .from("nirf_evidence")
    .select("id,name,storage_path,category_id,department_id,approval_stage,deleted_at")
    .eq("id", id)
    .maybeSingle();
  if (docErr) return fail(MIGRATION_HINT, 503);
  if (!doc || doc.deleted_at) return fail("Document not found.", 404);

  // Same visibility rules as records: department/assignment scope + approval level.
  if (DEPT_ROLES.has(membership.role)) {
    if (!membership.department_id || doc.department_id !== membership.department_id) {
      return fail("This document belongs to another department.", 403);
    }
    if (membership.role !== "department_admin") {
      const { data: hit } = await adminClient
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", membership.user_id)
        .eq("category_id", doc.category_id || "")
        .maybeSingle();
      if (!hit) return fail("This document is outside your assigned sheets.", 403);
    }
  }
  const visible = new Set<string>(
    membership.role === "super_admin"
      ? ["pending_super_admin", "approved"]
      : getVisibleApprovalStagesForRole(membership.role, { includeReturned: true })
  );
  if (!visible.has(doc.approval_stage)) {
    return fail("This document has not reached your approval level yet.", 403);
  }

  const signed = await adminClient.storage.from(BUCKET).createSignedUrl(doc.storage_path, 120, {
    download: doc.name,
  });
  if (signed.error || !signed.data?.signedUrl) {
    return fail("The file could not be opened from storage.", 502);
  }
  return NextResponse.redirect(signed.data.signedUrl, 302);
}

/**
 * POST multipart:
 *   file, category, cycle, note?, department? (Dean/Super Admin only)
 *   replaceId? — fix a document that was returned to you: the new file replaces it and
 *                the document restarts the full approval chain.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail("Cross-origin request denied", 403);

  const { client, membership: raw, backendConfigured, error } = await identity();
  if (!client || !raw) return fail(error || "Sign in required", backendConfigured ? 401 : 503);
  const membership = withAdminPowers(raw);

  const rl = checkRateLimit(`documents-post:${membership.user_id}`, 30, 60_000);
  if (!rl.allowed) return fail(`Rate limit exceeded. Try again in ${rl.retryAfterSec}s.`, 429);

  const adminClient = getAdminSupabaseClient();
  if (!adminClient) return fail("Document storage is not configured.", 503);

  const upload = await readUploadForm(request);
  if (upload.response) return upload.response;
  const form = upload.form;

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a file to upload.");
  if (file.size > MAX_BYTES) return fail("The document is larger than the 10 MB limit.", 413);
  if (!ALLOWED_TYPES.has(file.type)) {
    return fail("Upload a PDF, Word, Excel, PNG or JPEG document.");
  }
  const note = String(form.get("note") || "").trim().slice(0, 500) || null;
  const replaceId = String(form.get("replaceId") || "");
  const pipelineSettings = await loadPipelineSettings(adminClient, { forceFresh: true });
  const nowIso = new Date().toISOString();

  // ---- Fix a returned document ----
  if (replaceId) {
    if (!uuid.safeParse(replaceId).success) return fail("Invalid document.");
    const myReturned = returnedStageForRole(membership.role);
    const { data: existing, error: exErr } = await adminClient
      .from("nirf_evidence")
      .select("id,storage_path,cycle_id,department_id,category_id,approval_stage,submitted_role,deleted_at")
      .eq("id", replaceId)
      .maybeSingle();
    if (exErr) return fail(MIGRATION_HINT, 503);
    if (!existing || existing.deleted_at) return fail("Document not found.", 404);
    if (!myReturned || existing.approval_stage !== myReturned) {
      return fail("Only a document returned to you can be replaced.", 403);
    }
    if (DEPT_ROLES.has(membership.role) && existing.department_id !== membership.department_id) {
      return fail("This document belongs to another department.", 403);
    }

    const path = storagePath(existing.cycle_id || "cycle", existing.department_id || "inst", file.name);
    const put = await adminClient.storage
      .from(BUCKET)
      .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
    if (put.error) return fail(`Upload failed: ${put.error.message}`, 502);

    const nextStage = resolveResubmitStage(existing.submitted_role, pipelineSettings);
    const { data: updated, error: updErr } = await adminClient
      .from("nirf_evidence")
      .update({
        name: file.name,
        storage_path: path,
        mime_type: file.type,
        size_bytes: file.size,
        ...(note ? { note } : {}),
        approval_stage: nextStage,
        rejection_reason: null,
        approval_updated_at: nowIso,
        approval_updated_by: membership.user_id,
      })
      .eq("id", existing.id)
      .eq("approval_stage", myReturned)
      .select("id,name,approval_stage")
      .maybeSingle();
    if (updErr || !updated) {
      await adminClient.storage.from(BUCKET).remove([path]);
      return fail(updErr?.message || "The document changed while you were uploading. Reload and try again.", 409);
    }
    // The previous file is kept in storage (never deleted); its path is recorded in the audit log.
    await audit(adminClient, membership, "document.resubmitted", existing.department_id, existing.category_id, {
      id: existing.id,
      name: file.name,
      toStage: nextStage,
      previousStoragePath: existing.storage_path,
    });
    return NextResponse.json({ ok: true, data: updated, approvalStage: nextStage });
  }

  // ---- New document ----
  if (membership.actualRole === "developer") return fail("Developer cannot upload institutional documents.", 403);
  const categoryId = String(form.get("category") || "");
  const cycleId = String(form.get("cycle") || "");
  if (!uuid.safeParse(cycleId).success) return fail("Choose an assessment cycle.");
  const category = await resolveCategoryMetadata(client, categoryId);
  if (!category) return fail("Choose the sheet this document supports.");

  let departmentId: string | null = null;
  if (DEPT_ROLES.has(membership.role)) {
    if (!membership.department_id) return fail("Your account has no department.", 403);
    departmentId = membership.department_id;
    if (!(await isCategoryAllocatedToMembership(client, category, membership))) {
      return fail("This sheet is not allocated to your department.", 403);
    }
    if (membership.role !== "department_admin") {
      const { data: hit } = await adminClient
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", membership.user_id)
        .eq("category_id", category.id)
        .maybeSingle();
      if (!hit) return fail("This sheet has not been assigned to you.", 403);
    }
  } else {
    const dept = String(form.get("department") || "");
    if (dept && !uuid.safeParse(dept).success) return fail("Choose a valid department.");
    departmentId = category.scope === "institutional" ? null : dept || null;
  }

  const path = storagePath(cycleId, departmentId || "inst", file.name);
  const put = await adminClient.storage
    .from(BUCKET)
    .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (put.error) return fail(`Upload failed: ${put.error.message}`, 502);

  const stage = resolveInitialApprovalStage(membership.actualRole, pipelineSettings);
  const { data: inserted, error: insErr } = await adminClient
    .from("nirf_evidence")
    .insert({
      record_id: null,
      name: file.name,
      storage_path: path,
      category_id: category.id,
      department_id: departmentId,
      cycle_id: cycleId,
      note,
      mime_type: file.type,
      size_bytes: file.size,
      created_by: membership.user_id,
      approval_stage: stage,
      submitted_by: membership.user_id,
      submitted_role: membership.actualRole,
      approval_updated_at: nowIso,
      approval_updated_by: membership.user_id,
    })
    .select("id,name,approval_stage")
    .single();
  if (insErr || !inserted) {
    await adminClient.storage.from(BUCKET).remove([path]);
    return fail(/column|null value/i.test(insErr?.message || "") ? MIGRATION_HINT : insErr?.message || "Save failed.", 503);
  }

  await audit(adminClient, membership, "document.uploaded", departmentId, category.id, {
    id: inserted.id,
    name: file.name,
    toStage: stage,
  });
  return NextResponse.json({ ok: true, data: inserted, approvalStage: stage });
}

function storagePath(cycleId: string, deptKey: string, fileName: string): string {
  const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
  return `${cycleId}/${deptKey}/${Date.now()}_${safe}`;
}

async function audit(
  adminClient: NonNullable<ReturnType<typeof getAdminSupabaseClient>>,
  membership: ReturnType<typeof withAdminPowers>,
  action: string,
  departmentId: string | null,
  categoryId: string | null,
  after: Record<string, unknown>
) {
  await adminClient.from("nirf_audit").insert({
    actor_id: membership.user_id,
    actor_role: membership.actualRole,
    department_id: departmentId,
    category_id: categoryId,
    action,
    after_values: after,
  });
}
