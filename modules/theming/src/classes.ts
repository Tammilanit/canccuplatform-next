/**
 * The stable classes of contracts/theming.md (Stable classes and custom properties), which every
 * surface keeps, and the `t-` classes a theme may add. Removing one here is a breaking contract
 * change, as it is there.
 */
const STABLE = new Set([
  "lanstage-page",
  "lanstage-surface",
  "lanstage-surface--screen",
  "lanstage-surface--hub",
  "lanstage-surface--info",
  "lanstage-surface--admin",
  "lanstage-header",
  "lanstage-header__logo",
  "lanstage-header__title",
  "lanstage-main",
  "lanstage-card",
  "lanstage-card__title",
  "lanstage-field",
  "lanstage-field--check",
  "lanstage-field__label",
  "lanstage-field__hint",
  "lanstage-field__error",
  "lanstage-input",
  "lanstage-check",
  "lanstage-button",
  "lanstage-button--primary",
  "lanstage-button--secondary",
  "lanstage-button--danger",
  "lanstage-badge",
  "lanstage-badge--ok",
  "lanstage-badge--degraded",
  "lanstage-badge--down",
  "lanstage-layout",
  "lanstage-region",
  "lanstage-widget",
  "lanstage-widget__title",
  "lanstage-widget__body",
  "lanstage-widget__footer",
  "lanstage-widget__art",
  "lanstage-widget__kicker",
  "lanstage-widget__level",
  ...["info", "important", "urgent", "emergency"].map((l) => `lanstage-widget__level--${l}`),
  "lanstage-embed",
  "lanstage-is-active",
  "lanstage-is-empty",
  "lanstage-is-stale",
  "lanstage-is-offline",
  ...["", "--none", "--calm", "--lively", "--party"].map((m) => `lanstage-motion${m}`),
  ...["", "--standard", "--broadcast", "--arcade"].map((m) => `lanstage-motion-pack${m}`),
  ...["", "--roll", "--flap", "--sweep", "--pop", "--tilt"].map((m) => `lanstage-fx${m}`),
  ...["", "--outline", "--glow", "--trace", "--pop", "--burst"].map(
    (m) => `lanstage-spotlight${m}`,
  ),
  ...[
    "",
    "__look",
    "__backdrop",
    "__video",
    "__art",
    "__glow",
    "__kind",
    "__phase",
    "__tint",
    "__scrim",
    "--tinted",
    "--art",
    "--backdrop",
    "--video",
  ].map((m) => `lanstage-stage${m}`),
]);

/** `--<layout id>`, `--<region id>`, `--<widget type>`: modifiers named by the theme's own data. */
const OPEN_MODIFIER = /^lanstage-(layout|region|widget)--[a-z0-9][a-z0-9_-]*$/;
/** The stage's `--kind-<kind key>` and `--phase-<phase>`: named by the event's data. */
const OPEN_STAGE = /^lanstage-stage--(kind|phase)-[a-z0-9][a-z0-9_-]*$/;

export const isThemeClass = (name: string): boolean => name.startsWith("t-");

export const isStableClass = (name: string): boolean =>
  STABLE.has(name) || OPEN_MODIFIER.test(name) || OPEN_STAGE.test(name);
