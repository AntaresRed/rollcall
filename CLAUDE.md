# IIMPresent (rollcall)

A React + Vite PWA for IIM Calcutta students: weekly timetable from the published
schedule, push alerts before class, attendance against the 75% line, plus mess
menus, night-canteen and tuck-shop ordering over WhatsApp, and
faculty / POR / student contact directories. Backend is Supabase (Postgres, RLS,
Edge Functions, pg_cron). Deployed on Vercel.

## Where things are

- `src/App.jsx` — shell, boot, tabs. `src/screens/` — one file per screen,
  lazy-loaded. `src/lib/` — data and logic; keep it free of React.
- `src/data/*.json` — **generated**. Never hand-edit; rebuild from the source
  workbook (see below).
- `scripts/build_*.py` — one builder per dataset. `scripts/smoke.mjs` — test runner.
  `build_startup_images.py` draws the iPhone launch images (`public/startup/`)
  and writes their `<link>` block in `index.html`; add a row when Apple ships
  a new screen size.
- `supabase/schema.sql` + migration files; `supabase/functions/` holds
  `send-class-alerts` and `mark-attendance`.
- `templates/` — blank, correctly shaped example of every input file, each with a
  README. Regenerate with `python scripts/build_templates.py`.
- `test/logic.mjs` (data layer) and `test/smoke.jsx` (renders every screen).
- **Source material lives outside the repo**, in the sibling folder
  `../rollcall-resources/` (menu workbooks, photos, PDFs, schedules).

## Commands

```bash
npm run dev      # local dev server
npm run build    # eslint + all tests + vite build — run before saying anything works
npm run smoke    # tests only
```

`npm run build` must end with `140/140 screens rendered` and `all logic checks passed`.

The app needs `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and
`VITE_VAPID_PUBLIC_KEY` (see `.env.example`). Screens that need sign-in can't be
reached locally without them. `VITE_GOOGLE_CLIENT_ID` is optional: it turns on
the Gmail-draft leave mail for everyone (GOOGLE-SIGNIN.md §5). To look at a screen, use the throwaway harness
`preview.html` + `src/_preview.jsx` (gitignored), then delete both.

## Data pipeline

Workbook in `../rollcall-resources/` → `scripts/build_<x>.py` → `src/data/<x>.json`.

- Build to a temp path first, diff it against the current JSON, then copy it in.
- **Catalogues are named for their batch and term:**
  `src/data/catalogue-pgp<1|2>-<graduating year>-term-<roman>.json`, e.g.
  `catalogue-pgp2-2027-term-vi.json` (terms I-III are PGP1, IV-VI PGP2). Give
  `build_catalogue.py` / `build_pgp1_catalogue.py` a folder and they name the
  file from the sheet's heading (`catalogue_filename`). That file is what gets
  uploaded in Schedule admin. At a new term, delete last term's file and move
  the imports in `src/lib/catalogue.js` (PGP2), `test/logic.mjs` and
  `test/smoke.jsx` to the new one; `test/logic.mjs` fails on a misnamed file
  or two files for one batch.
- **Corrections are declarative tables inside the build scripts, and each is
  verified on every run:** `CORRECTIONS` / `ADDITIONS` / `EXTRA_DATASETS` in
  `build_por.py`, `SECTIONS` / `SPLITS` / `NOT_SPLIT` / `SPELLING` in `build_tuck.py`,
  `SPLITS` in `build_night_menu.py`, `NAME_FIXES` / `DEAN_NAMES` /
  `STRAY_TITLES` / `ROOM_FIXES` / `EXTRA_PEOPLE` in `build_directory_tsv.py`,
  `ALIASES` in `build_rooms.py`, `CORRECTIONS` / `SHARED` in `build_campus.py`, and
  `data/overrides.json` for schedule
  amendments. When one goes stale the build fails **on purpose**. Update the
  entry against the source; never weaken the check.
- Printed cards stay faithful in the workbook, with the card's own row numbers.
  Splits and grouping happen in the build script, and split items keep their
  original serial number.
- Photos are found by filename, not listed anywhere:
  `public/menu/night/<tag>-<n>.jpg`, `public/menu/tuck/<tag>-<n>.jpg`. A shop
  or canteen with no photos simply hides its "See original menu" button — and
  the photos are the only place a student sees a price (see House rules).
- Faculty directory: the MBA office's workbook (`Faculty Directory 2026
  -2027_Updated - Copy.xlsx`) is the source of truth. `build_directory_tsv.py`
  flattens it into `FacultyDirectory.tsv`, which feeds `build_directory.py`
  (the directory screen) and `build_faculty.py` → `build_catalogue.py`
  (instructor emails); `build_pgp1_catalogue.py` reads `directory.json`.
  Rebuild all four after a directory change.
- Rooms (J-Maps, venue chips, faculty office directions): `Rooms/Campus
  Rooms.xlsx` → `build_rooms.py` → `rooms.json`, read through `src/lib/rooms.js`.
  It is the only place a room's directions are written. Rule tabs (`NAB
  hallways`, `CDPO groups`) cover every number in a series and floor, listed
  or not. Only `Confirmed` rows ship; a draft stops the build.
- Campus & Hostel Services (medical, all shops & food, sports, hostel staff):
  `Campus/Campus Contacts.xlsx` → `build_campus.py` → `campus.json`. The
  workbook leaves out the reps, night messes and tuck shops. The build copies
  the tuck shops from `tuck.json`, and `test/logic.mjs` fails until
  `campus.json` is rebuilt after it changes. Reps and night messes aren't
  shown; a "Contact the OH Rep" row links to that rep in POR details.
- **POR dashboard** (`supabase/por-dashboard.sql`): role accounts listed in
  `por_access` (nhmessrep@, pgprep@ …) sign in to the dashboard and nothing
  else, and publish over the bundled JSON. Every publish is a new row in
  `dataset_versions`; restoring = republishing, and the database keeps the
  newest 5 per dataset (`KEEP_VERSIONS` in `src/lib/datasets.js` matches).
  Students ask `live_versions()` (numbers only) and download through
  `live_datasets(keys)` just what changed; `src/lib/live.js` holds and saves
  one copy per dataset on the phone. Precedence: fetched > saved > bundled.
  A kind is accepted only once it has a checker in both
  `stamp_dataset_version()` and `VALIDATORS`. Only `day-mess` does today. A
  published version overrides a later rebuild of the same item, so check
  `live_versions()` before assuming a JSON edit shows.
- **Hazard:** `build_catalogue.py` also rewrites
  `supabase/repair-stale-classes.sql`. Never point it at a template.

## House rules

- **Diet:** never infer "veg" from a dish name. Unknown is shown under every
  filter and marked unconfirmed.
- **Slashes are not always choices.** `S/C` (Sweet Corn), `H/S` (Hot & Sour) and
  `S/W` (Sandwich) are abbreviations and must never be split. Splits are named
  lists, never a pattern.
- **No prices, charges or payment in the app** (removed 2026-10-29): they
  changed faster than the cards could be re-typed. Menu items, room service,
  delivery fees, basket totals and UPI pay are all gone, from the workbooks
  and templates too; `test/logic.mjs` fails if a price comes back in the JSON.
  The pre-removal workbooks are `*.before-2026-10-29.xlsx` beside the live ones.
- **Cohorts** are the graduating year parsed from the email. `null` means
  unknown. It must never be treated as "unfiltered".
- **Graduates:** a batch graduates on 1 May of its graduating year
  (`isGraduated` in `src/lib/api.js`). From then on only the timetable and
  attendance change: Today, the Timetable and Profile's attendance show a
  note (`Graduated.jsx`), and everything else, Leave Mail included, stays
  exactly as it is; `send-class-alerts` skips them on the same date, and
  `supabase/retire-graduated.sql` clears their classes and push subscriptions
  each year. `test/logic.mjs` fails if the three dates drift apart.
- **Reschedules:** a `session_overrides` row with no `new_date` means
  "rescheduled, date not decided" — the app no longer cancels classes, and
  older rows once labelled "cancelled" are read the same way. It raises no
  alert and isn't asked about. A mark made before it was rescheduled is parked
  on the published slot and kept out of the totals by `countedAttendance`
  until a date is set.
- **Unreleased features go behind `profiles.is_tester`** (`supabase/prototype-gate.sql`),
  not a hardcoded address. Gate the *data* in the policy, not just the UI —
  `public.is_tester()` exists to be used in RLS. Adding a flag column means
  restating the `own profile update` policy so the account can't set it itself.
- Pin exact dependency versions in Edge Functions.
- Tests of parsing logic use literal fixtures, not real menu rows — rows get
  split or renamed and the test silently stops testing anything.
- Measure before optimizing; don't change working code for unmeasurable gains.
- Comments in this codebase explain *why*. Match that density and voice.

## Known traps

- Sticky elements: an ancestor with `overflow: hidden` or a fixed `height`
  breaks `position: sticky`. Use `overflow: clip`; `#root` uses `min-height`.
- The tab bar height is measured into `--nav-h` in `App.jsx`. Don't hardcode it.
- Access `localStorage` / `sessionStorage` inside `try` — the accessor itself can
  throw.
- Anything imported by `SignIn` or `InstallBanner` must not pull in the Supabase
  client (that's why `src/lib/platform.js` exists) — a missing env var would
  blank the sign-in screen.
- On this Windows machine, bash heredocs mangle backslashes. Write files with
  the file tools instead.

## Out-of-date docs

`README.md` and `START-HERE.md` describe anonymous sign-in and Gemini image
parsing, and mention `supabase/functions/_shared/catalogue.ts`. None of that is
current. Sign-in is Google, restricted to `@email.iimcal.ac.in`
(see `GOOGLE-SIGNIN.md` and `allowed_email_domains` in `schema.sql`).
`RUNBOOK.md` is the reliable deploy and push-testing guide.
