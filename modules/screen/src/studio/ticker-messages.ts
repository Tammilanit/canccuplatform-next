/**
 * The Ticker page's strings (mockup 13; #899 for what holds the ticker), English first;
 * messages.ts adds them to the catalogue.
 */
export const TICKER_EN = {
  "ticker.desc": "One calm line across the bottom of every screen.",
  "ticker.showing": "Showing: {text}",
  "ticker.nothing": "Nothing shows now.",
  "ticker.from.admin": "Set in Studio",
  "ticker.from.bot": "Set from Discord",
  "ticker.from.window": "From a scheduled line",
  "ticker.set_by": "Set by {name}",
  "ticker.scheduled": "Scheduled",
  "ticker.until": "until {time}",
  "ticker.no_end": "no end",
  "ticker.text": "Line",
  "ticker.chars": "{count} of 280 characters",
  "ticker.for": "Until",
  "ticker.15m": "15 min",
  "ticker.1h": "1 h",
  "ticker.4h": "4 h",
  "ticker.at": "At a time",
  "ticker.forever": "No end",
  "ticker.time_needed": "Choose the time the line ends.",
  "ticker.set": "Show on every screen",
  "ticker.set_done": "The ticker shows the new line.",
  "ticker.clear": "Clear",
  "ticker.clear_done": "The ticker line is cleared.",
  "ticker.held": "{who} holds the ticker {until}; this line shows after it.",
  "ticker.held_on": "{who} holds the ticker on {zones} {until}; this line shows there after it.",
  "ticker.held_past":
    "{who} holds the ticker {until}, past the end of this line, so it does not show.",
  "ticker.held_past_on":
    "{who} holds the ticker on {zones} {until}, past the end of this line, so it does not show there.",
  "ticker.held_for_now": "for now",
  "ticker.held.emergency": "The emergency notice",
  "ticker.held.urgent": "An urgent announcement",
  "ticker.held.important": "An important announcement",
  "ticker.held.announcement": "An announcement",
  "ticker.held.other": "A moment on the screens",
} as const;
