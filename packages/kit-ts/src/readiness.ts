/**
 * The readiness read's one shape (contracts/admin.md, Before the doors open; #1599), the same as
 * packages/kit-py's `lanstage_kit.readiness`: each module with checks answers
 * `GET /internal/<module>/readiness?tenant_id=` with `readinessBody(...)`, to admin alone.
 */
import { ServiceForbidden } from "./service.js";

export const READINESS_SEVERITIES = ["serious", "minor"] as const;
export type ReadinessSeverity = (typeof READINESS_SEVERITIES)[number];

/**
 * One thing that would be noticed at the door. `name` names it in the folded "ready" row; `text`
 * says what is wrong in one sentence and `why` why it matters, both read only while it is not
 * ready. `read_right` sees the part at all; `fix.right` may use the button.
 */
export interface ReadinessCheck {
  id: string;
  name: string;
  severity: ReadinessSeverity;
  ready: boolean;
  text: string;
  why: string;
  read_right: string;
  fix: { href: string; label: string; right: string };
}

export function readinessCheck(check: ReadinessCheck): ReadinessCheck {
  if (!READINESS_SEVERITIES.includes(check.severity))
    throw new Error(`severity: one of ${READINESS_SEVERITIES.join(", ")}`);
  return check;
}

export function readinessBody(checks: readonly ReadinessCheck[]): { checks: ReadinessCheck[] } {
  return { checks: checks.map(readinessCheck) };
}

/** Only admin reads readiness: the sentences name the event's gaps to its organisers. */
export function onlyAdminReadiness(service: string | null | undefined): void {
  if (service !== "admin")
    throw new ServiceForbidden(`module ${service ?? "none"} may not read readiness`);
}
