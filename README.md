# Journal App

A private **one-entry-a-day journal** with **end-to-end encrypted entries**. Spring Boot 4 + PostgreSQL
backend, React + TypeScript frontend. Entries are encrypted in the browser, so the server and database only
ever hold ciphertext. Neither administrators nor anyone with database access can read them.

This README is the developer guide: what the app does, how it is put together, and how to work on it.

**Contents:**
[Features](#features) ·
[Tech stack](#tech-stack) ·
[Running locally](#running-locally) ·
[Project layout](#project-layout) ·
[Architecture](#architecture) ·
[Security model](#security-model) ·
[Feature internals](#feature-internals) ·
[Data model and migrations](#data-model-and-migrations) ·
[API](#api-v1) ·
[Configuration](#configuration) ·
[Testing and CI](#testing-and-ci) ·
[Deployment](#deployment) ·
[Common changes](#common-changes) ·
[Troubleshooting](#troubleshooting)

---

## Features

- **One entry per day.** "Today" is the writer's local day, taken from the browser's time zone.
- **Editable until midnight, then permanent.** Today's entry can be changed until the day ends, then it is
  read-only. Entries cannot be deleted; deleting the account removes everything.
- **Mood.** Each day gets an optional **1–5 rating** (Awful, Bad, Okay, Good, Great) and any number of
  **feeling words**, grouped by energy and pleasantness.
- **Today.** The app opens on today's page: a big date, a greeting with this week's moods and your streak,
  the prompt, and the entry written straight onto the page. It **saves as you write**.
- **Journal.** Past days read like a book: one chapter per month, newest first, beside a calendar of the
  month coloured by mood.
- **Your year.** On Insights, a year heatmap with two views: **Written** (days with an entry, plus your
  streak) and **Mood** (each day coloured by its rating).
- **Insights.** Charts of your mood over the last 30 days, 90 days or year: 7-day average, how your days
  went, the best weekday, and your most frequent feelings. Computed in the browser.
- **Greeting and prompts.** A local "Good evening, name" with today's status, and a daily writing prompt on a
  blank page (with *Another*). Built into the app: no network calls.
- **Weekly mood email** (opt-in). Every Sunday: how many days you rated, your average, and how the ratings
  were spread.
- **No lost writing.** Unsaved changes are kept as an encrypted draft in the browser and restored after a
  reload. Leaving with unsaved changes asks first, in an in-app dialog.
- **Recovery code.** A one-time code, shown at signup (or created in Settings), that resets a forgotten
  password without losing entries. Each code works once; a new one is issued after use.
- **Export.** Download every entry as Markdown or JSON, decrypted in the browser (Settings).
- **Accounts.** Change username or password (entries stay readable), log out of all devices, delete the
  account. Admins can list accounts and create other admins, but cannot read entries.

The server enforces the journal rules as well as the UI:
- A database constraint allows one entry per user per day.
- An edit after the lock time returns `403`.
- There is no delete endpoint for entries.

## Tech stack

| Area | Choice |
|---|---|
| Backend | Java 17, Spring Boot 4.1 (Web MVC, Security, OAuth2 resource server for JWT, Data JPA, Validation, Actuator, Mail), Lombok |
| Database | PostgreSQL 15+, schema managed by Flyway |
| Scheduling | Spring `@Scheduled` + ShedLock (JDBC) so jobs run on one instance only |
| API docs | springdoc OpenAPI / Swagger UI (local profile only) |
| Frontend | React 19, React Router 7 (data router), TypeScript 6, Vite 8, Web Crypto API; Literata + Inter bundled via `@fontsource-variable` (no font CDN) |
| Tests | JUnit 5 + MockMvc on an embedded PostgreSQL (zonky); Vitest |
| CI | GitHub Actions ([.github/workflows](.github/workflows)) |

There is no Docker or Redis dependency. Postgres is the only service you need to run.

---

## Running locally

Prerequisites: **Java 17+**, **Node 22+**, **PostgreSQL 15+** (for example `brew install postgresql@15 && brew services start postgresql@15`).

```sh
git clone https://github.com/Dru-O7/JournalApp.git
cd JournalApp

# 1. Database. Flyway creates the tables on first start.
#    Either a dedicated role:
psql -d postgres -c "CREATE ROLE journal LOGIN PASSWORD 'journal'"
psql -d postgres -c "CREATE DATABASE journal OWNER journal"
#    ...or reuse the postgres superuser:  psql -U postgres -d postgres -c "CREATE DATABASE journal"

# 2. Backend config (application-local.yml is git-ignored)
cp src/main/resources/application-local.example.yml src/main/resources/application-local.yml
#    Set spring.datasource.username/password to match step 1, and replace both
#    REPLACE_WITH values with the output of:  openssl rand -base64 32

# 3. Backend on :8081
SPRING_PROFILES_ACTIVE=local ./mvnw spring-boot:run

# 4. Frontend on :5173 (proxies /api to :8081), in a second terminal
cd frontend && npm install && npm run dev
```

Open http://localhost:5173 and create an account. Swagger UI (local profile only):
http://localhost:8081/swagger-ui/index.html

Email is skipped (with a log line) when no SMTP host is set. The app calls no third-party services.

---

## Project layout

```
JournalApp/
├── pom.xml                         Maven build (Spring Boot parent, test DB binaries)
├── src/main/java/io/github/druo7/journal/
│   ├── JournalApplication.java     Entry point
│   ├── config/                     Spring configuration (see table below)
│   ├── controller/                 REST controllers: Auth, Me, JournalEntry, Admin
│   ├── crypto/DataCipher.java      Server-side AES-GCM for the few fields the server must read
│   ├── dto/                        Request/response records with Bean Validation
│   ├── entity/                     JPA entities: User, JournalEntry, Role
│   ├── exception/                  ApiException + GlobalExceptionHandler (problem+json)
│   ├── repository/                 Spring Data JPA repositories
│   ├── scheduler/WeeklyReportJob   Sunday mood email
│   ├── security/                   JWT issuing/verification, token→user mapping, login rate limiter
│   └── service/                    Business logic: users, entries, email
├── src/main/resources/
│   ├── application.yml             Production-safe defaults; secrets come from env vars
│   ├── application-local.example.yml  Template for local dev (copy to application-local.yml)
│   └── db/migration/V*.sql         Flyway migrations
├── src/test/                       Integration tests (embedded Postgres) and unit tests
└── frontend/
    ├── index.html, vite.config.ts  Vite config, dev proxy, production CSP
    └── src/
        ├── main.tsx, App.tsx       Router + top-level screens by session state
        ├── session.tsx             Session state: token, profile, in-memory data key
        ├── api.ts                  Typed fetch wrapper for /api/v1
        ├── crypto.ts               All client crypto (key derivation, wrapping, entry/draft encryption)
        ├── mood.ts                 Rating scale and feeling words
        ├── drafts.ts               Encrypted unsaved-draft storage
        ├── entries.ts              Fetch + decrypt many entries (export, calendar, insights)
        ├── export.ts               Markdown / JSON export formats
        ├── insights.ts             Pure calculations behind the Insights charts
        ├── unsaved.ts              "Unsaved changes?" guard shared across the app
        ├── activity.ts             Pure heatmap helpers (grid, streak, mood average)
        ├── components/             Editor (today's page), ActivityHeatmap, Charts, Icons, ConfirmDialog,
        │                           ReauthDialog, RecoveryCodeDialog, ui
        ├── pages/                  Today, Journal, Insights, Settings, Admin, Auth (login/signup/recover), Unlock
        └── styles.css              All styles; theme tokens at the top (Night: dark first, plus light)
```

---

## Architecture

```
Browser (React)                                     Server (Spring Boot)                  PostgreSQL
─────────────────                                   ────────────────────                  ──────────
password ─▶ deriveKeys ─▶ authKey ── login ───────▶ bcrypt check ─▶ JWT ◀──────────────── users
                     └─▶ KEK ─▶ unwrap data key (stays in memory)
entry text ─▶ AES-GCM(data key) ─▶ ciphertext ─────▶ stores as-is (never decrypts) ────────▶ journal_entries
                                                    email / opt-in rating ─▶ DataCipher ▶ *_enc columns
```

### Backend

The layers are the usual controller → service → repository. Controllers stay thin. Services hold the rules
and are `@Transactional`. Every query is scoped by the authenticated user's id, so another user's id
returns `404`, never someone else's data.

| Package / class | Responsibility |
|---|---|
| `config/SecurityConfig` | Stateless security chain: public signup/login/health, `ADMIN` for `/admin/**`, everything else authenticated, anything unknown denied. bcrypt(12). CORS only if origins are configured. |
| `config/AppProperties` | Typed, validated `app.*` settings. Startup fails if a required one is missing. |
| `config/RequestSizeLimitFilter` | Rejects bodies over 512 KB before parsing, including chunked bodies. |
| `config/SchedulingConfig` | Enables `@Scheduled` + ShedLock. `app.scheduling.enabled=false` turns it off (tests). |
| `security/JwtService` | Issues and verifies HS256 tokens: subject = user id, `tv` claim = token version, issuer checked. |
| `security/TokenAuthenticationConverter` | Loads the user on every request. Roles come from the DB, not the token, and a stale `tv` → `401`. |
| `security/LoginRateLimiter` | In-memory fixed window on failed logins per username and per IP. |
| `service/UserService` | Signup, login (constant-time for unknown users), profile, credential change, logout-everywhere, account deletion, admin listing. |
| `service/JournalEntryService` | Create/update/list/get entries, enforcing one-per-day and lock times. Activity dates. Opt-in rating copy. |
| `scheduler/WeeklyReportJob` | Sunday email to opted-in users. One user's failure doesn't stop the rest. |
| `exception/GlobalExceptionHandler` | Maps exceptions to `application/problem+json`. Validation errors include an `errors` map; unexpected errors are a generic `500`. |

### Frontend

- **Session states** ([session.tsx](frontend/src/session.tsx)): `loading` → `signed-out` | `locked` | `ready`.
  [App.tsx](frontend/src/App.tsx) renders the login/signup routes, the unlock screen, or the app.
  - The **API token** is kept in `sessionStorage` (this tab only), so a reload keeps you signed in.
  - The **data key** is a non-extractable `CryptoKey` held in memory only. After a reload the journal is
    `locked` until the password is entered again ([UnlockPage](frontend/src/pages/UnlockPage.tsx)).
  - If the token expires or is revoked while the app is open, the page stays mounted and
    [ReauthDialog](frontend/src/components/ReauthDialog.tsx) asks for the password, so unsaved writing survives.
- **Layout:** an icon rail on the left (Today · Journal · Insights · Settings, plus Admin for admins and
  Sign out); under 720px it becomes a bottom tab bar. Routes: `/` Today, `/journal`, `/insights`,
  `/settings`, `/admin`.
- **Look ("Night"):** dark-first with an amber accent, and a light theme that follows the system setting.
  Literata for writing and headings, Inter for interface text. Icons are inline SVG
  ([Icons.tsx](frontend/src/components/Icons.tsx)); the UI uses no emoji.
- **Routing** uses a data router (`createBrowserRouter`) only so the editor can block navigation with
  `useBlocker`. `App` keeps its own `<Routes>` underneath.
- **API calls** go through [api.ts](frontend/src/api.ts). It adds the bearer token, turns problem+json into
  `ApiError(status, detail, fieldErrors)`, and reports `401`s to the session.
- **No UI library.** Shared pieces (`Alert`, `TextField`, `PasswordField`, `useAction`, `usePageTitle`) live in
  [components/ui.tsx](frontend/src/components/ui.tsx). All styles are in [styles.css](frontend/src/styles.css),
  with colour tokens defined for light and dark mode at the top.

**What the browser stores:**

| Storage | Key | Contents |
|---|---|---|
| `sessionStorage` | `journal.token` | JWT for this tab |
| `localStorage` | `journal.draft.v1.<userId>` | Unsaved draft, **encrypted** with the data key |
| `localStorage` | `journal.heatmapView` | `written` or `mood`, the last calendar view chosen |

The data key, password and decrypted entries are never written to storage.

---

## Security model

| Data | Who can read it | How |
|---|---|---|
| Entry title, text, day rating, feelings | **Only the owner**, in their browser | AES-256-GCM with a per-user data key the server never sees |
| Unsaved draft (browser only) | Only the owner | Same data key, bound to the user id |
| Recovery code | Nobody | Never sent. The server stores `bcrypt(recoveryAuthKey)` and the data key wrapped by a key derived from the code |
| Password | Nobody | Never sent. The browser sends a derived *auth key*; the server stores `bcrypt(authKey)` |
| Email | The running application (to send the weekly email) | AES-256-GCM at rest with the server key `APP_DATA_KEY`. A database dump alone reveals nothing |
| Day rating (1–5) for the weekly email | The running application, **only if the user opts in** | Server-key encrypted copy. Deleted when the user opts out |
| Username, roles, timestamps, which days have entries | Admins / operators | Plaintext (needed for login, administration and the heatmap) |

Key hierarchy (see [frontend/src/crypto.ts](frontend/src/crypto.ts)):

```
password ──PBKDF2-SHA256, 600k iterations, salt = "journal-app/v1/" + lower(username)──▶ master key
master key ──HKDF "journal-app/auth"──▶ auth key   → sent at login, stored as bcrypt
master key ──HKDF "journal-app/kek" ──▶ KEK        → never leaves the browser
KEK wraps a random 256-bit data key (DEK)          → server stores only the wrapped DEK + IV
recovery code (160 random bits, Crockford base32) ──HKDF "journal-app/recovery-auth"──▶ recovery auth key → bcrypt
                                                  ──HKDF "journal-app/recovery-kek" ──▶ wraps the same DEK
DEK encrypts each entry: AES-GCM, AAD "journal-app/entry/v1/<entryId>"
DEK encrypts the draft:  AES-GCM, AAD "journal-app/draft/v1/<userId>"
```

Inside the ciphertext an entry is JSON `{ t: title, c: content, r: rating|null, f: feelings[] }`. Decryption
ignores unknown feelings and invalid ratings. The associated data (AAD) means a ciphertext cannot be moved to
another entry, or passed off as a draft, without decryption failing.

Consequences:
- **A forgotten password is recoverable only with the recovery code.** Without one the entries are lost; the
  server has nothing that could reset access. The code is high-entropy, so it needs no slow hashing.
- The salt includes the username, so **changing the username or password** re-derives the keys and re-wraps
  the same data key. Existing entries stay readable, and all other sessions are revoked.
- Admins can list accounts and create admins. No API returns another user's entries.

Other protections:
- Per-user scoping on every query (foreign ids return `404`).
- Stateless JWT (HS256, 60-minute TTL), revocable through a per-user token version.
- Login rate limiting, and constant-time login for unknown usernames.
- Request size limits: 512 KB per body, and a 200,000-character ciphertext cap enforced by both validation
  and a DB check.
- Optimistic locking on edits.
- No cookies or server sessions, so no CSRF exposure.
- A strict CSP on the built frontend; `no-referrer`.
- Server-side ciphertext is `"v1:" + base64(iv ‖ ct)` with the column name as AAD, so values can't be swapped
  between columns.

---

## Feature internals

### Daily entries
- The client generates the entry UUID, because the id is bound into the ciphertext. It sends the IANA
  `timeZone`. The server computes `entryDate = today in that zone` and `locksAt = start of the next day in
  that zone`.
- `POST /entries` returns `409` if today's entry exists, which includes one written in another tab or device.
  `PUT` needs the last-seen `version`: a stale one gives `409`, and after `locksAt` it gives `403`.
- On a `409` the editor shows the other version next to yours and offers "Save mine over it" or "Use the
  other version" ([Editor.tsx](frontend/src/components/Editor.tsx)).

### Today and autosave
- [TodayPage.tsx](frontend/src/pages/TodayPage.tsx) loads the 14 most recent entries (today's entry plus the
  week strip) and the activity dates (for the streak), restores any draft, then mounts the
  [Editor](frontend/src/components/Editor.tsx). Only today's entry is ever editable, so this is the only
  place that writes.
- **Autosave:** 1.5 s after typing stops the editor encrypts and saves. Status: *Editing…*, *Saving…*,
  *Saved · time*, or *Not saved* with **Retry**. It skips a blank page, an open conflict and a restored
  draft (which offers **Save it** / **Discard**). After a failure it waits for the next edit instead of
  retrying in a loop. Enter in the title saves at once.
- **Leaving:** blocked in-app navigation saves first and only asks to discard (in-app dialog) if that fails.

### Journal
- [JournalPage.tsx](frontend/src/pages/JournalPage.tsx) loads and decrypts all entries
  ([entries.ts](frontend/src/entries.ts)) and shows one month at a time: a chapter of days (newest first,
  long days expand with *Read the whole day*) beside a month calendar coloured by mood, whose days link to
  their entry. Today's day links back to Today.

### Mood: rating and feelings
- Defined in [mood.ts](frontend/src/mood.ts): `RATINGS` (1–5 with label, and an emoji used only in the Markdown export) and `FEELING_GROUPS`
  (Upbeat, At ease, On edge, Low; four words each). They are stored in the encrypted entry as `r` and `f`.
- The server never sees feelings. It sees the rating only as `reportRating` on create/update, and keeps it
  (encrypted with `DataCipher`, column `report_rating_enc`) **only** if the user opted in to the weekly
  email. Opting out deletes all stored copies.

### Year calendar (Insights)
- **Written view:** `GET /entries/activity` returns dates only, so entry contents are never involved.
  `activity.ts` builds a 53-week grid (Sunday first) and the current streak.
- **Mood view:** ratings are encrypted, so [ActivityHeatmap.tsx](frontend/src/components/ActivityHeatmap.tsx)
  fetches the last year's entries (`size=100`, stopping once past the grid's first day), decrypts them in the
  browser and colours each day. It loads only when the Mood view is selected, and again after each save. The
  colour scale (`--hm-r1`…`--hm-r5` in `styles.css`) runs orange → neutral → blue, shared with the week strip,
  the Journal calendar and the charts; it avoids red/green for colour-blind users.

### Unsaved writing
- [unsaved.ts](frontend/src/unsaved.ts) tracks whether the editor is dirty. `confirmDiscard()` asks through
  the in-app [ConfirmDialog](frontend/src/components/ConfirmDialog.tsx) before signing out with unsaved
  changes, or navigating away when the save-on-leave fails (`useBlocker`). Reuse `confirmDialog({...})` instead of `window.confirm`.
- [drafts.ts](frontend/src/drafts.ts) saves an encrypted draft about 400 ms after each change. It holds the
  entry id, the base version, the day and the time saved. After a reload and unlock, `TodayPage` reopens the
  editor with the draft. Drafts are dropped if their day has ended or the entry is locked.
- A restored draft saves against the version it started from, so edits made elsewhere still produce the
  conflict prompt rather than being overwritten.
- The browser's own leave-page prompt (the only thing browsers allow on reload or tab close) appears only if
  the latest change hasn't reached the draft yet.

### Insights
- `/insights` loads the last year's entries once ([entries.ts](frontend/src/entries.ts)), so switching between
  30 days, 90 days and Year is instant. [insights.ts](frontend/src/insights.ts) computes everything: rated days,
  7-day rolling average (gaps where a window has no ratings), rating distribution, average per weekday, and
  feeling counts with the average rating on those days.
- Charts are hand-written SVG/HTML in [Charts.tsx](frontend/src/components/Charts.tsx), with no chart library.
  They follow one mark spec: 2px lines, dots with a 2px surface ring, bars no thicker than 24px with a 4px
  rounded end, and solid hairline grids. The mood-over-time chart has a crosshair tooltip (also reachable with
  the arrow keys) and a "View as a table" fallback. The other charts print their values.
- Weekday averages use a dot plot rather than bars, because the rating scale starts at 1, not 0.
- Colours: `--chart-line` (the series that matters), `--chart-context` (grey context), `--chart-grid`, and the
  mood scale `--hm-r1…5` shared with the calendar. The scale was checked with a palette validator: lightness is
  monotone on each arm, steps are visibly apart, and the neutral clears 2:1 against the surface, in both themes.

### Recovery codes
- **Created** at signup (`SignupRequest.recovery`) or in Settings (`PUT /me/recovery`, which needs the current
  password so a stolen session can't plant its own code). The browser makes the code, derives two keys from it
  ([crypto.ts](frontend/src/crypto.ts) `createRecovery`), and sends only the auth key and the wrapped data key.
- **Shown once** in [RecoveryCodeDialog](frontend/src/components/RecoveryCodeDialog.tsx), with Copy and
  Download. It closes only after "I have saved my recovery code", and Escape doesn't dismiss it.
- **Reset** (sign-in page → *Forgot password?*), in two screens:
  1. **Check the code** (`session.verifyRecovery`): `POST /auth/recovery/start` proves the code and returns
     the recovery-wrapped data key, and the browser unwraps it. Only if both succeed does the page ask for a
     new password. The unwrapped key stays in the page's memory between the screens and is never stored.
  2. **Set the password** (`session.completeRecovery`): the browser re-wraps the key under the new password and
     makes a fresh code. `POST /auth/recovery/complete` checks the code again (the server keeps no state
     between the steps), stores the new password key and code, bumps the token version (signing out every
     device) and returns a session.
- Both steps use the login rate limiter and return the same `401` for an unknown user, an account without a
  code, or a wrong code. Changing the username or password leaves the code valid, because it wraps the same
  data key.
- Accounts without a code see a reminder on the Today page linking to Settings.

### Export
- Settings → *Export your journal*. [entries.ts](frontend/src/entries.ts) `loadEntries` pages through
  `/entries` (100 at a time) and decrypts each entry. [export.ts](frontend/src/export.ts) writes the file
  (oldest day first) and the browser downloads it. The server is not involved beyond the usual list calls.
- JSON format: `{ format: "journal-app-export", version: 1, exportedAt, username, entries: [{ date, title,
  content, rating, feelings }] }`. Entries that fail to decrypt appear as `{ date, unreadable: true }`.
- There is deliberately no import: the server never creates entries for past days. See the note in
  [Common changes](#common-changes) before adding one.

### Greeting and writing prompts
- The Today page greets by local time of day ("Good morning / afternoon / evening, name") and says whether
  today's entry is written. Everything comes from data the page already has; there is no greeting endpoint.
- [prompts.ts](frontend/src/prompts.ts) holds the prompt list. The prompt is picked from the local date, so
  it is the same all day on every device, and *Another* steps through the list. It shows above an empty entry
  and as the text box's placeholder.
- An earlier version showed weather (weatherstack) and a stoic quote. They were removed: they needed the
  server to keep a readable city, sent it to a third party, and were the only reason for the cache, the
  outbound HTTP client and three settings. `V5__drop_city.sql` drops the city column.

### Weekly email
- `WeeklyReportJob` runs on `app.weekly-report.cron` (default Sundays 09:00) in `REPORT_ZONE`, under a
  ShedLock lock. It pages through opted-in users and decrypts their email and the last 7 days' ratings.
- It sends e.g. *"You rated 5 days in the last week. Your average was 3.8 out of 5 (good)."* followed by
  counts per rating. Users with no ratings that week get no email.

---

## Data model and migrations

| Table | Purpose | Notable columns |
|---|---|---|
| `users` | Accounts | `username` (unique, case-insensitive), `auth_hash` (bcrypt), `wrapped_key` + `wrapped_key_iv`, `recovery_auth_hash` + `recovery_wrapped_key` + `recovery_wrapped_key_iv` (all or none), `kdf_version`, `email_enc`, `weekly_report`, `token_version`, `version` |
| `user_roles` | `USER` / `ADMIN` | Cascades on user delete |
| `journal_entries` | Entries | `ciphertext` (≤ 200,000 chars), `iv`, `enc_version`, `report_rating_enc`, `entry_date`, `locks_at`, `version`; `UNIQUE (user_id, entry_date)` |
| `shedlock` | Scheduler lock | |

Migrations live in [src/main/resources/db/migration](src/main/resources/db/migration):
- `V1__init.sql`: initial schema.
- `V2__daily_entries.sql`: one entry per day and lock times.
- `V3__mood_rating.sql`: the named sentiment becomes a 1–5 rating (`report_rating_enc`).
- `V4__recovery_code.sql`: optional recovery-code columns.
- `V5__drop_city.sql`: removes the city (the weather greeting is gone).

Rules:
- **Never edit a migration that has been applied.** Flyway checks checksums and the app won't start. Add a
  new `V<n>__description.sql`.
- Hibernate runs with `ddl-auto: validate`, so entity mappings must match the migrated schema exactly.
- `kdf_version` and `enc_version` exist so the key derivation or entry format can change later without
  breaking old data (see [Common changes](#common-changes)).

---

## API (v1)

All endpoints are under `/api/v1` and take/return JSON. Authenticated endpoints need
`Authorization: Bearer <token>`. Errors use `application/problem+json` (`detail`, plus `errors` for
validation failures).

| Method | Path | Description |
|---|---|---|
| POST | `/auth/signup` | Create account (`username`, client-derived `authKey`, `wrappedKey`, `wrappedKeyIv`, optional `email`, `weeklyReport`, `recovery: { authKey, wrappedKey, wrappedKeyIv }`) |
| POST | `/auth/login` | `{ username, authKey }` → JWT + profile (incl. wrapped data key). `429` when rate limited |
| POST | `/auth/recovery/start` | `{ username, recoveryAuthKey }` → `{ recoveryWrappedKey, recoveryWrappedKeyIv }`. `401` / `429` like login |
| POST | `/auth/recovery/complete` | `{ username, recoveryAuthKey, newAuthKey, newWrappedKey, newWrappedKeyIv, newRecovery }` → JWT + profile. Revokes all other tokens |
| PUT | `/me/recovery` | `{ currentAuthKey, recovery }`: set up or replace the recovery code |
| GET / PATCH | `/me` | Own profile / update email, weekly-report opt-in (opting out deletes stored ratings) |
| PUT | `/me/credentials` | Change username and/or password (re-wrapped key). Revokes other tokens, returns a new one |
| POST | `/me/logout-everywhere` | Revoke all tokens |
| DELETE | `/me` | Delete account and all entries (body: current `authKey`) |
| GET | `/entries?page=&size=` | Own entries, newest day first. `size` 1–100. Each has `entryDate`, `locksAt`, `editable`, `version` |
| POST | `/entries` | Create today's entry: `{ id, timeZone, ciphertext, iv, reportRating? }`. `409` if today's exists |
| GET / PUT | `/entries/{id}` | Own entry. `PUT { ciphertext, iv, reportRating?, version }`: `409` if stale, `403` once the day has ended |
| GET | `/entries/activity` | Days written on in the last year (dates only) |
| GET / POST | `/admin/users` | Admin: list accounts (metadata only) / create an admin |

`reportRating` is an integer 1–5 and is ignored unless the user opted in to the weekly email.

---

## Configuration

### Production (environment variables)

All secrets come from environment variables. The app refuses to start if a required one is missing or too short.

| Variable | Required | Description |
|---|---|---|
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` | yes | PostgreSQL JDBC URL and credentials |
| `DB_POOL_SIZE` | no | Hikari pool size (default 10) |
| `JWT_SECRET` | yes | Base64, ≥ 32 bytes (`openssl rand -base64 32`). Rotating it signs everyone out |
| `JWT_TTL` | no | Token lifetime (default `60m`) |
| `APP_DATA_KEY` | yes | Base64, exactly 32 bytes. **Losing it makes stored emails and ratings unreadable; back it up** |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` | no | SMTP for the weekly email; skipped if unset |
| `CORS_ALLOWED_ORIGINS` | no | Only if the frontend is served from a different origin |
| `REPORT_ZONE` | no | Time zone for the weekly email (default `UTC`) |
| `PORT` | no | HTTP port (default 8081) |

### Other `app.*` settings

Set these in YAML; [AppProperties](src/main/java/io/github/druo7/journal/config/AppProperties.java) has the defaults.

| Property | Default | Notes |
|---|---|---|
| `app.login-rate-limit.max-attempts-per-username` / `-per-ip` / `window` | 10 / 50 / 15m | Failed logins before `429` |
| `app.weekly-report.cron` | `0 0 9 * * SUN` | Spring cron |
| `app.scheduling.enabled` | `true` | `false` disables scheduled jobs (tests) |

Profiles:
- **default**: production-safe. Swagger off, error details hidden.
- **`local`**: your `application-local.yml`. Swagger on.
- **`test`**: fixed test keys, scheduling off.

---

## Testing and CI

```sh
./mvnw verify          # backend: unit + integration tests on an embedded PostgreSQL (no services needed)

cd frontend
npm test               # Vitest: crypto, export, insights, prompts, calendar and streak helpers
npm run typecheck      # tsc
npm run build          # typecheck + production build (adds the CSP)

# Optional end-to-end check against a running backend (real client crypto, real server):
E2E_BASE_URL=http://localhost:8081 npx vitest run src/e2e.test.ts
```

- Integration tests extend [IntegrationTest](src/test/java/io/github/druo7/journal/IntegrationTest.java). It
  starts one embedded Postgres, applies the Flyway migrations, truncates tables before each test, and mocks
  `EmailService`.
- [ApiIntegrationTest](src/test/java/io/github/druo7/journal/ApiIntegrationTest.java) covers auth, entries,
  data at rest, account lifecycle and admin, in nested groups.
- The embedded Postgres binaries in `pom.xml` cover **macOS arm64** and **Linux amd64**. On another platform
  (Intel Mac, Windows), add the matching `embedded-postgres-binaries-*` test dependency.
- **CI** ([.github/workflows](.github/workflows)) runs on pushes to `main` and on PRs. The backend job runs
  `./mvnw -B verify` (Java 17). The frontend job runs `npm ci`, `npm audit --omit=dev --audit-level=high`,
  `npm test` and `npm run build` (Node 22).

---

## Deployment

1. Build the backend: `./mvnw -B package` → `target/journalApp-*.jar`. Run it with the env vars above.
2. Build the frontend: `cd frontend && npm ci && npm run build` → `frontend/dist`.
3. Serve `frontend/dist` from the **same origin** as the API (reverse proxy `/api` → backend), behind HTTPS.
   The single-page app needs a fallback to `index.html` for unknown paths.
4. The built `index.html` has a strict CSP in a `<meta>` tag, but browsers ignore `frame-ancestors` there. Have
   the web server add `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY` to the
   page response to block clickjacking.
5. Health checks: `/actuator/health/liveness` and `/actuator/health/readiness`. Mail doesn't affect health.

The login rate limiter is per instance. That's fine for one instance; with several, move it to a shared
store. The weekly job is already safe to run on several instances (ShedLock).

### Creating the first admin

Sign up normally, then grant the role in the database:

```sql
INSERT INTO user_roles (user_id, role)
SELECT id, 'ADMIN' FROM users WHERE lower(username) = lower('your-username');
```

Further admins can be created from the Admin page.

---

## Common changes

- **New endpoint:** add a DTO record with validation in `dto/`, the logic in a service (scope every query by
  user id), and a controller method taking `@AuthenticationPrincipal AuthenticatedUser`. Throw `ApiException`
  for expected errors. Add a case to `ApiIntegrationTest` and a typed method to `frontend/src/api.ts`.
- **Schema change:** add a new Flyway migration (never edit an applied one) and update the entity.
- **New field the server must read** (like email): store it encrypted with `DataCipher.encrypt(value, FIELD)`,
  using a unique field-name constant as AAD, in a `*_enc` text column.
- **New field inside entries:** add it to `EntryPlaintext` and to `seal`/`unseal` in `crypto.ts`, using a short
  JSON key. Make `unseal` tolerate its absence, since old entries won't have it. No server change is needed.
- **Feelings or rating labels:** edit [mood.ts](frontend/src/mood.ts). Feelings are stored as their display
  words, so renaming one hides it on old entries (unknown words are dropped when decrypting).
- **Changing key derivation or the entry format:** bump `kdf_version` / `enc_version` and keep the old path
  working for existing data; users can only be migrated in the browser after they sign in.
- **Import (not built):** creating past-dated entries breaks the "past days stay as written" rule. If it is
  ever added, allow it only into an empty account, store entries already locked and flagged as imported, and
  accept only the export's JSON format.
- **Confirmation prompts:** use `confirmDialog({...})` from `components/ConfirmDialog`, not `window.confirm`.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Connection to localhost:5432 refused` on startup | PostgreSQL isn't running: `brew services start postgresql@15` |
| `password authentication failed` | The datasource user/password in `application-local.yml` don't match your Postgres role |
| `psql` asks for your macOS username's password | `psql` defaults to your OS user; pass `-U postgres` (or your role) |
| Flyway `checksum mismatch` | An applied migration was edited. Restore it and add a new migration (locally you can also recreate the database) |
| `app.jwt.secret must decode to at least 32 bytes` / `app.data-key must decode to exactly 32 bytes` | Generate values with `openssl rand -base64 32` |
| Journal asks for the password after a reload | Expected: the data key is never stored, only kept in memory |
| Forgot password and no recovery code | The entries cannot be recovered by anyone; that is the cost of end-to-end encryption |
| `./mvnw verify` fails to start the embedded database | Your platform's binaries aren't in `pom.xml` (see Testing) |

---

## Migrating from the MongoDB version

The previous version stored entries in plaintext in MongoDB with server-side password hashing. Because the new
scheme derives keys from each user's password in the browser, existing data cannot be converted server-side.
The MongoDB data is left untouched. Migrating real users would need an "upgrade on first login" flow, where the
browser re-encrypts the user's old entries after they sign in once.

## License

MIT
