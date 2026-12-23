/**
 * Food's settings by role (#746): the kit's rule, as admin's settings API checks it. Organisers
 * and Food's lead (`pizza.settings.write`) change them; the rest of Food's crew see them read-only.
 */
import { mayReadSettings, mayWriteSettings } from "@lanstage/kit";

export const settingsRead = (rights: ReadonlySet<string>): boolean =>
  mayReadSettings(rights, "pizza");
export const settingsWrite = (rights: ReadonlySet<string>): boolean =>
  mayWriteSettings(rights, "pizza");
