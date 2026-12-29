/**
 * The Pins page's strings and the frozen banner every page shows (#265), English first;
 * messages.ts adds them to the catalogue.
 */
export const PINS_EN = {
  "pins.desc":
    "The screen software and theme version every screen uses, and the freeze that holds them.",
  "pins.in_effect": "In effect",
  "pins.in_effect_desc": "What every screen of the event draws now.",
  "pins.bundle": "Screen software",
  "pins.theme": "Theme",
  "pins.software_current": "Current",
  "pins.software_held": "Held since {time}",
  "pins.software_kept": "Held",
  "pins.software_gone": "No longer kept, so screens use the current one",
  "pins.theme_value": "Theme version {revision}",
  "pins.theme_none": "The built-in look: no theme is published yet",
  "pins.pinned": "Kept",
  "pins.pinned_desc": "A kept version holds while the platform or the theme moves on.",
  "pins.bundle_follows": "Follows the platform version",
  "pins.theme_follows": "Follows the published theme",
  "pins.until": "Until",
  "pins.no_end": "No end",
  "pins.afterwards": "Afterwards",
  "pins.changed": "Kept by {name}, {time}",
  "pins.restored": "Put back by itself when the freeze ended, {time}",
  "pins.never": "No version has been kept yet.",
  "pins.freeze_title": "Freeze for the event",
  "pins.freeze_desc":
    "Holds the screen software and theme version screens draw now until the event ends, so no update or publish changes them. It ends by itself.",
  "pins.freeze": "Freeze for the event",
  "pins.freeze_until": "The event has no end time. Freeze until:",
  "pins.freeze_done": "Screens are frozen. Each reloads once to hold what it draws.",
  "pins.frozen_title": "Frozen",
  "pins.frozen_desc": "Unfreeze to put back the versions kept before the freeze.",
  "pins.unfreeze": "Unfreeze",
  "pins.unfreeze_done": "The freeze has ended.",
  "pins.no_right": "Only someone who may hold the screen software can freeze the screens.",
  "frozen.title": "Screens are frozen",
  "frozen.banner":
    "The screen software and theme version {revision} are held until {time} (set by {name}).",
  "frozen.banner_bundle":
    "The screen software is held until {time} (set by {name}). The theme still changes when one is published.",
  "frozen.banner_theme":
    "Theme version {revision} is held until {time} (set by {name}). The screen software follows the platform.",
} as const;
