/**
 * The test run's people, signed in by admin's dev sign-in on its internal address as the
 * tournament (contracts/admin.md, Dev only: sign-in for dev tools): simulated players
 * `sim-<run>-<n>`, the Test crew as the lead, and the PO's own account when `--me` names it.
 * The run's revoke ends them all and deletes the simulated users.
 */
import type { ServiceIdentity } from "@lanstage/kit";
import type { Minted, RunPeople } from "./store.js";

/** About 15 fill the field; S2's bracket of 8 teams of 2 needs 16 without the PO. */
export const SIMS = 16;

export interface AdminDev {
  mint(body: Record<string, string>): Promise<Minted>;
  revoke(run: string): Promise<string[]>;
}

const TIMEOUT_MS = 30_000;

export function httpAdminDev(
  adminUrl: string,
  service: ServiceIdentity,
  fetchFn: typeof fetch = fetch,
): AdminDev {
  const base = adminUrl.replace(/\/+$/, "");
  // Never X-Forwarded-For: admin refuses a proxied call on its internal dev paths.
  const post = async (path: string, body: unknown) => {
    const res = await fetchFn(`${base}/internal/admin/dev/${path}`, {
      method: "POST",
      headers: { ...service.headers("admin"), "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return answer;
    const code = ((answer.error ?? {}) as { code?: string }).code ?? "";
    throw new Error(`admin_dev_failed: ${res.status} ${code}`.trim());
  };
  return {
    mint: async (body) => {
      const a = await post("sessions", body);
      const user = (a.user ?? {}) as { id?: string; name?: string };
      return {
        user_id: user.id ?? "",
        name: user.name ?? "",
        session: typeof a.session === "string" ? a.session : "",
      };
    },
    revoke: async (run) =>
      ((await post(`runs/${encodeURIComponent(run)}/revoke`, {})).ended ?? []) as string[],
  };
}

export async function mintPeople(
  admin: AdminDev,
  run: string,
  me: string | null,
): Promise<RunPeople> {
  const sims: Minted[] = [];
  for (let n = 1; n <= SIMS; n++)
    sims.push(await admin.mint({ run, role: "player", user_id: `sim-${run}-${n}` }));
  const crew = await admin.mint({ run, role: "lead", user_id: "test-crew" });
  return {
    sims,
    crew: crew.session,
    me: me === null ? null : await admin.mint({ run, existing_user: me }),
  };
}
