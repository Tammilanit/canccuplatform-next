/**
 * A built-in story's words in the event's language (#1606): an event plays its own copy of a
 * preset (SD8), so a step's text is the platform's only while it still equals what the preset
 * writes for the same story, step and field. That text shows in the event's language; a text the
 * organiser changed, a step moved to another place and an own story stay as written. Pure.
 */
import { isTextKey, words } from "../i18n/catalog.js";
import type { Story } from "./model.js";
import { presetOf } from "./presets.js";

type Data = Record<string, unknown>;

const obj = (v: unknown): Data => (typeof v === "object" && v !== null ? (v as Data) : {});

/** `content` of the step at `index` of the round (or of the finale), its preset texts switched. */
export function presetWords(
  story: Pick<Story, "preset">,
  finale: boolean,
  index: number,
  content: Data,
  lang: string,
): Data {
  const preset = lang === "en" || story.preset === null ? undefined : presetOf(story.preset);
  const steps = finale ? preset?.finale : preset?.round.steps;
  const own = steps?.[index]?.content;
  if (preset === undefined || own === undefined) return content;
  const say = words(lang);
  const base = `story.${preset.key}.${finale ? "finale." : ""}${String(index)}`;
  const walk = (key: string, v: unknown, was: unknown): unknown => {
    if (typeof v === "string") return v === was && isTextKey(key) ? say(key) : v;
    if (typeof v !== "object" || v === null || Array.isArray(v)) return v;
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, walk(`${key}.${k}`, x, obj(was)[k])]),
    );
  };
  return walk(base, content, own) as Data;
}
