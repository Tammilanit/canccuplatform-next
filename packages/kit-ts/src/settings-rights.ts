/**
 * Who may see and change a module's settings (#746; contracts/admin.md, Settings). Organisers
 * hold `admin.settings.read` and `admin.settings.write`, which cover every module; a module's lead
 * holds `<module>.settings.write`, which changes that module's settings and no other's; whoever
 * holds any other right of the module is its crew and sees them read-only. Admin's own settings
 * are the organisers' alone. The same rule as kit-py's lanstage_kit.settings_rights, which admin's
 * settings API checks: a module's Settings tab draws what admin will allow.
 */
export const ORGANISER_SETTINGS_READ = "admin.settings.read";
export const ORGANISER_SETTINGS_WRITE = "admin.settings.write";

export const settingsWriteRight = (module: string): string => `${module}.settings.write`;

export function mayWriteSettings(rights: ReadonlySet<string>, module: string): boolean {
  if (rights.has(ORGANISER_SETTINGS_WRITE)) return true;
  return module !== "admin" && rights.has(settingsWriteRight(module));
}

export function mayReadSettings(rights: ReadonlySet<string>, module: string): boolean {
  if (rights.has(ORGANISER_SETTINGS_READ) || mayWriteSettings(rights, module)) return true;
  if (module === "admin") return false;
  for (const r of rights) if (r.startsWith(`${module}.`)) return true;
  return false;
}
