# Admin console — the next level

What `apps/admin-web/` would need to stand beside a Zomato or Swiggy operations console,
surveyed on 2026-09-05 against `main` at `2ab6a56`.

The two documents before this one are closed. `ADMIN_CONSOLE_FIX_QUEUE.md` (24 findings,
2026-09-01) was about what the console *did wrong*. `ADMIN_CONSOLE_UI_RENOVATION.md`
(2026-09-04) was about what it *looked like*. Neither asked the question this one asks:
**what can the console not do at all.**

**State of the build at this survey.** `tsc -b` clean. `oxlint` exits 0 with no output.
21 routes, 57 source files, 18,771 lines of TSX/TS, of which `src/lib/api.ts` is 1,634 and
`src/ui/primitives.tsx` is 1,082. Every screen is a lazy chunk except the live board.
Next free migration at that survey: **0154**. The current handoff and next free
number are recorded at the end of this document.

**The one architectural rule everything below has to respect.** The console reaches the
database through `security definer` RPCs and nothing else — `orders` grants an admin no
read, `restaurants` hides drafts, `menu_items` hides sold-out dishes. Not one item in this
plan is allowed to buy a feature by adding an admin read policy to a table. Where a
proposal appears to need one (live map, realtime board), the item says how it is done
without one.

---

## Part 1 — What exists today

### The 21 screens, by what they are for

| Group | Screen | What it can do today |
|---|---|---|
| Today | Live orders | Open orders, oldest first, **15s poll**, text search, release delivery, cancel order |
| Today | All orders | Full order book, pager, status + date-range filter, unguarded delete with a reason |
| Today | Support | Ticket queue (0095), oldest-first, open/closed filter, resolve with a note, order photos |
| Today | Alerts | `admin_alerts` + rider no-shows (0130), resolve, suspend a rider, jump to Refunds |
| Today | Gift orders | Gift order list, status transitions, line items |
| Today | Platform | 15 stat tiles, a hand-drawn SVG orders/GMV line, top 10 restaurants, 7/30/90 day |
| Catalogue | Restaurants | Roster with derived status pill, publish/unpublish/delist, delete |
| Catalogue | Add restaurant | 8-step wizard: storefront, address+map, hours, legal, bank, team, menu, review |
| Catalogue | Riders | Roster, add/edit, activate, KYC review + override, pay rates, bank, engagement type |
| Catalogue | People | All four populations in one list, role derived, block with a reason (0088) |
| Catalogue | Gift catalogue | Full CRUD on gift shops/items/categories, delivery fee, availability (0118) |
| Reach | Home hero | Slides with scheduling (live/off/scheduled/expired), two-width photos |
| Reach | Map ads | Creatives beside the tracking map (0125), **views + clicks per ad** |
| Reach | Coupons | Platform coupons CRUD; restaurant coupons read-only except an off switch |
| Reach | Broadcast | Push to customers / riders / restaurants, reach preview, send history |
| Money | Refunds | Queue, approve/decline/issue/mark paid, stalled detection (0149) |
| Money | Settlements | Weekly restaurant settlements, adjustments ledger, mark paid, bank last-4 |
| Money | Rider payouts | Payout list, mark paid, rider bank |
| Money | Rider cash | Cash ledger, deposits, per-rider cap |
| Console | Settings | Admin roster, add/remove admin with a password (0153), rider pay rates |

That is a genuinely complete **transactional** console. What it is not yet is an
**operations** console.

### The tables that have no screen at all

Fifty-eight tables exist. The console touches roughly forty. These are written by the
platform every day and read by nobody:

| Table | Written by | Who reads it today |
|---|---|---|
| `admin_actions` | every admin action, append-only (0092) | **nobody** — the console writes the audit trail and cannot show it |
| `reviews` | customers after delivery (0062) | only as an aggregate `rating` column on Top restaurants |
| `service_areas` | hand-written INSERTs | psql |
| `dispatch_settings` | 0148's relay/contest tuning | psql |
| `delivery_surcharge_settings` | night/rain +₹20 (0129) | psql |
| `payment_settings` | the payment gate that ships OFF (0085) | psql |
| `rider_locations` | every rider, continuously | the customer's tracking map |
| `order_messages` | canned chat, both sides (0061) | the two people in the conversation |
| `coupon_redemptions` | every coupon use | nobody — coupons have no ROI view |
| `account_deletions`, `policy_acceptances` | DPDP compliance (0131) | nobody |
| `whatsapp_events` | 0132's confirmations | nobody |
| `rider_cash_policy` | the cap the Cash page enforces | edited per-rider only |

---

## Part 2 — The gap, in one sentence each

What a Zomato/Swiggy city-ops console has that this one does not:

1. **A control tower, not a list.** They open a map with every live order and every rider
   on it. We open a text table that refreshes every 15 seconds.
2. **The system tells you which orders are in trouble.** They surface breaches; we sort by
   age and let a person do the arithmetic.
3. **One page per entity.** An order, a restaurant, a rider each has a 360° page. Here an
   order's facts are split across the live board's modal, All orders, Support, and Refunds.
4. **Search is global.** One box takes an order id, a phone number, an email; ours are
   four separate per-page filters.
5. **The knobs are in the console.** Surge, dispatch timing, service areas and the payment
   gate are all product decisions made in psql here.
6. **Analytics answers "why", not "how many".** We have 15 counters and one line chart.
   They have funnels, cohorts, cancellation reasons and per-partner scorecards.
7. **Not every operator is an owner.** A support agent can read every bank account on the
   platform, because there is exactly one role.
8. **Work leaves the console.** Finance exports nothing; there is no CSV anywhere except
   the menu importer.

---

## Part 3 — The work, in the order it is worth doing

Legend: `[ ]` not started · **Cost** is rough and includes the migration.

---

### Tier 1 — The operations floor

The four items that change what the console *is*. Everything else is an improvement to a
screen; these four are the reason the screens exist.

#### T1-1 — Order 360: one page per order
- [x] **Shipped 2026-09-05** — migration `0154_one_order_on_one_page.sql`,
      `src/orders/OrderDetailPage.tsx`, linked from Live orders, All orders and Support.

**What landed.** `admin_order_detail(order_id)` returns one `jsonb`: the order, its
restaurant and customer, the items with their chosen options, the live delivery, every
dispatch offer, the payment intent, the refunds, the canned conversation, the three
photographs, the review, the complaints, and the `admin_actions` taken on the order *and
on its refunds*. Verified against the live database — largest payload on the platform is
4.8 kB, all 30 orders return without error.

Four decisions worth keeping:

- **Handover attempt counts, never the codes.** An admin who can read the pickup code can
  close a handover that never happened. `handover` carries the attempt counts only, which
  is the diagnostic support actually needs.
- **Audit details are diffed, not dumped.** 0092 stores `{before: <whole row>, after:
  <whole row>}`; one refund moving `approved → processing → paid` is four complete copies
  of a nineteen-column row. `audit_detail_changes()` reduces that to
  `{status: {from, to}}`. The trail keeps everything; the page is told what changed.
- **A deleted id gets a sentence, not a 404.** The id survives in a customer's inbox and in
  a settlement, so `admin_order_detail` raises "Order ZPQ-1020 was deleted by <admin> on
  <date>. Reason given: …" rather than "No such order."
- **The page is read-only.** Every lever already exists elsewhere with an audit row behind
  it. A second Cancel button here would be a second path to one action.

**Known gap, deliberately not closed.** There is no status-transition log in this schema —
`orders.status` is updated in place — so a delivered order does not remember when it was
accepted. Every row on the timeline is a stored timestamp; `ready_by` is labelled as the
promise it is rather than the `accepted_at` it is not. A true per-transition log with an
actor would be a trigger on the busiest table in the system and is a decision of its own.

**Not yet done from the original scope:** the live board's modal, All orders' modal and
Support's photo viewer still exist and were to collapse into this page. Left standing for
now — deleting three working dialogs is its own change.

Today an order's story is scattered. Its timeline is in the live board's modal, its photos
are in Support, its refund is in Refunds, its chat is nowhere, its payment intent is
nowhere, and the audit rows about it are nowhere. Anyone answering "what happened to this
order?" opens three screens and still cannot see the conversation.

One RPC — `admin_order_detail(order_id)` — returning the order, its items with chosen
options, the status transitions with timestamps and actors, the delivery (offers, contest,
rider, OTP events), `order_messages`, `order_photos`, the payment intent and its
verification state, any refund, and the `admin_actions` rows keyed to it. One page that
renders it as a vertical timeline with the money on the right.

Every other screen then links here instead of opening its own modal. This is the single
highest-leverage item in this document, and it also deletes code: the live board's modal,
All orders' modal and Support's photo viewer all collapse into it.

#### T1-2 — Orders at risk: an SLA engine, not a sort order
- [x] **Shipped 2026-09-05** — migration `0155_the_board_says_which_ones_are_in_trouble.sql`,
      `src/orders/LiveOrdersPage.tsx`.

**What landed.** A one-row `sla_settings` table holds the four time thresholds, and
`admin_orders` — dropped and recreated, because `create or replace` cannot add output
columns — now returns `breaches text[]` and `breach_since`. The board leads with the worst
order rather than the oldest, carries a red pill per breach (the reason on hover), counts
them in the header, and has an "In trouble" filter that narrows client-side from rows it
already has.

All six kinds verified against the live database by synthesising each one inside a
transaction and rolling it back — triggers disabled for that transaction only, so nothing
reached a notification, a push or WhatsApp, and the rollback was confirmed afterwards
(order statuses, payment intents, deliveries, thresholds and all fifteen triggers back as
they were).

Two decisions worth keeping:

- **`dispatch_stalled`, not `relay_exhausted`.** Proving exhaustion means reproducing
  0148's candidate query — every online rider already offered and therefore excluded — as a
  second copy that would drift from the first. "Riders were rung, none is holding it, and
  nothing has been offered since" is cheaper, always true when exhaustion is, and is the
  sentence an admin acts on either way.
- **A finished order is never in breach.** What went wrong on a delivered order is a
  question for its own page and for Analytics, not for a board whose job is what somebody
  can still act on.

**The thresholds are a row, not a form, until T2-2.** They are editable with one UPDATE
today; the settings screen that fronts them is Tier 2 work.

The live board sorts oldest-first and says `whereItIs()`. That is a human doing breach
detection by eye. Zomato's floor is a triage list: the system says *which* orders are
late and *why*.

Define breaches in SQL, beside the data, in a `dispatch_settings`-style settings row so
they are tunable without a deploy:

| Breach | Default | The question it answers |
|---|---|---|
| `unaccepted` | placed > 2 min | Is a kitchen asleep? (the ring exists — 0128/0136 — did it work?) |
| `no_rider` | ready_for_pickup > 5 min, no delivery | Did dispatch run out of fleet? |
| `relay_exhausted` | offers relayed to everyone, nobody took it (0148/0150) | Nobody is coming |
| `eta_slipped` | `eta_at` moved past the promise | The customer is about to call |
| `stuck_prep` | preparing > `prep_minutes` + 10 | The kitchen accepted and stopped |
| `payment_unverified` | placed, intent not verified (0085) | Are we cooking for free? |

The board grows a breach filter and a red count in the header; a breach carries its own
"since" clock. This is the screen ops keeps open all day, and it is currently the screen
that asks the most of the person reading it.

#### T1-3 — The board stops polling, without a read policy on `orders`
- [x] **Shipped 2026-09-05** — migration `0156_the_board_is_told_instead_of_asking.sql`,
      `src/orders/LiveOrdersPage.tsx`.

**What landed.** Statement-level triggers on `orders`, `deliveries` and `delivery_offers`
call `realtime.send('{}', 'changed', 'ops:orders', private => true)`. The board answers the
doorbell by refetching through `admin_orders` — same function, same `assert_admin()`. No
table got a read policy and nothing about an order crosses the socket. The poll survives at
sixty seconds as the fallback, and the header says which of the two the board is running on.

Three decisions worth keeping:

- **The payload is empty, on purpose.** An order id on the wire invites a later change to
  patch a row into the board client-side, and then there are two definitions of what is on
  the board and one of them skips `admin_orders`. A doorbell cannot be misused that way.
- **Statement-level triggers with a transition table.** Per row, one dispatch sweep would
  ring twenty times. Per statement without the `exists` guard, the dispatcher's frequent
  no-op updates would ring on every cron tick — which is the fifteen-second poll again
  wearing a socket. Verified: one row changed rings once, zero rows changed rings not at all.
- **Private channel, admin-only.** `realtime.messages` had RLS on and no policies, so
  private channels denied everyone. This adds exactly one `select` policy, for one topic,
  gated on `is_admin()`. No `insert` policy — the database is the only speaker, and an
  admin trying to write to the channel is refused by RLS.

**Verified as Realtime evaluates it** (role `authenticated`, claims set, `realtime.topic`
set): an admin on `ops:orders` passes; a signed-in customer on `ops:orders`, an admin on any
other topic, and `anon` with no session all see nothing; writes are refused for everyone.

**Not verified end to end.** The socket itself — browser joins channel, hears the event,
refetches — needs a signed-in admin session in a browser, which this work did not have.
The database half is proven; the client half is compiled and unobserved.

The 15-second poll is documented as a deliberate trade (`LiveOrdersPage.tsx:24`): Realtime
would need an admin read policy on `orders`, and the console's structural guarantee is that
it reads through named functions only. Both halves of that can be kept.

A trigger on `orders`/`deliveries` broadcasts into a Realtime **broadcast** channel —
`ops:orders` — carrying **no row data at all**, just `{changed: true}`. The console
subscribes to the channel and, on a ping, refetches through `admin_orders` as it does now,
debounced to at most once a second. No table gets a policy, nothing sensitive crosses the
socket, and the board goes from a quarter-minute stale to sub-second. The poll stays as the
fallback when the socket is down, at a much longer interval.

#### T1-4 — Live map: the control tower
- [x] **Shipped 2026-09-08** — migration `0166_the_floor_seen_from_above.sql`,
      `src/ops/OpsMapPage.tsx` (`/map`), `src/ui/maps.ts`.

**What landed.** `admin_ops_map(service_area)` returns one object: the live orders with
both ends of each journey, the riders currently carrying one, the towns, and the fleet
counts. The screen draws kitchens, doors and riders as pins with a line per journey,
fits the view to whatever is live, filters by town from the address bar, and lists the
same thing beside the map so it is still useful when the basemap is not there.

Four decisions worth keeping:

- **The order layer is `admin_orders`, called from inside the RPC.** What is live and what
  is in trouble are already decided once (0155); restating either here would be two
  definitions of a red pin drifting apart at the speed of whichever one somebody
  remembers to edit. The inner call runs its own `assert_admin()`, which passes because
  the outer one already did.
- **There is no idle-rider layer, and there cannot be one.** This item asked for pucks
  coloured idle / offered / carrying. The first does not exist in the database and that is
  deliberate: `purge_rider_locations` (0057, inside the dispatcher's five-second tick)
  drops every position older than ten minutes and every position belonging to a rider with
  nothing live. A rider's whereabouts are kept exactly as long as a job justifies knowing
  them. So the map draws who is carrying something and the header says how many of the
  fleet are online and standing by — the sentence that stops an empty map from reading as
  a failed query.
- **One loader, now shared.** `MapPicker` had the key, the script injection and the API
  types inside it; a second copy for this screen would have had its own promise cache and
  the two would have injected two copies of the Maps script into one page. Both now go
  through `src/ui/maps.ts` (which replaces `mapsKey.ts`). Still no map dependency added.
- **It polls, at fifteen seconds, and says when it last refreshed.** 0156's doorbell rings
  on orders and deliveries; what moves on a map is a rider, every few seconds, and nothing
  rings for that.

**Verified against the live database** in a rolled-back transaction. The platform has **no
live orders** — the newest order is from 27 August — so the layers were proven by
synthesising one: an order moved to `preparing` with a fifteen-minute-old `ready_by`, its
delivery moved to `picked_up`, and a rider position dropped between the kitchen and the
door, with triggers off for the transaction so nothing reached a notification, a push,
WhatsApp or the order ring. The order came back with both ends' coordinates and the
`stuck_prep` breach that `admin_orders` reports for the same order; the rider came back
with heading, speed and the job; the fleet counts moved from 0 to 1 on both `on_a_job` and
`with_a_position`; the town filter returned it under Sadri and hid it — rider included —
under Falna; a blank filter is no filter. A non-admin is refused, `anon` holds no grant,
and after the rollback the order was `delivered` again with sixteen deliveries and no
positions, exactly as before.

**Not verified end to end.** The basemap itself needs a signed-in admin session in a
browser. A key is present in `.env.local`, so this one is one sign-in away from being
seen.

`rider_locations` is written continuously and the console has never drawn it. The customer
app already has the Google basemap and the key handling (Google tiles, key in
`android/local.properties`, free unlimited); the console would need its own browser key,
referrer-restricted.

One RPC — `admin_ops_map()` — returning every on-duty rider's last position, state and
current job, plus every live order's restaurant and drop point. Riders as pucks coloured by
state (idle / offered / carrying / breach), orders as pins coloured by T1-2's breach state,
click either to open its 360 page. A town filter, because `service_areas` says there are
three live towns and a manager works one.

This is what "advanced" looks like from across the room, and it is the screen a founder
demos. It is fourth only because it is worth less than the three above it on a bad day.

---

### Tier 2 — The knobs, brought in from psql

> **Shipped 2026-09-05** — migration `0159_the_knobs_come_in_from_psql.sql`,
> `src/settings/ServiceAreasPage.tsx` (`/settings/areas`) and
> `src/settings/PlatformSettingsPage.tsx` (`/settings/platform`).
>
> Two screens rather than five: service areas earn their own, and the three
> single-row settings tables are three cards on one page because they are read
> together and a round trip each would be three chances to draw a page half from
> before somebody's change.
>
> **Two of this tier's premises were wrong, and checking beat assuming.**
> T2-4 said the payment gate ships off and one statement arms it — it has been
> **armed since 2026-08-29**, so the screen is not a switch waiting to be thrown
> and the dangerous direction is now *off*. T2-5 said the rider cash cap is
> edited one rider at a time — it is a single platform-wide row and the Cash
> screen has edited it since 0076. Nothing was built for it; the platform page
> shows the figure and links there.
>
> **A leak caught on the way.** Auditing `delivery_surcharge_settings` would have
> copied `weather_api_key` into `admin_actions` on every save — a table this plan
> intends to put a screen in front of. `record_admin_action` now takes optional
> extra arguments naming columns to leave out, which is additive: all twenty-three
> existing triggers pass one argument and are unaffected. Verified: the audit row
> for a surcharge change records `night_amount: 20 → 25` and contains no key.
>
> Also verified against live data — the town list carries its kitchens and a
> month of orders (Sadri 9 and 26; Ghanerao 0 and 0); opening a town with no
> kitchen is refused in a sentence; a new town slugs its own id and arrives
> closed; dispatch and surcharge nonsense is refused in words; and a non-admin
> gets nothing. All of it rolled back.

Five product levers currently live in SQL files and a psql session. Each of these is a
small screen over a table that already exists — the cheapest real capability in this
document, and the one that stops requiring an engineer for a business decision.

#### T2-1 — Service areas
- [ ] **Cost:** 1 migration + ~200 lines · **Route:** `/settings/areas`

Where we deliver is data, not code: adding a city is one INSERT and no app release. That
INSERT is still hand-written. Live today: Falna, Ranakpur, Sadri; Ghanerao seeded and
switched off. A table with a switch, a name, a centre and a radius, plus the town-lock rule
from 0126 stated on screen so nobody switches on a town with no kitchen in it.

#### T2-2 — Dispatch tuning
- [ ] **Cost:** ~150 lines · **Route:** `/settings/dispatch`

0148's ring is 15 seconds exclusive, then it relays; two riders reaching for one order are
settled by distance inside a 2-second window; 0150 gives up after the fleet is exhausted.
Those four numbers are the whole feel of the delivery network and none of them is
adjustable without a migration. A form with four fields, a "what this means" paragraph per
field, and an audit row per change.

#### T2-3 — Surge and surcharge
- [ ] **Cost:** ~150 lines · **Route:** `/settings/pricing`

`delivery_surcharge_settings` (0129): +₹20 after 8pm, +₹20 in rain, both riding in
`surge_fee`, riders getting none of it. Ops should be able to switch the rain surcharge off
during a false weather reading without a deploy, and the screen should state the two facts
that are easy to forget — riders are not paid from it, and the weather feed is on a
non-commercial licence.

#### T2-4 — The payment gate
- [ ] **Cost:** ~80 lines · **Route:** `/settings/payments`

0085's trigger ships **off**; one SQL statement arms it. That statement is the difference
between orders being cooked for verified money and cooked on trust. It deserves a switch
with a two-step confirmation, the current state shown in plain words, and — importantly —
a count of unverified live orders beside it so nobody arms it into a queue of orders that
will all fail.

#### T2-5 — Rider cash policy, platform-wide
- [ ] **Cost:** ~60 lines · folded into `/cash`

`rider_cash_policy` is edited one rider at a time from the Cash page. The default cap that
applies to everyone else is invisible. One card at the top of the existing screen.

---

### Tier 3 — Reading what we already write

#### T3-1 — Audit log viewer
- [x] **Shipped 2026-09-08** — migration `0164_somebody_reads_what_somebody_did.sql`,
      `src/settings/AuditPage.tsx` (`/settings/audit`).

**What landed.** `admin_list_actions` filtered by actor, action, target type, target id
and a date window, with `total_count` for the pager; `admin_action_filters` behind the
three dropdowns; one screen that reads them, with every filter in the address bar. All
1,103 rows in the live trail render — the four action kinds, the thirteen target types,
and the three detail shapes.

Four things worth keeping:

- **Two of these functions already existed on the live database, and no migration file
  recorded them.** An earlier attempt at this screen applied them by hand and its
  migration was never committed, so the schema had an eight-argument `admin_list_actions`
  the files did not. That is the ledger drifting in the direction nobody notices —
  everything works until somebody rebuilds from `supabase/migrations`. 0164 is written to
  be that record.
- **0092's four-argument signature is dropped, not replaced.** Adding arguments creates a
  *second* function beside the first, and PostgREST picks by the argument names it is
  handed: the day somebody calls it with the old four they would silently get the old
  body, with no date window and no total count.
- **The payload is diffed, the snapshots are not.** `detail` comes back through
  `audit_detail_changes` (0154), so an update is the columns that changed; an insert and a
  delete keep the whole row, because there the row *is* the change — and a deleted order's
  snapshot is the only copy of it left anywhere. A named action like `publish_forced`
  writes its own object (`{name, reason, missing[]}`) and is printed as written: those are
  the rows this screen exists for.
- **Nothing is masked and nothing exports.** Rider licence and ID-proof numbers are in the
  trail and are shown, because the same admins read them on the KYC screen already. There
  is no export button, and the database clamps a page at 200 however it is asked.

**Verified against the live database** in a rolled-back transaction, impersonating a real
admin: filter counts match plain counts on the table, a lower-cased order id still finds
its rows, the date window is half-open as intended, the limit clamps, a signed-in
non-admin and an anonymous caller are both refused by `assert_admin()`, and `anon` holds
no execute grant on either function. Over HTTP, PostgREST resolves both by these exact
parameter names and refuses `anon` at the grant.

**Not verified end to end.** The screen itself needs a signed-in admin session in a
browser, which this work did not have — same gap as T1-3's socket half. The database half
is proven; the page compiles, lints and builds.

`admin_actions` has been append-only since 0092 and the console has never shown it. Every
publish, block, refund, cancel, delete and override is in there with the admin's email.
A filterable list — by admin, by action type, by date, by target — plus a link into the
target's 360 page. This is also what makes T4-1's narrower roles auditable rather than
merely restrictive.

Non-obvious: the console reads `admin_actions` only via RPCs and the table is append-only
via triggers. Keep both — this is a read-only screen over a new `admin_list_actions`
function, and it must never grow an export-everything button that turns the audit trail
into a spreadsheet on somebody's laptop.

#### T3-2 — Reviews and ratings moderation
- [x] **Shipped 2026-09-08** — migration `0165_a_review_can_be_taken_down.sql`,
      `src/reviews/ReviewsPage.tsx` (`/reviews`).

**What landed.** `admin_reviews` (the queue, filtered by restaurant, by a rating band and
by whether anything was written, with `total_count`), `admin_review_summary` (whether
reviews are arriving at all) and `admin_delete_review` (removal, with a reason the
database refuses to accept blank). One screen that reads all three.

Four decisions worth keeping:

- **Removal is a delete, not a `hidden_at` flag.** Three readers already select from that
  table — `restaurant_reviews`, `vendor_reviews` and the order-360 page — and the first one
  written without the flag would put a removed review back in front of customers. Nothing
  is lost by it: this migration puts the standard 0092 audit trigger on `reviews` first, so
  the whole row is kept in `admin_actions`, and `admin_delete_review` writes a second,
  named row carrying the reason and the sentence. Both read in 0164's screen. The trigger
  also catches the review that disappears when an order is deleted, which until now went
  silently.
- **The last review leaving means unrated, not a frozen average.** 0062's recompute is
  guarded by `agg.n > 0` so a *seeded* rating survives until a real one replaces it — which
  also means removing a kitchen's only review would leave that one review's score standing
  forever. The RPC finishes what the trigger deliberately declines to: no reviews left puts
  the restaurant back to `0.0 / 0`, the state eleven of the twelve kitchens are in today.
  ⚠️ The same hole is still open on `delete_my_account` (0081) — named in the migration,
  not fixed, because it is a different path with different rules.
- **The refund status rides on the row.** One star written after a refund was refused is
  not a review of the food, and that is the review this screen exists to catch. Making an
  admin open another screen for the second half of the fact means they judge the first
  half alone.
- **The summary is the point on a platform with four reviews.** Arrival rate against
  delivered orders, how many carry a sentence, both averages. A moderation queue that
  opened on a near-empty list without saying so would read as broken rather than honest.

**Verified against the live database** in a rolled-back transaction, including the
destructive half: the queue and its filters, the summary, a blank reason and an unknown
order both refused, one review of four removed (restaurant 5.0/4 → 5.0/3, rider 4.7/3 →
4.5/2), the two trail rows written, then all four removed (restaurant → 0.0/0, both riders
→ 0.0/0) and the empty-table summary returning nulls rather than dividing by zero. A
signed-in non-admin is refused by all three. Confirmed afterwards that the rollback left
the four reviews, both ratings and an empty trail exactly as they were. Over HTTP,
PostgREST resolves all three by name and refuses `anon` at the grant.

**Not verified end to end.** The screen itself, again, needs a signed-in admin session in a
browser.

`reviews` is keyed by order and trigger-computes `restaurants.rating` (0062). The console
can see the average and never the sentences. Zomato's console has a review queue for one
reason: a review that names a rider, contains abuse, or is retaliation after a refused
refund has to be removable, and removing it has to recompute the rating.

Nothing on the platform is meaningfully rated yet, which makes every `order by rating` a
coin flip — a moderation screen is also the first place anyone will see whether reviews are
actually arriving.

#### T3-3 — Coupon ROI
- [x] **Implemented 2026-12-16; deployment pending** — migration
      `0172_what_a_coupon_brought_back.sql`, `src/coupons/CouponPerformance.tsx`,
      folded into `/coupons`.

The report offers rolling 7/30/90-day and all-time windows, preserved in the URL.
Per code it shows recorded uses, delivered/open/cancelled-or-rejected counts,
delivered discount spend (including waived delivery), delivered GMV, unique new
and returning customers, and spend as a percentage of GMV. First-order checks
look across the customer's full delivered history, not just the selected window.
It describes a spend ratio, not profit or incremental sales; refunds are not
deducted and deleted orders no longer contribute. Existing lifetime cap/usage
figures and coupon editing stay as they were.

Verified: admin production build and lint, plus the actual migration against an
isolated PostgreSQL 18 database using `supabase/tests/coupon_performance.sql`.
The fixture tests cover amounts, status exclusions, free delivery, date boundaries,
repeat customers, zero GMV, invalid windows and admin/anonymous access. Production
migration application and a signed-in browser smoke check remain outstanding.

`coupon_redemptions` records every use and nothing reads it. Per code: redemptions, total
discount given, GMV on those orders, new customers vs repeat, and the resulting
discount-to-GMV ratio. Ops currently switches a code off because it *feels* expensive.

#### T3-4 — Compliance queue
- [x] **Implemented 2026-12-16; deployment pending** — migration `0175`,
      `src/settings/CompliancePage.tsx` at `/settings/compliance`.

The original premise was wrong: `account_deletions` holds anonymous receipts for
**completed** closures, not pending deletion requests. The screen reads those receipts
and the actual policy versions/documents accepted, with pagination and an app filter.
It has no actions, exports, invented deadlines or attempt to recover a deleted identity.
Counts describe records, not distinct people or proof of current-policy coverage.
Verified with isolated SQL fixtures and a fixture-backed browser flow.

#### T3-5 — WhatsApp and push delivery health
- [ ] **Cost:** ~120 lines · folded into `/broadcast`

`whatsapp_events` (0132) and the broadcast `recipient_count` between them can answer "did
the customer actually get told" — currently the send history says how many were *addressed*,
not how many arrived. Worth doing when the UTILITY template clears Meta, not before.

---

### Tier 4 — The console as a product

#### T4-1 — Scoped roles
- [ ] **Cost:** 1 migration + ~200 lines · touches every RPC's guard

`SettingsPage.tsx:20` states the current position outright: *there is no lesser admin role
and deliberately so — a half-privileged admin who can see bank details but not edit them is
a distinction that sounds useful and protects nothing.*

That argument is correct about *that* split and wrong about the one that matters. The real
split is not read-vs-write on one screen, it is **which screens exist for you**:

| Role | Sees | Does not see |
|---|---|---|
| `owner` | everything, incl. adding admins | — |
| `finance` | settlements, payouts, cash, refunds, bank details | menu, content, riders' documents |
| `support` | live board, orders, tickets, alerts, order 360, refund *requests* | bank accounts, licence numbers, settlements, admin roster |
| `catalogue` | restaurants, menu, gifts, content, coupons | money, people, documents |

A support agent hired next month does not need every restaurant's account number and every
rider's ID document to answer "where is my food". That is not a philosophical distinction;
it is the reason the role exists. Enforced by a sibling of `is_admin()` —
`has_admin_role(role)` — in the database, not in the sidebar. The sidebar hiding a link is
cosmetic; the RPC refusing is the control.

**This is the one item here that needs a decision before it is built**, because it reverses
a decision already written into the code.

#### T4-2 — Global search and a command palette
- [x] **Shipped 2026-09-05** — migration `0157_one_box_that_finds_anything.sql`,
      `src/ui/CommandPalette.tsx`, mounted in `AppShell`.

**What landed.** `admin_search(q)` asks four arms at once — orders, restaurants, riders,
people — and Ctrl/Cmd-K opens a palette over any screen. Matches an order id (exact or
prefix), an invoice number, a phone on its last digits with or without `+91`, an email
anywhere in it, or a name. With the box empty it lists the twenty-two screens, so it is
also how you get around; arrow keys and Enter throughout.

Verified against live data: an order id finds one order; `+91 93584 55193` and
`9358455193` return the same four hits; a name finds five restaurants; one character finds
nothing; an all-letters query does **not** match every phone on the platform (the trap
`admin_orders` documents, which has four more places to fall into here); and a rider
appears once as a rider rather than twice.

Two decisions worth keeping:

- **`id` is the handle the console navigates by, not the primary key.** For a person that
  means the email, because a uuid is the one thing about a customer no screen here can look
  up. Riders and people land on their roster with the search applied — neither has a page
  of its own, and inventing a route with nothing behind it would be worse than the honest
  hand-off.
- **The search glyph came out of the font, not from a drawing.** `ZopiqIcons.search`
  already existed at `0xe30c`, so it went into the generator's WANTED list and was
  regenerated — same drawing the three apps use, by construction.

**Two small things came with it.** The Riders roster had no search of any kind and now has
one (the palette needed somewhere to send a rider). Both it and People read `?q=` from the
URL, following the param rather than reading it once — arriving from the palette while
already on that screen does not remount, so an initial value would be the previous query.
That is the first slice of T4-3, done because T4-2 could not work without it.

One `admin_search(q)` that recognises an order id, a phone number, an email, a restaurant
name or a rider name and returns typed hits. Plus the palette's second half: jump to any of
the 21 screens by name. Four per-page search boxes stay; this is the one that works when
you do not know which page the answer is on.

#### T4-3 — Filters in the URL
- [x] **Shipped 2026-09-05** — `src/ui/urlState.ts` plus seven screens. No migration.

**What landed.** Two hooks — `useUrlState` and `useUrlPage` — and adoption across All
orders (search, status, range, restaurant, page), Support (filter, page), Refunds,
Settlements, Rider payouts, People (filter, search) and Riders (search). A filtered view is
now a link: "the stalled refunds for Sadri" can be sent rather than described.

Four rules the hooks enforce, so seven screens cannot each decide differently:

- **A default is absent, not written.** `/orders` and `/orders?status=any` are the same
  screen, so only one of them is ever in the address bar and "is this link filtered?" stays
  answerable at a glance.
- **A change replaces rather than pushes.** Choosing four filters in a row would otherwise
  put four entries in history and make the back button walk them one at a time.
- **The URL is not trusted.** Anything with a fixed set of values is checked against it, so
  a hand-typed `?status=nonsense` shows the default instead of reaching an RPC as an order
  status.
- **`?page=2` means the second page.** The hook holds the 1-based number a person reads and
  returns the 0-based one the RPCs take, in one place rather than five chances to be off by
  one in the direction that silently skips fifty orders.

**Two knock-on fixes.** `admin_all_orders`' loader used to set the applied search term
after a successful fetch; with the term living in the URL that would be a loop — the effect
that reads it would be the thing that wrote it — so submitting now writes the address bar
and the navigation runs the search. And People and Riders lost the seed-then-follow effect
T4-2 gave them two days ago: the URL is the box now, not a value copied into one, so there
is no second copy to disagree with it.

Every filter, page number and search term on every list is component state. A support lead
cannot send a colleague "the stalled refunds for Sadri" — there is no link for it, and a
refresh loses your place. One `useListState` hook syncing to the query string, adopted
screen by screen. This is also the prerequisite for anything resembling saved views.

#### T4-4 — Exports
- [x] **Implemented 2026-12-16** — `lib/csv.ts` and `ui/ExportCsv.tsx`.

Orders, settlements, rider payouts, cash balances and individual rider ledgers, refunds,
coupon performance, outcome reasons, hourly demand and weekly customers export their
currently displayed rows. The label includes the row count; paginated orders never imply
an all-pages export. Columns are explicitly selected; no bank-detail object is serialized.
Unicode, multiline cells and spreadsheet formula prefixes are covered by unit tests.
The browser smoke checks actual generated CSV content, including a malicious fixture name.

Explicit exception: **not** the audit log (T3-1), and **not** anything carrying a full bank
account number — the RPCs return last-4 only and that stays true of the file.

#### T4-5 — A data layer
- [~] **Shared core, report and four-list adoption implemented 2026-12-16** —
      `lib/queryClient.ts`, `lib/useQuery.ts`, `ui/QueryProvider.tsx`.

The Platform summary, order diagnostics, customer cohorts, coupon performance and
compliance records share a bounded, memory-only cache. Keys include their filters;
fresh results last thirty seconds; concurrent reads share a promise; stale results
remain visible during refresh; focus/online events revalidate active queries. The
provider is keyed by the signed-in account and discarded at sign-out, so another
account cannot inherit it. Bank details, private detail sheets, money workflows and
realtime counters remain outside this cache. Unit tests cover dedupe, retry, staleness, key/session
separation, inactive queries and eviction; the browser checks navigation and refresh.

**Second slice:** Restaurants, coupon codes, Reviews (including the rating summary
and shared restaurant dropdown), and People now use the same cache. `queryChanges.ts`
lists the exact successful mutation RPCs that invalidate affected read keys, including
wizard/team/menu edits made outside those list pages and order/refund context changes.
The provider subscribes only for its signed-in session. Failed writes invalidate nothing;
inactive variants are marked stale and active variants refresh. A version guard detaches
pre-write requests so neither a late result nor a late error can overwrite post-write data.
Forms retain their own draft state, and refreshes keep list rows visible with a status line.

Verified: 21 admin unit tests, production build, lint, and the browser smoke suite.
New browser cases cover shared reads across screens, a held pre-edit request during a
wizard save, successful/refused coupon writes, creation/deletion refreshing the report,
People moderation with uncached private sheets, review pagination/summary invalidation,
and initial-load retry. This slice adds no migration or dependency change.

Still pending: remaining older read screens where caching is useful. No automatic
response caching was added to `rpc()` and no money/action response is cached.

Every page hand-rolls `useState(null) + useEffect + useCallback(load)`. Twenty-one copies of
the same six lines, no cache, no dedupe, no stale-while-revalidate, so every navigation
re-fetches from cold and every screen re-implements its own error banner. A single
`useQuery`-shaped hook over the existing `rpc()` — cache by key, revalidate on focus, share
in-flight requests — removes roughly 400 lines and makes navigation instant.

A library (TanStack Query) would do this better and is the obvious suggestion. Rule 4 makes
it an explicit ask, not a convenience: **flagged here, the user chooses.** The hand-rolled
version is ~200 lines and has no upgrade treadmill.

#### T4-6 — Bulk actions
- [~] **First slice implemented 2026-12-16** — bulk switch-off of live coupon codes
      and bulk acknowledgement of open no-show alerts.

Both retain the existing RPC per row and its existing audit path. The shared runner allows
at most three requests in flight; results are per row, failures stay selected, and nothing
is retried silently. A confirmation names the exact targets. Clearing alerts does not
suspend riders and does not select self-clearing refund alerts. Unit tests and browser
tests cover partial failures and verify one call per target.

Still pending: restaurant/menu bulk changes and finance batches. Menu availability needs
a narrow existing/new RPC rather than sending stale whole-dish forms, and payouts still
need a separate transfer reference per payment; no blanket "paid" action was added.

Multi-select on the list screens that have a repetitive action: pause several restaurants
before a storm, resolve a batch of alerts, mark a week of payouts paid, switch off a group
of menu items. Each bulk call is still one RPC per row so the audit trail stays one row per
action — the batching is in the UI, never in the database.

#### T4-7 — Keyboard-first operations
- [x] **Implemented 2026-12-16** — `ui/KeyboardShortcuts.tsx` and shared row focus styles.

`/` focuses page search (global search if the page has none), `j`/`k` focus rows with
real links, Enter uses the link's normal navigation, and `g` then a letter jumps among
nine work queues. `?` opens the shortcut reference. Text entry, composition, modifier
keys and open dialogs are guarded. Rows containing only payment/destructive buttons
are not keyboard-navigation targets. Verified in the browser, including typing and modal guards.

`/` focuses search, `j`/`k` move the selection, `Enter` opens, `Esc` closes, `g` then a
letter jumps to a screen. A dispatcher working a busy evening does not want a mouse. Cheap,
and it compounds with T4-2.

#### T4-8 — An in-console alert bell
- [x] **Implemented 2026-12-16; deployment pending** — migration `0173`,
      `ui/AttentionBell.tsx`, `ui/OpsEventsProvider.tsx`.

Open alerts, food/gift tickets and refunds requiring attention are counted in the shell.
An accessible dialog previews eight items, with refunds first and oldest first within each
queue, and links to the existing action pages. A single private `ops:orders` subscription
and minute fallback now serve both the live board and the bell. Changes to the three queue
tables ring that same empty broadcast; no table read policies or row payloads were added.
Background refresh pauses and resuming refreshes immediately. SQL tests cover queue
thresholds, preview limits, access control and statement-level/no-op trigger behaviour.

---

### Tier 5 — Analytics that answer "why"

The Platform screen has 15 counters, one line and a top-10. Everything below is a new RPC
plus a section on that screen; none of it needs a new page, and none of it needs a chart
library.

- [x] **T5-1 Recorded order progress** — implemented 2026-12-16 (`0174`,
  `analytics/OrderInsights.tsx`). Placed → known accepted → known collected → delivered.
  The schema has no complete transition log: milestones/later states establish progress,
  open orders may still progress, and missing legacy evidence is never presented as a known loss.
- [x] **T5-2 Cancellation and rejection reasons** — implemented in the same snapshot.
  Exact recorded reasons are grouped, blanks are explicit, and percentages use the
  corresponding outcome as their denominator. Both diagnostics follow rolling 7/30/90-day
  placement cohorts and a town filter in the URL.
- **T5-3 Restaurant scorecard.** Per partner: acceptance rate, median accept latency, promised
  prep vs actual, rejection rate, refund rate, rating, GMV trend. The Restaurants roster shows
  a status pill and a menu count; this is the number that says whether to keep them.
- **T5-4 Rider scorecard.** On-time %, offer acceptance rate, no-shows (0130), cash exposure
  against the cap, KYC expiry runway, hours on duty. Scattered across three screens today.
- [x] **T5-5 Demand by hour and town** — implemented in `0174`: an accessible 7×24
  table of placed orders in IST, including zero-count hours and cancelled attempts.
  Town attribution follows the restaurant's current service area and says so on screen.
- **T5-6 Menu performance.** Items never ordered in 30 days, items that are the reason for an
  order, the effect of the ₹10 platform markup. 685 items exist and nobody knows which ten
  earn the money.
- [x] **T5-7 Repeat rate and cohorts** — implemented 2026-12-16 (`0176`,
  `analytics/CustomerCohorts.tsx`). Weekly distinct new/returning delivered customers,
  plus first-order cohorts and later-week return rates over 4/8/12 weeks. First-order
  history is all-time; weeks are Monday–Sunday IST; future cells are null and the current
  week is explicitly incomplete. No customer identities leave the RPC. SQL fixtures and
  browser checks pass. Migration deployment remains pending.

---

## Part 4 — What this plan deliberately does not propose

Written down so it is not re-proposed in six months:

- **No charting library.** `AnalyticsPage.tsx:29` argues the SVG polyline is thirty lines
  and a dependency is an explicit ask. Tier 5 stays within hand-drawn SVG until a chart is
  needed that genuinely cannot be.
- **No admin read policy on `orders`, `restaurants` or `menu_items`.** T1-3 exists
  specifically to get realtime without one.
- **No rollup or summary tables for analytics.** `PlatformStats`' comment holds: at this
  volume, a stored figure is a figure that can be wrong.
- **No self-service anything.** Restaurants are onboarded by admins, forever.
- **No refund path for gifts.** Built in 0115, torn out in 0116; a "gift refund" button is
  a rebuild of a decision already made twice.
- **No second path to an existing action.** `AlertsPage.tsx:34` is right — one action, one
  audit row, however it is reached. Bulk actions (T4-6) obey this.
- **No dark mode.** The console lives on a desk under office lights, and the clean-premium
  rule already fixed the palette.

---

## Part 5 — Suggested order

Nothing here is a dependency chain except where noted, so the order is by value per day of
work.

| Phase | Items | Why here |
|---|---|---|
| **1** | T1-1 Order 360, T1-2 SLA breaches | The two that change daily work. T1-1 also deletes three modals. |
| **2** | T1-3 realtime ping, T4-2 global search, T4-3 URL filters | The console stops feeling like a set of forms. T1-3 unblocks T4-8. |
| **3** | T2-1…T2-5, the knobs | Five small screens, one afternoon each, and psql stops being a business tool. |
| **4** | T3-1 audit viewer, T3-2 reviews, T3-3 coupon ROI | Reading what we already write. |
| **5** | T1-4 live map | Big, visible, and worth more once T1-2 gives the pins a meaning. |
| **6** | T5-1…T5-7 analytics | Each one is an RPC and a section; do them in the order somebody asks a question. |
| **7** | T4-5 data layer, T4-4 exports, T4-6 bulk, T4-7 keyboard, T4-8 bell | Polish that compounds. |
| **later** | T4-1 scoped roles, T3-4 compliance, T3-5 messaging health | T4-1 needs a decision; the other two wait on a hire and on Meta respectively. |

**Migrations:** next free is **0177**. The locally implemented `0172`–`0176` must be
applied in order before deploying this console build. They have been tested against
isolated fixture schemas, not applied to production. See `supabase/tests/README.md`
and `apps/admin-web/README.md` for verification and deployment notes.
(**0160 is a hole** — it was claimed by the abandoned first attempt at T3-1, which landed
its functions on the live database and never committed a file. The work is 0164; nothing
should ever be numbered 0160.)

**One open question.** T4-1 reverses a decision written into the Settings screen's own
comment. Everything else in this document extends the console as it is; that item changes
what an admin *is*. Worth answering before Phase 3, because the knob screens are exactly the
ones a support agent should not have.

### Handoff — 16 December 2026

Build, lint, the admin unit suite, all five isolated SQL report suites and the
fixture-backed browser smoke pass. CI now checks the admin build/lint/unit suite.
Production application of `0172`–`0176`, production Realtime checks and a signed-in
admin smoke remain pending; no production write or deployment was performed.
Dependency versions and both lockfiles remain unchanged. Dining is deferred by the owner.

Next work, by value:

1. Apply and verify this reviewable batch before stacking more schema-dependent UI.
2. Continue data-layer adoption for suitable older read screens. Restaurants,
   Coupons, Reviews and People now share cached reads with explicit invalidation
   after successful actions. Keep bank details and money-moving responses uncached.
3. Restaurant/rider scorecards (T5-3/T5-4), after checking which timestamps exist.
   A full accept-latency or on-duty-hours series cannot be reconstructed from
   current state alone; do not fill missing history with guessed measurements.
4. Finish bulk catalogue operations through narrow per-row RPCs. Preserve
   separate payment references and confirmations for any finance expansion.
5. Menu performance (T5-6), with historical price/markup limitations stated.
6. Messaging health (T3-5) after verifying the send-side evidence and external
   template status. Scoped roles (T4-1) still need the owner's role/access decision.
