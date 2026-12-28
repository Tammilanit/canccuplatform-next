// Privacy with alerts on (#1708: shots of Privacy with alerts on and off, in Finnish too) for
// scripts/demo-screenshots-schedule.mjs. The shots' browser turns alerts on as alerts.js does: a
// subscription at the event, its id and token kept in the browser, and the topics' words kept as
// Now's card hands them over; only the push service is a stand-in, as in the alerts group. The
// subscription goes again with its own token after the shot, as a guest's own delete, so no other
// shot counts its device.

/** A Privacy shot with alerts on: `privacy-on…`, also with a look (`privacy-synthwave-on…`). */
export const ALERTS_ON = /^privacy(?:-[a-z]+)?-on(?:-|$)/;

export async function alertsOn(page) {
  await page.evaluate(async () => {
    const b64 = (bytes) =>
      btoa(String.fromCharCode(...new Uint8Array(bytes)))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]); // prettier-ignore
    const keys = {
      p256dh: b64(await crypto.subtle.exportKey("raw", pair.publicKey)),
      auth: b64(crypto.getRandomValues(new Uint8Array(16))),
    };
    const push = { endpoint: `https://push.invalid.example/${crypto.randomUUID()}`, expirationTime: null, keys }; // prettier-ignore
    const made = await fetch("/api/notify/subscriptions", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ push }),
    });
    if (!made.ok) throw new Error(`subscribing answered HTTP ${made.status}`);
    const sub = await made.json();
    localStorage.setItem("lanstage-alerts", JSON.stringify({ id: sub.id, token: sub.subscription_token, kind: sub.kind })); // prettier-ignore
    // The topics' words in the page's language, from Now's card, as alerts.js keeps them.
    const now = new DOMParser().parseFromString(await (await fetch("/")).text(), "text/html");
    const card = now.querySelector("[data-alerts]");
    const texts = {
      event: card?.dataset.event ?? "",
      topics: JSON.parse(card?.dataset.topics ?? "{}"),
      say: JSON.parse(card?.dataset.say ?? "{}"),
    };
    const kept = new Response(JSON.stringify(texts), { headers: { "content-type": "application/json" } }); // prettier-ignore
    await (await caches.open("lanstage-alerts")).put("/notify/alerts-texts", kept);
  });
  await page.reload();
  await page.locator("[data-browser-some]").waitFor({ state: "visible", timeout: 5000 });
  await page.waitForFunction(() => document.querySelector("[data-browser-topics]")?.textContent !== ""); // prettier-ignore
}

export async function alertsOff(page) {
  await page.evaluate(async () => {
    const held = JSON.parse(localStorage.getItem("lanstage-alerts") ?? "null");
    if (!held) return;
    const url = `/api/notify/subscriptions/${encodeURIComponent(held.id)}`;
    const gone = await fetch(url, { method: "DELETE", headers: { authorization: `Bearer ${held.token}` } }); // prettier-ignore
    if (!gone.ok) throw new Error(`deleting the subscription answered HTTP ${gone.status}`);
  });
}
