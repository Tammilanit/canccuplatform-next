/**
 * The Movement card (design guideline sheet 11, drawing zones-1280; contracts/screen.md, Motion and
 * burn-in drift) on Zones and layouts: the event's level and Follow the day, a pin per zone with
 * its level now, and the way to Theme studio, where the theme sets the effects.
 * Its strings live here; messages.ts adds them to the catalogue.
 */
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { MotionRead } from "../motion-routes.js";
import type { MessageKey } from "./messages.js";
import type { ViewContext } from "./views.js";
import { select } from "./widget-settings.js";

export const MOTION_EN = {
  "motion.title": "Movement",
  "motion.desc":
    "How much the screens move. Anyone whose device asks for less movement always gets none.",
  "motion.event_level": "Whole event",
  "motion.level.none": "None",
  "motion.level.calm": "Calm",
  "motion.level.lively": "Lively",
  "motion.level.party": "Party",
  "motion.follow": "Follow the day",
  "motion.follow_hint": "Calmer at doors and at night, livelier at the peak",
  "motion.same": "As the event",
  "motion.always": "Always {level}",
  "motion.now": "{level} right now",
  "motion.theme_hint": "The effects come from the theme.",
  "motion.theme_link": "Open Theme studio",
  "motion.theme_cap_calm": "The theme keeps every zone at Calm or below.",
  "motion.theme_cap_none": "The theme keeps every screen still.",
  "motion.save": "Save movement",
  "motion.saved": "Movement saved.",
  "motion.nothing": "Nothing changed.",
} as const;

export const MOTION_CLIENT_KEYS = ["motion.saved", "motion.nothing"] as const;

const LEVELS = ["none", "calm", "lively", "party"] as const;
const ZONES_WRITE = "screen.zones.write";

const levelName = (c: ViewContext, level: string): string =>
  c.t(`motion.level.${level}` as MessageKey);

/** The event level as segmented choices: radios under their chips, for the keyboard and the form. */
function levelChoices(c: ViewContext, level: string, disabled: boolean): Html {
  const chips = LEVELS.map(
    (l) =>
      html`<label class="lanstage-studio-motion-chip"
        ><input${attrs({ type: "radio", name: "motion_level", value: l, checked: l === level, disabled })} /><span
          >${levelName(c, l)}</span
        ></label
      >`,
  );
  return html`<div class="lanstage-field">
    <span class="lanstage-field__label" id="lanstage-studio-motion-level"
      >${c.t("motion.event_level")}</span
    >
    <div
      class="lanstage-studio-motion-levels"
      role="radiogroup"
      aria-labelledby="lanstage-studio-motion-level"
    >
      ${chips}
    </div>
  </div>`;
}

/**
 * Zones and layouts' Movement card (drawing zones-1280, #1706): the event's level and Follow the
 * day on the left, each zone's pin with its level now on the right; the theme's effects are named
 * only by the way to Theme studio.
 */
export function motionCard(c: ViewContext, read: MotionRead): Html {
  const { t } = c;
  const { answer } = read;
  const writer = c.rights.has(ZONES_WRITE);
  const options: [string, string][] = [
    ["", t("motion.same")],
    ...LEVELS.map((l): [string, string] => [l, t("motion.always", { level: levelName(c, l) })]),
  ];
  const pins = answer.zones.map((z) => {
    const id = `lanstage-studio-motion-pin-${z.key}`;
    return html`<div class="lanstage-studio-motion-pin">
      <div>
        <label for="${id}">${z.name}</label>
        <span class="lanstage-small lanstage-muted"
          >${t("motion.now", { level: levelName(c, z.level) })}</span
        >
      </div>
      ${select(id, `pin.${z.key}`, z.motion_level ?? "", options)}
    </div>`;
  });
  const cap =
    answer.theme_motion === "moderate"
      ? ""
      : html`<p class="lanstage-field__hint">${t(`motion.theme_cap_${answer.theme_motion}`)}</p>`;
  return html`<section class="lanstage-card lanstage-studio-motion">
    <div class="lanstage-card__head">
      <div>
        <h2 class="lanstage-card__title">${t("motion.title")}</h2>
        <p class="lanstage-card__desc">${t("motion.desc")}</p>
      </div>
    </div>
    <form
      class="lanstage-card__body lanstage-form lanstage-studio-motion__form"
      data-motion
      ${attrs({ "data-version": String(answer.settings_version), "data-pins": JSON.stringify(Object.fromEntries(answer.zones.map((z) => [z.key, z.motion_level]))) })}
    >
      <fieldset
        class="lanstage-studio-motion-set lanstage-studio-motion__event"
        ${attrs({ disabled: !writer })}
      >
        ${levelChoices(c, answer.motion_level, !writer)}
        <label class="lanstage-studio-motion-follow"
          ><input${attrs({ class: "lanstage-check", type: "checkbox", name: "follow_the_day", checked: answer.follow_the_day, "aria-describedby": "lanstage-studio-motion-follow" })} /><span
            >${t("motion.follow")}</span
          ></label
        >
        <p class="lanstage-field__hint" id="lanstage-studio-motion-follow">
          ${t("motion.follow_hint")}
        </p>
      </fieldset>
      <fieldset
        class="lanstage-studio-motion-set lanstage-studio-motion__zones"
        ${attrs({ disabled: !writer })}
      >
        <legend class="lanstage-sr-only">${t("tab.zones")}</legend>
        ${pins}
      </fieldset>
      <div class="lanstage-studio-motion__save">
        ${writer ? html`<button class="lanstage-button lanstage-button--primary" type="submit">${t("motion.save")}</button>` : ""}
      </div>
      <div class="lanstage-studio-motion__theme">
        ${cap}
        <p class="lanstage-field__hint">
          ${t("motion.theme_hint")} <a href="/theming/studio/advanced">${t("motion.theme_link")}</a>
        </p>
      </div>
    </form>
  </section>`;
}
