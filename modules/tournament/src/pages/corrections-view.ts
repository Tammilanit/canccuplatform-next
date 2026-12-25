/** The leaderboard's note of the latest corrections after publishing, each with its reason (D7). */
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { english } from "./messages.js";
import type { Translate } from "./messages.js";

export interface CorrectionJson {
  session_name: string;
  version: number;
  reason: string | null;
  by: string;
}

export const correctionsNote = (list: unknown, t: Translate = english): Html | "" => {
  const rows = (Array.isArray(list) ? list : []) as CorrectionJson[];
  if (rows.length === 0) return "";
  return html`<section class="trn-corrections" aria-labelledby="trn-corrections">
    <h2 class="trn-sub" id="trn-corrections">${t("corrections.title")}</h2>
    <ul>
      ${rows.map((r) => html`<li><b>${r.session_name}</b>: ${r.reason ?? t("corrections.corrected")} <small>(${r.by})</small></li>`)}
    </ul>
  </section>`;
};
