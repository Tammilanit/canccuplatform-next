/**
 * A module's two dev-only paths of the test-run cleanup (#1034; contracts/tournament.md, Dev only:
 * the test-run cleanup): `POST /internal/<module>/dev/cleanup` and `/dev/residue`, each with the
 * scope as its body. Signed for the module, as every internal call is.
 */
import type { ServiceIdentity } from "@lanstage/kit";
import type { ModuleCleaner } from "./run.js";
import type { TestScope } from "./scope.js";

// The bot releases rooms in Discord and moments ends story runs: more than a read's 5 seconds.
const TIMEOUT_MS = 30_000;

export function moduleCleaner(
  module: string,
  baseUrl: string,
  service: ServiceIdentity,
  fetchFn: typeof fetch = fetch,
): ModuleCleaner {
  const base = baseUrl.replace(/\/+$/, "");
  const post = async (path: string, tenant: string, scope: TestScope) => {
    const res = await fetchFn(
      `${base}/internal/${module}/dev/${path}?tenant_id=${encodeURIComponent(tenant)}`,
      {
        method: "POST",
        headers: { ...service.headers(module), "content-type": "application/json" },
        body: JSON.stringify(scope),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const answer = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return answer;
    const code = ((answer.error ?? {}) as { code?: string }).code ?? "";
    throw new Error(`cleanup_failed: ${module} ${res.status} ${code}`.trim());
  };
  return {
    cleanup: async (tenant, scope) => {
      const a = await post("cleanup", tenant, scope);
      return {
        removed: (a.removed ?? {}) as Record<string, number>,
        ...(Array.isArray(a.override_ids) ? { override_ids: a.override_ids as string[] } : {}),
      };
    },
    residue: async (tenant, scope) => ({
      left: ((await post("residue", tenant, scope)).left ?? {}) as Record<string, number>,
    }),
  };
}
