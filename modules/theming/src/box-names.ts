/**
 * The boxes a theme's layouts place, in words, as the Theme studio and the checks name them
 * (#1698): `agenda_now` reads "Now on", any other type its own name in words.
 */
const BOXES: Record<string, string> = {
  agenda_now: "Now on",
  announcements: "Announcements",
  clock: "Clock",
  countdown: "Countdown",
  food_status: "Food",
  hot_game: "Hot game",
  leaderboard: "Leaderboard",
  qr: "Hub code",
  ticker: "Ticker",
};
export const words = (name: string): string => {
  const plain = name.replaceAll(/[_-]+/g, " ").trim();
  return plain.charAt(0).toUpperCase() + plain.slice(1);
};
export const boxName = (type: string): string => BOXES[type] ?? words(type);
