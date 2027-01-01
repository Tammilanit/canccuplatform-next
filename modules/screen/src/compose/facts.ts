/** A zone's facts, out of widgets.ts for the file-size rule; widgets.ts re-exports the type. */
import type { Holds } from "./arc.js";
import type { Times } from "./times.js";
import type { BotLates } from "./fresh.js";
import type { FeatureFacts } from "./features.js";
import type { FoodOrder } from "./food.js";
import type { LiveSurge } from "./hot-game.js";
import type { PlaylistView } from "./playing.js";
import type { TourneyFeed } from "./tourney.js";
import type { FinalsModel, FinalsRead } from "./finals.js";
import type { Language } from "@lanstage/kit/i18n";
import type { AgendaItem, AgendaNow, CheckinCode, VenueInfo } from "./widgets.js";

/**
 * What the server read from the other modules for one zone; `null` where a read failed. The graphs'
 * facts (the counts, the bot's hours, the phase) are the features' (features.ts, FeatureFacts).
 */
export interface ZoneFacts extends FeatureFacts {
  /** `https://<primary hostname>`, or the request's own origin in IP mode. */
  origin: string;
  eventName: string;
  /** The event's language, the one the server says the zone's texts in (#1606); absent: English. */
  lang?: Language;
  logoUrl: string | null;
  agenda: AgendaNow | null;
  venue: VenueInfo | null;
  ticker: { text: string | null; until: string | null; source: string | null };
  /**
   * Read only for a zone that shows the widget, so another zone's version never moves with them
   * (src/compose/state.ts). Absent: not read; `null`: nothing to show, or (`checkin`) the read failed.
   */
  playlist?: PlaylistView | null;
  /** The zone's own playlist once through, also while a break's view has none (playing.ts). */
  playlistRun?: number | null;
  /** Each distinct wall the zone's `photo` entries ask for, by wallKey; null: no photos to show. */
  photos?: Record<string, Record<string, unknown> | null>;
  checkin?: CheckinCode | null;
  /** The `stats` view-model's fields (src/compose/stats.ts); null: nothing counted yet. */
  stats?: Record<string, unknown> | null;
  /** The `voice_rooms` and `now_playing` view-models' fields (bot-live.ts); null: none to show. */
  voice?: Record<string, unknown> | null;
  playing?: Record<string, unknown> | null;
  /** The games module's surges on now (hot-game.ts); null: not read. */
  surges?: LiveSurge[] | null;
  /** The `top_games` view-model's fields (top-games.ts); null: nothing played in the window. */
  topGames?: Record<string, unknown> | null;
  /** The photo in its pop slot (photos.ts, photoPop) and the milestone card (milestones.ts). */
  photoPop?: Record<string, unknown> | null;
  milestone?: Record<string, unknown> | null;
  /** The theme's embeds (contracts/theming.md, Embeds). */
  embeds?: { name: string; frame_url: string }[];
  /** Tonight's highlight (features.ts, highlightOf); null: none ahead. */
  highlight?: AgendaItem | null;
  /** The pizza orders not over (food.ts), and whether the box names their holders (L8). */
  food?: { orders: FoodOrder[]; names: boolean };
  /** The day's agenda items, for the coming hours (`agenda_timeline`); absent: none read. */
  timeline?: AgendaItem[];
  /** The coming hours' window start (ms): in the version, so a window that moves rebuilds the zone. */
  timelineFrom?: number;
  /** The zone's key: the coming hours show its items and those of no zone. */
  zoneKey?: string;
  /** The tournament's screens' read (tourney.ts); null: off, or no answer. */
  tourney?: TourneyFeed | null;
  /** The mini tourney's state (finals.ts, #1730); null or absent: Finals shows nothing. */
  finals?: FinalsModel | null;
  /** The bot's Finals read itself, for Moments' Finals cards (finals-card.ts, #1723). */
  finalsRead?: FinalsRead | null;
  /** The event's big moments' holds and the takeover arc (arc.ts); absent: the defaults. */
  holds?: Holds;
  /** Each bot feed whose numbers are late or gone (fresh.ts, #1493); none while live or unheard. */
  botLate?: BotLates;
  /** The event's times (times.ts, #1486); absent: the defaults. */
  times?: Times;
  /** A Studio preview with sample data (sample.ts, #1498): the bot's empty boxes are filled. */
  sample?: boolean;
  /** Games is off for the event (`games.enabled`, #1587): no QR handoff opens its pages. */
  gamesOff?: boolean;
}
