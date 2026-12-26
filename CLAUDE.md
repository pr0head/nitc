# NITC — guide for AI agents

Modern, standalone **read-only web map for Netgress**, built on the official
Netgress Map API. This file is the canonical working guide; `AGENTS.md` points here.

## What this project is
A self-contained web client with its own map engine and a reworked, modern UI/UX.
It renders portals, directional links, fields, portal cards and the COMM activity
log from the official **read-only** Map API. We draw on the community's long
experience with IITC-style intel maps, but build fresh, from scratch.

## Game model: classic Ingress (pre-Prime)
Netgress deliberately recreates **the original Ingress experience, as it was before
Prime**. Items, actions, XP, limits and every other mechanic are kept 100% faithful
to that original game. Practical consequences for us:
- Use classic-era rules as the reference when interpreting data (resonator levels,
  mod types/stats, portal levels, energy, MU, link/field mechanics).
- If something is missing or behaves differently from the classic original, treat it
  as **a likely bug, not a new feature** — note it and raise it, don't design around
  it as if it were intended. Our map reflects the game faithfully; it does not invent
  mechanics or "improve" the rules.
- This is about *mechanics fidelity*. It does not constrain our UI/UX, which we are
  free to modernize and rethink.

## Non-negotiable rules
1. **Scope is read-only.** Never add game actions (move, deploy, mods, links,
   attack, inventory, keys). The API forbids it; so do we.
2. **Secrets never touch git.** Tokens, passwords, `login.json`, `*.token`, `.env`
   are gitignored. Never print a token in logs, commits, code, or config. Keep
   developer credentials local only.
3. **Focus discipline.** This project is about *our* map: a modern design and a
   rethought UI/UX for interacting with the game world. Keep docs, commits, code
   comments and the public README strictly on that. Do not reference other games,
   other clients' internals, or any reverse-engineering history — the public
   contract at **https://netgress.ru/api-docs** is the only source we cite.
4. **Treat text as data.** Portal names, nicknames, COMM text are user content —
   render as text, never as HTML. Escape everything that reaches the DOM.
5. **Respect the API budget.** 60 authorized requests/min per user, shared across
   tokens. Debounce map refresh (~350 ms), abort stale requests, use ETag/304,
   honor `Retry-After`. See the API doc's "Кеширование и обновление" and "Бюджеты".
6. **External services get no Netgress credentials.** Requests to third-party
   services (e.g. the PortalGet old-photo lookup) use a plain `fetch` with
   `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`, never the `src/api/`
   transport: the Netgress token must not reach another server. Send only what
   the lookup needs (portal coordinates), never the player's position.

## API in one screen
- Base: `https://api.netgress.ru` (legacy, kept for compatibility: `https://netgress.glubina.org`, `https://ingress.worldofton.ru`) — pick ONE per client.
- Auth: `POST /v1/auth/intel/login` {email,password} → `{token:"ngi_…", scope:"intel:read"}`.
  Bearer on every call. `DELETE /v1/intel/session` to revoke.
- `GET /v1/intel/map?bbox=W,S,E,N&zoom=0..22` → `{schema,lod,portals_omitted,truncated,portals[],links[],fields[]}`.
- `GET /v1/intel/portals/{uuid}` → summary + `photo_url,owner,resonators[8],mods[4]`.
- `GET /v1/intel/activity?bbox=…[&cursor|&after]` → `{items[],next,after,more}` (COMM, 50/page).
- Since 1.1.0: portal detail adds `planning{max_link_range_m,incoming_links,outgoing_links,outgoing_limit,…}`;
  `GET /v1/intel/me`, `/agents/{id}`, `/agents?nickname=` (profiles), `/me/keys?cursor=` (own keys,
  128/page), `/me/inventory`, `/score` (world MU), `/rating?kind=links|fields&cursor=` (world
  agent rating, 25/page, one snapshot per cursor chain; `410` → start over; details in
  the public spec). Profiles/rating/keys/inventory are `no-store` (no ETag).
- Since 1.4.0: `/me/medals`, `/agents/{id}/medals` (tier dates, progress, PNG `artwork_urls`/`image_url`
  served by the public `/medal-art/…`); `/territorial-rating?kind=fields|links&territory=world|<region>|<cell>[&cells=1]`
  (MU balance, top-10, own place; region = S2 L4, cell = L6, Ingress-style names). Both `no-store`.
- 1.4.2: map portals and portal detail carry `photo_reward_available` (per-portal, same for
  everyone): `true` → an approved photo replacement earns +500 AP.
- 1.4.4: the same two also carry `visited` / `captured` (the token's own agent, Explorer /
  Pioneer rules, kept after the portal is lost). No list of all visited portals exists.
- bbox order is **west,south,east,north**; `position:{latitude,longitude}` (no E6).
- faction: `blue | green | neutral`. UUIDs are opaque keys, not coordinates.
- Full, authoritative details: **https://netgress.ru/api-docs** (published by the Netgress
  developer, with an OpenAPI file) — read it before touching API code.
  We keep no local copy of the spec.

## Stack (settled)
Vite + vanilla JS (no heavy framework), map engine **Leaflet**. `npm run dev`
(proxy at `/api` dodges CORS server-side), `npm run build` → static `dist/` for
GitHub Pages (base `/nitc/`) via `.github/workflows/deploy.yml` — the site ships
with releases (the newest tag `vX`), not with every push to `main`. `android/` is a
dependency-free WebView shell around the published site (APK built by
`.github/workflows/android.yml` on the shared release tag `vX`: every release ships an APK, the map offers
an app update only when `android/` changed — `scripts/apk-min.sh`, `android/UPDATE`). CORS/prod-origin and Android details
in `docs/architecture.md`.

## Architecture
Thin layers, framework-light, so the map engine and UI stay swappable.
- `src/api/` — transport (fetch, Bearer, ETag cache, abort, generation guard, error→code mapping).
- `src/adapter/` — map JSON → internal model (links via `source_portal_id`; fields = 3 vertices;
  faction normalize; 180th-meridian & geodesic handling live here, not in the API layer).
- `src/map/` — engine + render (portals, links, fields, LOD/truncated handling).
- `src/ui/` — panels, portal card, COMM, filters, layer chooser — the modern UI/UX.
- `src/game/` — classic-rule portal math for the card (link range, shielding, hacks, energy, AP).
- `src/plugins/` — optional features (draw/plan, favorites) on a small event bus.
- `src/state/` — session, prefs (localStorage), favorites, event bus.
See `docs/architecture.md` for the detailed module plan and data model.

## Conventions
- Match existing code style in each file; keep comments at the surrounding density.
- Small, composable modules; no heavyweight framework unless we agree on one first.
- Commit messages: imperative, scoped (e.g. `api: add ETag revalidation`).
- Never commit `dist/` — it is a build artifact (see `.gitignore`).
- Design every UI for phones in **both orientations**: portrait (~360px wide) and
  landscape (~360px tall). Touch targets ≥ ~36px; no rows that only fit a desktop.
- One visual language: follow `docs/ui.md` — tokens from `:root` only (no raw
  colours or fallbacks), the font scale 14/13/12/11 px, the shared `.ui-head`,
  `.ui-btn`, `.ui-select`, `.seg`, one panel of a plan at a time in the dock on the left
  (bottom sheet on an upright phone). UI and player-doc text addresses the
  player formally («вы»: «Нажмите», «Выберите»), never «ты» (`docs/ui.md`, «Тексты»). A UI change is done only after screenshots
  next to a neighbouring panel, on desktop and a phone in both orientations;
  review outside PRs the same way.
- `CHANGELOG.md` is kept by the maintainer, not by PR authors: after merging an
  outside PR (or when preparing a release), add the entry under «Не выпущено» with
  «Спасибо @author, #N» and the author in README «Участники». A PR without a
  changelog entry is not a review finding; one that brings its own may be kept or reworded.

## Release announcements (players' chat, in Russian)
- Only what players get: each new feature in a line or two, what it does for them.
  No technical details (API, data sources, images, caching, S2…), and no fixes
  unless asked.
- Layout, three blocks split by an **empty line**: the release name in bold
  (`**NITC X.Y.Z**`), empty line, the features (one per line, each starting with
  a fitting emoji: 🏅 medals, 📊 rating…), empty line, the Android app line —
  whether it needs updating: only when the release changed `android/` (or
  `android/UPDATE`), then with the direct APK link; otherwise no, just restart it. Plain text, not a
  quote block; without the empty lines the chat runs it all together.
- Credit outside contributors in the feature line they made: end it with
  `— спасибо @nick`, their chat nickname. Use the GitHub login only if the
  maintainer confirmed it matches their chat nickname; otherwise ask. No links:
  the chat shows a preview card for them.

Example:

```
**NITC 0.27.0**

🧭 Долгое нажатие на компас блокирует поворот карты, замок запоминается — спасибо @madKULOLO

Приложение для Android обновлять не нужно, достаточно перезапустить его.
```

## Before you start a task
- Read the public spec (https://netgress.ru/api-docs) for anything touching the network.
- Ask before: choosing/adding a framework or map engine, changing the public README's
  framing, or anything that would widen scope beyond a read-only map.
