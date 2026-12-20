/** The leaderboard's note of the latest corrections after publishing, each with its reason (D7). */
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";

export interface CorrectionJson {
  session_name: string;
  version: number;
  reason: string | null;
  by: string;
}

export const correctionsNote = (list: unknown): Html | "" => {
  const rows = (Array.isArray(list) ? list : []) as CorrectionJson[];
  if (rows.length === 0) return "";
  return html`<section class="trn-corrections" aria-labelledby="trn-corrections">
    <h2 class="trn-sub" id="trn-corrections">Corrected results</h2>
    <ul>
      ${rows.map((r) => html`<li><b>${r.session_name}</b>: ${r.reason ?? "corrected"} <small>(${r.by})</small></li>`)}
    </ul>
  </section>`;
};
