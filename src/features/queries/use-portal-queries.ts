"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { usePlatform } from "@/context/platform-context";
import { fetchPortalJson } from "@/lib/query-client";
import type { PortalQuery, QueryPriority } from "./types";

const EMPTY_QUERIES: PortalQuery[] = [];

export function usePortalQueries(filters?: {
  categoryId?: string;
  moduleCode?: string;
  enabled?: boolean;
}) {
  const { sessionStatus, member, activeCycleId, activeDepartmentId } = usePlatform();
  const queryClient = useQueryClient();

  const isAuthenticated = sessionStatus === "authenticated" && Boolean(member);
  const enabled = (filters?.enabled ?? true) && isAuthenticated;

  const scopeDept =
    member?.role === "department_admin" ||
    member?.role === "coordinator" ||
    member?.role === "faculty"
      ? member.department_id || ""
      : activeDepartmentId || "";

  const query = useQuery({
    queryKey: [
      "portal",
      "queries",
      {
        userId: member?.user_id || "",
        cycle: activeCycleId || "",
        department: scopeDept,
        category: filters?.categoryId || "",
        module: filters?.moduleCode || "",
      },
    ],
    enabled,
    staleTime: 30_000,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams();
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (scopeDept) qs.set("department", scopeDept);
      if (filters?.categoryId) qs.set("category", filters.categoryId);
      if (filters?.moduleCode) qs.set("module", filters.moduleCode);
      const suffix = qs.toString();
      return fetchPortalJson<{ queries: PortalQuery[]; migrationRequired?: boolean }>(
        `/api/portal/queries${suffix ? `?${suffix}` : ""}`,
        signal
      );
    },
  });

  const queries = query.data?.queries ?? EMPTY_QUERIES;
  const migrationRequired = Boolean(query.data?.migrationRequired);

  const openCount = useMemo(
    () => queries.filter((q) => q.status === "open").length,
    [queries]
  );
  const resolvedCount = useMemo(
    () => queries.filter((q) => q.status === "resolved").length,
    [queries]
  );

  const invalidateQueries = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["portal", "queries"] });
  }, [queryClient]);

  const postQueryAction = useCallback(
    async (payload: Record<string, unknown>): Promise<PortalQuery> => {
      const res = await fetch("/api/portal/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((json as { error?: string })?.error || "Query update failed.");
      }
      await invalidateQueries();
      return (json as { query: PortalQuery }).query;
    },
    [invalidateQueries]
  );

  const createQuery = useCallback(
    (input: {
      categoryId: string;
      cycleId?: string | null;
      departmentId?: string | null;
      recordId?: string | null;
      fieldKey?: string | null;
      fieldLabel?: string | null;
      assignedCoordinatorId?: string | null;
      priority?: QueryPriority;
      message: string;
    }) =>
      postQueryAction({
        action: "create",
        ...input,
      }),
    [postQueryAction]
  );

  const resolveQuery = useCallback(
    (queryId: string, reply?: string) =>
      postQueryAction({ action: "resolve", queryId, reply }),
    [postQueryAction]
  );

  const closeQuery = useCallback(
    (queryId: string) => postQueryAction({ action: "close", queryId }),
    [postQueryAction]
  );

  const reopenQuery = useCallback(
    (queryId: string, message?: string) =>
      postQueryAction({ action: "reopen", queryId, message }),
    [postQueryAction]
  );

  return {
    queries,
    openCount,
    resolvedCount,
    migrationRequired,
    isLoading: query.isPending,
    isFetching: query.isFetching,
    invalidateQueries,
    createQuery,
    resolveQuery,
    closeQuery,
    reopenQuery,
  };
}
