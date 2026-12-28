/**
 * A tournament box's tie to one tournament (#1495, D9; contracts/screen.md, `props.tournament_id`):
 * with several tournaments a box of standings, bracket, progress or finalists may show one of
 * them; by default it follows the one that matters most now. studio-tourney.js writes the choice
 * to every tournament entry of the box and shows the part only while the box lists one.
 */
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { ViewContext } from "./views.js";
import { labelled, select } from "./widget-settings.js";

export const TOURNEY_SETTINGS_EN = {
  "tourney_pin.title": "Tournament",
  "tourney_pin.label": "Shows",
  "tourney_pin.follow": "The one that matters most now",
  "tourney_pin.gone": "A removed tournament",
  "tourney_pin.hint": "With several tournaments, tie this box to one of them.",
} as const;

/** The widgets a pin ties: the evening's stories follow the read's own tournament. */
export const TOURNEY_WIDGETS = new Set([
  "leaderboard",
  "bracket",
  "tournament_progress",
  "finalist_cards",
]);

export interface TourneyChoice {
  id: string;
  name: string;
}

/** The box's tie, from its first tournament entry; the event's tournaments to choose from. */
export function tourneyPart(
  c: ViewContext,
  regionId: string,
  entries: readonly Record<string, unknown>[],
  tournaments: readonly TourneyChoice[],
): Html {
  const { t } = c;
  const first = entries.find((e) => TOURNEY_WIDGETS.has(String(e.widget)));
  const props = (first?.props ?? {}) as Record<string, unknown>;
  const pin = typeof props.tournament_id === "string" ? props.tournament_id : "";
  const known = pin === "" || tournaments.some((x) => x.id === pin);
  const options: [string, string][] = [
    ["", t("tourney_pin.follow")],
    ...tournaments.map((x): [string, string] => [x.id, x.name]),
    ...(known ? [] : [[pin, t("tourney_pin.gone")] as [string, string]]),
  ];
  const id = `lanstage-studio-r-${regionId}-tourney`;
  return html`<fieldset
    class="lanstage-studio-wall"
    data-tourney-pin
    ${attrs({ hidden: first === undefined })}
  >
    <legend class="lanstage-overline">${t("tourney_pin.title")}</legend>
    ${labelled(id, t("tourney_pin.label"), select(id, "tourney_pin", pin, options), t("tourney_pin.hint"))}
  </fieldset>`;
}
