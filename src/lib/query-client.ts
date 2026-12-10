import { QueryClient } from "@tanstack/react-query";

let browserQueryClient: QueryClient | undefined;

function createPortalQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Reuse cached dashboard/sheet data across fast route switches;
        // explicit mutations and invalidations keep edited data fresh.
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        retry: 1,
      },
    },
  });
}

export function getPortalQueryClient(): QueryClient {
  if (typeof window === "undefined") {
    return createPortalQueryClient();
  }
  if (!browserQueryClient) {
    browserQueryClient = createPortalQueryClient();
  }
  return browserQueryClient;
}

export async function fetchPortalJson<T>(
  url: string,
  signal?: AbortSignal
): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    signal,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (json as { error?: string })?.error || `Request failed (${res.status})`
    );
  }
  return json as T;
}
