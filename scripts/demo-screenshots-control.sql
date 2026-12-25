-- What the control center's and the crew desk's frames show (#744; the admin control room brief,
-- sheets 02 and 03) that no API of the CI stack makes: eight of the event's screens (Screen's
-- online state is a heartbeat's, which scripts/demo-screenshots writes to Valkey for seven of
-- them), two food orders open and one closed but not called in, 84 arrivals and 212 phones that
-- take pushes. scripts/demo-screenshots-control.mjs adds the run of show through the agenda's API.
-- Run by scripts/demo-screenshots as the database superuser after Health's pass, and again with
-- `-v undo=1` after the control pass, so the trouble pass's shots see none of it. Superuser
-- writes bypass RLS, so `tenant_id` is given. Pizza's scheduler writes the orders' due steps
-- (`pizza_due`) on its next tick, but none falls due during the pass, which takes seconds: the
-- first, the last call of the order closing in 18 minutes, comes 13 minutes after the seed at
-- Food's default times (modules/pizza/test/shots-seed.test.ts). Nothing else starts anything
-- either: the screens send no event and the phones are never sent a push (the endpoints are not
-- real, and no agenda item of the pass announces anything).
\if :{?undo}
BEGIN;
DELETE FROM devices WHERE id LIKE 'demo-cc-%';
-- The scheduler's plan lock (modules/pizza/src/scheduler.ts, `plan`) waits for a plan that has
-- begun and keeps the next one from writing rows of the orders until they are gone; the orders'
-- own locks hold off anything else that writes to them. Then every table that points at an order.
DO $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('demo:pizza-due'));
  PERFORM 1 FROM pizza_orders WHERE tenant_id = 'demo' AND id LIKE 'cc-o-%' FOR UPDATE;
END
$$;
DELETE FROM pizza_due WHERE tenant_id = 'demo' AND order_id LIKE 'cc-o-%';
DELETE FROM pizza_order_log WHERE tenant_id = 'demo' AND order_id LIKE 'cc-o-%';
DELETE FROM pizza_items WHERE tenant_id = 'demo' AND order_id LIKE 'cc-o-%';
DELETE FROM pizza_receipts WHERE tenant_id = 'demo' AND order_id LIKE 'cc-o-%';
DELETE FROM pizza_paid WHERE tenant_id = 'demo' AND order_id LIKE 'cc-o-%';
DELETE FROM pizza_orders WHERE tenant_id = 'demo' AND id LIKE 'cc-o-%';
DELETE FROM pizza_pizzerias WHERE tenant_id = 'demo' AND id LIKE 'cc-pz-%';
DELETE FROM notify_check_ins WHERE tenant_id = 'demo' AND id LIKE 'cc-ci-%';
DELETE FROM notify_subscriptions WHERE tenant_id = 'demo' AND id LIKE 'cc-sub-%';
COMMIT;
\else
BEGIN;
-- `devices` is one global table without RLS: the event's screens are those it holds now.
INSERT INTO devices (id, name, current_tenant_id, created_at)
  SELECT 'demo-cc-' || n,
    (ARRAY['Stage left', 'Stage right', 'Main hall 1', 'Main hall 2', 'Lobby', 'Bar',
           'Food table', 'Entrance'])[n], 'demo', now() - interval '1 day'
  FROM generate_series(1, 8) AS n
  ON CONFLICT (id) DO UPDATE SET current_tenant_id = 'demo', revoked_at = NULL;

-- One open or closed order per pizzeria (pizza_orders_one_open), so each has its own. The
-- orders take the day's next numbers, so the one waiting to be called in reads "order 2" on a
-- day without other orders.
INSERT INTO pizza_pizzerias (tenant_id, id, name) VALUES
  ('demo', 'cc-pz-1', 'Pizzeria Centro'), ('demo', 'cc-pz-2', 'Grill Corner'),
  ('demo', 'cc-pz-3', 'Late Slice')
  ON CONFLICT DO NOTHING;
WITH base AS (
  SELECT coalesce(max(seq), 0) AS seq FROM pizza_orders
  WHERE tenant_id = 'demo' AND day = current_date
)
INSERT INTO pizza_orders (tenant_id, id, day, seq, pizzeria_id, pizzeria_name, state, closes_at,
                          opened_at, holder_user_id, holder_name, claimed_at, closed_at)
  SELECT 'demo', o.id, current_date, base.seq + o.n, o.pz, o.name, o.state, now() + o.closes,
    now() - interval '50 min', o.holder, o.holder_name, now() - interval '45 min',
    CASE WHEN o.state = 'closed' THEN now() - interval '6 min' END
  FROM base, (VALUES
    (1, 'cc-o-1', 'cc-pz-1', 'Pizzeria Centro', 'open', interval '18 min', NULL, NULL),
    (2, 'cc-o-2', 'cc-pz-2', 'Grill Corner', 'closed', interval '-6 min', 'u_demo_sami', 'Sami'),
    (3, 'cc-o-3', 'cc-pz-3', 'Late Slice', 'open', interval '5 hours', NULL, NULL)
  ) AS o (n, id, pz, name, state, closes, holder, holder_name)
  ON CONFLICT DO NOTHING;

-- Arrivals name nobody on the control center, so made-up people do. They fill up to the frame's
-- 84: the front pass's check-in shots have already checked the demo user in.
INSERT INTO notify_check_ins (tenant_id, id, user_id, purpose, checked_in_at)
  SELECT 'demo', 'cc-ci-' || n, 'u_cc_' || n, 'arrival', now() - n * interval '2 min'
  FROM generate_series(1, 84 - (SELECT count(*) FROM notify_check_ins
                                WHERE tenant_id = 'demo' AND purpose = 'arrival')) AS n
  ON CONFLICT DO NOTHING;
INSERT INTO notify_subscriptions (tenant_id, id, token_hash, endpoint, keys_sealed, created_at)
  SELECT 'demo', 'cc-sub-' || n, 'cc-' || n, 'https://push.invalid/cc/' || n, 'none',
    now() - n * interval '3 min'
  FROM generate_series(1, 212) AS n
  ON CONFLICT DO NOTHING;
COMMIT;
\endif
