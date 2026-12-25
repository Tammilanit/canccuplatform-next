// The admin sign-in page's shots of the front pass (scripts/demo-screenshots-front.mjs), one row
// per state of its card: signed out, no role, a host no event claims, the superadmin hostname
// (#1301) and an archived event. Rows as in that file's SHOTS: [name, path, viewport, options].

export const ARCHIVED = "demo-archived.localhost";
const NO_EVENT = "no-event.localhost"; // no tenant has it, so nothing resolves
// The platform's poster: the product's name (0035) and the organisers' line.
const POSTER = ["LANstage", "Organisers and crew sign in here"];
// The superadmin hostname (deploy/compose.ci.yml): its own sign-in, over the tailnet (#1301), its
// poster's line the platform's, not the organisers' (#1589).
const SUPERADMIN = "superadmin.localhost";
const SUPERADMIN_TEXT = ["Superadmin sign-in", "Platform administration"];

export function signInShots(DESK, PHONE, NO_ROLE) {
  return [
    [
      "sign-in-signed-out",
      "/admin/sign-in",
      DESK,
      { text: "You were signed out" },
    ],
    [
      "sign-in-signed-out-phone",
      "/admin/sign-in",
      PHONE,
      { text: "You were signed out" },
    ],
    [
      "sign-in-no-role",
      "/admin/sign-in",
      DESK,
      { cookie: NO_ROLE, text: "No role yet" },
    ],
    [
      "sign-in-no-role-phone",
      "/admin/sign-in",
      PHONE,
      { cookie: NO_ROLE, text: "No role yet" },
    ],
    // A host no event claims (#708): the platform's poster, never an empty column.
    [
      "sign-in-no-event",
      "/admin/sign-in",
      DESK,
      { cookie: null, host: NO_EVENT, text: POSTER },
    ],
    [
      "sign-in-no-event-phone",
      "/admin/sign-in",
      PHONE,
      { cookie: null, host: NO_EVENT, text: POSTER },
    ],
    // The platform's front door on the superadmin hostname (#1301): no event, Discord with two-factor.
    [
      "sign-in-superadmin",
      "/admin/sign-in",
      DESK,
      { cookie: null, host: SUPERADMIN, text: SUPERADMIN_TEXT },
    ],
    [
      "sign-in-superadmin-phone",
      "/admin/sign-in",
      PHONE,
      { cookie: null, host: SUPERADMIN, text: SUPERADMIN_TEXT },
    ],
    [
      "sign-in-archived",
      "/admin/sign-in",
      DESK,
      { cookie: null, host: ARCHIVED, text: "look back" },
    ],
    [
      "sign-in-archived-phone",
      "/admin/sign-in",
      PHONE,
      { cookie: null, host: ARCHIVED, text: "look back" },
    ],
  ];
}
