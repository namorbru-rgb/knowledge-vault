# Family Hub — operations and access contract

Issue: https://github.com/namorbru-rgb/knowledge-vault/issues/22
App: https://namorbru-rgb.github.io/knowledge-vault/

## Rollout on 2026-10-13

The user authorised finishing the rollout after the initial draft PR. Both the
database and HTTPS Edge runtime now use the existing project
`nixakeaiibzhesdwtelw`; no new repository or Supabase project was created.

- Actual Knowledge schema was snapshotted and the migrations rehearsed locally.
- Existing Knowledge rows, policies, bucket settings and object metadata were
  copied into non-exposed schema `fh_rollout_backup_20261013` before migration.
  This backup has no privileges for anonymous/authenticated users.
- All five migrations in `supabase/migrations` were applied. Existing inventories
  remain 499 videos, 12 links, 2 photos and 1 note. Both `kv-media` and `fh-vault`
  are private. No Knowledge ownership was reassigned.
- The old published shared password was rotated and all sessions for that shared
  account revoked; verification found zero remaining sessions. Its existing data
  remains under that account. The account holder must set a personal password.
- `family-api` is deployed over HTTPS. Browser requests validate the personal JWT
  and an active Auth session; cron requests use a separate Vault-held secret.
  Gateway JWT verification is disabled because the body authenticates both of
  these distinct flows explicitly. Legacy Knowledge API keys are denied.
- Cron job `family-hub-reminders` runs every minute. VAPID and cron credentials are
  in Supabase Vault, not GitHub/source. Notifications contain no health details.
- Hosted synthetic-account checks passed: login/session enforcement, owner and
  stranger isolation, admin without permission, read/edit grants, revocation,
  private Storage upload/sign/download, unauthenticated rejection and revoked JWT.
  Synthetic accounts/resources/files are removed after verification.
- Security advisors were checked. Exposed Hub RPCs now use invoker wrappers;
  privileged authenticated implementations are in `fh_private` with auth checks,
  fixed empty search paths and PUBLIC EXECUTE revoked.

The temporary administrative rollout function is retired after verification and
is not a supported app or agent endpoint. It must never be used as a permanent
service-role proxy.

## External dependencies still requiring account-owner action

Real-provider smoke tests failed on account configuration: Anthropic reported
insufficient credit; OpenAI rejected its configured key (HTTP 401). No real
document/health data was used for these tests. The app supports either provider,
names the selected provider before consent and fails closed if its access fails.
Set a valid `OPENAI_API_KEY`/`OPENAI_KEY` or fund the existing Anthropic account
(`ANTHROPIC_KEY`/`ANTHROPIC_API_KEY`) in Edge Function secrets. Do not send keys in
chat or put them in GitHub. AI fields are never accepted automatically.

The project's Auth redirect allow-list currently rejects the GitHub Pages return
URL and falls back to localhost. The browser's logged-in Supabase account did not
have access to this project, so no unrelated Auth settings were changed. An
operator with the correct dashboard account should add
`https://namorbru-rgb.github.io/knowledge-vault/` to allowed redirect URLs, preserving
all existing app URLs. The login screen already supports pasting the original
Supabase confirmation/recovery link and verifying it directly, independent of that
redirect. Users request their own email; Codex did not email other people.

Roman and Katarina already have confirmed Auth accounts. No real health/child
profiles, family roster or adult medical records were automatically seeded. Adults
set up their own profiles and consent to shares; family admins are assigned from
verified account IDs through the Family screen. Luzia's email/account activation
needs her chosen address. Children remain profiles under a caregiver, without login.

## Data and permission rules

- Existing `kv_profiles` and `kv_persons` remain intact. New `fh_kind='legacy'`
  preserves Knowledge labels. `self` and `child` classification is explicit.
- `fh_families` / `fh_members` administer a family. Admin status never grants
  health, financial or document access. Roles do not come from editable JWT metadata.
- `fh_resources` stores health and document metadata. Owner/person/kind/file
  identity cannot be reassigned. Restrictive fences also require a current Auth
  session, so revoking a session blocks an otherwise unexpired JWT immediately.
- `fh_grants` authorises one resource as read/edit. Only its owner controls shares
  and deletion. Linked case entries/documents each need their own explicit share.
- `fh_document_refs` links one file to multiple same-owner/same-person resources.
- `fh_doses` deduplicates one check per local date and prescribed time slot. Only
  medication resources with valid HH:MM schedules accept checks.
- `fh_extractions` holds proposals and source document hash/provider/model plus
  confidence. Trusted backend inserts only a proposal for the verified owner's
  selected file. Owner-only confirmation is atomic and cannot be repeated. Model
  confidence is an uncalibrated estimate, not clinical certainty.
- `fh_audit` logs writes, shares, dose checks, references, document opening requests
  and extraction reviews without copying medical payloads. Direct Data/Storage
  reads have separate platform logs; this is not a tamper-proof log of every read.
- `fh-vault` accepts PDF/JPEG/PNG/WebP up to 20 MB. Document links expire after
  60 seconds; Knowledge photo links after 300 seconds. A previously issued signed
  link survives share revocation until expiry. Storage does not overwrite objects.
- Knowledge ownership and Storage fences override legacy open policies, while
  preserving unrelated apps in the shared project. Photo metadata must point to
  its owner's own folder, including for legacy service-role workers; traversal and
  encoded paths are rejected.

## Wissen: library, pictures and saving

- Navigation: Wissen (start page), Gesundheit, + (save), Kalender, Mehr. Every secondary
  area lives under Mehr. Colours come from the variables in `frontend/src/index.css`; the
  Tailwind `blue-*` classes are the pine accent, so pages need no colours of their own.
- `kv_library` / `kv_library_item` return own entries and those shared through
  `fh_knowledge_shares`. Search text and topics are maintained by triggers.
  `topics_fixed` keeps topics that a person set by hand.
- The switch under the search limits browsing and searching to one person (`p_owner`). It
  only filters; who may see what still depends on `fh_knowledge_shares`.
- Facebook sends many public posts to its login page. `knowledge-inbox` then reads the public
  embed (`plugins/post.php`) of the post the share link leads to. No Facebook login is used.
- Every tile shows a picture: the page's own one in its own proportions (measured once, `lib/pictureShape.js`),
  the still of a YouTube video, or a picture drawn for its title. X offers no public pictures.
- `knowledge-inbox` draws those (`illustrate.mjs`, OpenRouter, under one US cent each) when a page has no picture
  or only a logo on an empty background, and keeps them in `kv-media` at `<owner>/previews/<entry>`. New entries get
  theirs by themselves, at most 60 a day per person (claims in `<owner>/preview-claims`), and `kv-previews` takes them over once the library migration runs; `{"action":"illustrate","ids":[…]}` with the cron secret draws
  older ones (`dry` only tells, `force` draws again). Only the title leaves the project.
- Foreign-language titles and texts are put into German by `knowledge-inbox` (`translate.mjs`, OpenRouter, providers
  without storage, about a quarter of a US cent each). The original stays in the same column below the line
  `— Original (Sprache) —`, so search and assistants still find it; the app folds it away (`lib/original.js`).
  Shared links are translated at once and looked at again for three days whenever the app asks for pictures, because
  the workers write titles later. Results are kept in `kv-media` at `<owner>/translations`, at most 100 a day per
  person; `{"action":"translate","ids":[…]}` with the cron secret does older ones.
- Transcripts (`speech.mjs`) are translated line by line, so times stay right; the original stays below each line. The same
  OpenRouter model is used. Qwen through the Orchester access was compared on 36 real videos on 2026-12-29: 5 unusable
  answers and invented words that the search would miss, against about 0.08 US dollars for all of them here. New transcripts are picked up for
  three days when the app starts; `{"action":"speech","ids":[…]}` does older ones, `"dry":true` only shows the result.
- Until the library migration is installed, `heard` searches all visible transcripts and `transcript` shows those of
  the other person's videos, under the same sharing rule as the rest of Wissen.
- Fact check (`knowledge-check`, rules in `check.mjs`, after Roman's skill «wissens-link»): one call names one to three statements that show whether
  the information holds up, the first being the message of the post (for recipes and instructions: that it works that way); a second one looks each up on the web (OpenRouter `web_search`, Parallel, social networks
  excluded) and answers belegt, irreführend, widerlegt or nicht überprüfbar. Verdicts without a source that the search really
  returned are dropped. The four bars are counted from the verdicts (`levelOf`), not chosen by the model. Only posts without any information get no
  bars; without a reliable source or without readable text they are grey. Only the text of the saved public post leaves the project, never notes.
- Results lie in `kv-media` at `fact-checks/<entry>.<level>`, readable only through the function under the sharing rule of Wissen, so no
  migration is needed. When the app starts, entries of the last three days are checked by themselves (four per start, 60 a day
  together with «Jetzt prüfen»). `{"action":"bulk","ids":[…]}` with the cron secret does older ones, `"dry":true` only shows the result.
- Entries are checked twice a day with a ChatGPT subscription instead of the paid search (`backend/fact-check`, systemd timer on
  srv1448003, 02:10 and 12:30, up to 40 each time, newest first). The run has its own system user, asks `next` for one entry as a ready question,
  runs `codex exec` with web search only and hands the answer to `save`. The function decides: a verdict counts only if the cited
  page exists (or the site refuses servers and the run had it open). The key lies as `check:<SHA-256>` in `kv_api_keys`; it reads
  only unchecked entries of Wissen that its owner may see and writes only results. When the subscription is used up, the run
  stops and goes on at the next one. After its first result (`fact-check-night/on`) the paid check of new entries at app start
  ends for good; only «Jetzt prüfen» still uses it. Off: `systemctl disable --now family-hub-fact-check.timer` or delete the row.
  Sign in again: `codex login --device-auth` as `family-hub-check` with the `CODEX_HOME` from the service file.
- Own links and videos can be moved to another member of the family (`move.mjs`, action `move`): the rows, transcript
  lines, drawn picture and kept translations change their owner; date, title, text and note stay. All own entries for the same
  link move together. Person and category belong to the mover's lists and are cleared. If the other person already has the
  link, both notes stand in every entry for it, because the wall shows only one of them. `takeback` undoes it within one hour with a signed receipt that only the mover can use.
- Until a picture exists, or without a title, a cover chosen by subject (`lib/cover.js`) fills the tile.
- Preview pictures from Facebook expire, so `knowledge-inbox` stores a copy in the
  private bucket `kv-previews` (`<owner>/<type>/<entry>`). Saving fetches it at once;
  the cron job `family-hub-previews` retries missing ones, at most five times each.
- Before migration `20261227130000` is installed the app falls back by itself
  (`frontend/src/lib/libraryBefore.js`): existing feed, search in the browser, current
  provider pictures and no topics. It switches over at the next start.
- iPhone share sheet (`/teilen`): iOS offers web apps no share target, so a Shortcut with
  one action opens `knowledge-inbox?k=<key>&u=<shared link>`. The personal key (`merk_…`)
  is stored only as `capture:<SHA-256>` in `kv_api_keys`, which the older backend can never
  match as one of its reading keys; it adds links for its
  owner and can never read. It works without the migration. The guide
  gives the Shortcuts app a description to build it from (iOS 27), manual steps as fallback;
  a ready-made file would need signing on a Mac. Never pass on a finished
  Shortcut: it contains the key, and the other person's links would land with its owner.
- `kv_preview_claim` and `kv_preview_save` are for the service role only.

## Verträge & Fristen

One area for insurance, contracts, running costs, tax and accounting deadlines:
`fh_resources.kind = 'contract'`, page `/vertraege`. `expires_on` is the next deadline,
`details` holds category, provider, number, amount (CHF), interval and notes. Entries
belong to the own profile and are shared through `fh_grants` like everything else.
Health views leave them out. Migration `20261227180000_contracts.sql` must be live
before the frontend that uses it.

## Passwörter: 1Password

- Passwords live only in the family's 1Password account. Page `/passwoerter` opens the app; a
  contract may hold the private link of its login in `details.onepassword`. No migration.
- `frontend/src/lib/onepassword.js` accepts only "Copy Private Link" addresses, keeps the four
  identifiers (account, vault, item, host) and rejects everything else, including public
  share links and typed passwords. Such a link opens nothing without access to the vault.
- Never store passwords, one-time codes, share links or a 1Password service account token in
  the Hub, Supabase or an AI prompt. A service account would let the server read them.
- `onepassword://open/i?…` opens an item in the app. 1Password does not document this address;
  if it stops working, use the stored `https://start.1password.com/open/i?…` link instead.

## Kalender: one sentence and KAMA-net

- The month sits on top and the chosen day directly below it, visible without scrolling on a
  phone. On this page both plus buttons open the same sheet (`EventSheet.jsx`).
- "Neuer Termin" takes a spoken or typed sentence. `family-chat` with `mode: 'calendar'`
  (`calendar.mjs`) only proposes events; the app saves them with the person's own rights.
  Without the AI service `frontend/src/lib/eventSentence.js` reads simple sentences on the
  device. `GET family-chat?calendar=1` checks the live service with an invented sentence.
- `family-calendar` shows a person's own appointments from KAMA-net and those shared with
  them. It only reads, and the Hub stores no copy.
- Hub and KAMA-net accounts of one person differ. The link is server-controlled:
  `auth.users.raw_app_meta_data.kama_calendar = {"users": [app user ids], "employees": [employee ids]}`.
  A reader in the same family has `kama_calendar_shared = [{"owner": hub user id, "private_titles": false}]`.
  Without `private_titles: true` private appointments appear as "Privat" with their time only.
  Never derive it from anything the person can edit. Remove the key to disconnect.
- iCloud, Google and Outlook calendars are connected in KAMA-net (Kalender, "Kalender
  verbinden"). They are read there every hour and reach the Hub the same way.
- Company tasks and installation plans are not appointments and are not shown.

## Puk

Puk is the personal assistant of one account (an OpenClaw agent) and can act on its owner's
behalf. Page `/voice`, function `family-puk`, tables `fh_puk_access` and `fh_puk_messages`.

- Access needs a row in `fh_puk_access`, checked by the function on every request. Family
  membership or the admin role is not enough. Deleting the row disconnects at once.
- `backend/puk/bridge.mjs` runs on Puk's server as `family-hub-puk.service`. It fetches
  questions over HTTPS, so nothing is opened there. Its key exists only on that server
  (`/opt/family-hub-puk/key`); the table holds the SHA-256.
- `PUK_MODE=ask` tells Puk to have actions confirmed in Telegram, `full` drops that. This is
  an instruction to Puk, not a technical barrier.
- A question runs at most once. It expires after 5 minutes unclaimed. Conversations are kept
  for 30 days. Recordings are only transcribed (no-retention provider) and never stored.

## Reminders, AI and API operation

Health supports symptoms/intensity/timeline, cases, visits, hospitalisations,
examinations, prescriptions, medication/vitamin/supplement schedules, daily checks,
nutrition favorites and optional dictation. Clinical detail uses editable notes,
not automatic prescribing. Browser dictation starts only on user action and may
use the browser vendor's speech service.

Push is opt-in per device from Health. On iOS/iPadOS install the app on the Home
Screen first. Device subscriptions belong to a personal Auth session and are
removed when that session is revoked. Daily schedule calculations use the device's
IANA time zone. The outbox deduplicates deliveries, leases jobs, retries failures
up to three times and removes expired subscriptions. Push endpoints are restricted
to Chrome/Firefox/Apple services; arbitrary URLs cannot be used as a network proxy.
Operating-system permissions, connectivity and notification delivery still apply.

AI requests explicitly consent to one provider; there is no silent cross-provider
fallback. Extraction uses bounded memory, no public URLs/temp files/content logs
and no model-selected database actions. The database enforces a shared three-per-
user/hour quota and at most three active jobs. Provider processing/retention follows
that provider's terms; OpenAI Responses calls use `store:false`.

The browser uses RLS tables and RPCs for its forms. The live Edge actions are
`status`, `push-config`, `extraction-config`, `extract` and secret-authenticated
`dispatch`. A future MCP adapter must preserve personal authorisation and confirm
concrete writes. The optional Node `/api/family` adapter retains its owner/edit
checks and never gives legacy API keys sensitive-data scopes.

## Documents with several pages

Each page is its own `fh_resources` document and private file. Further pages carry
`details.page_of` (first page) and `details.page`; `foldPages` in
`frontend/src/lib/documents.js` joins them for every page of the app. Grants still
apply per file, so the app always shares, revokes and deletes all pages together.
Separating a page only removes these two fields. List previews are downloaded under
the viewer's own session, scaled down in memory and never stored.

## Verification and recovery

Run `npm ci`, `npm ci --prefix backend`, `npm ci --prefix frontend`, `npm test`,
`npm run test:browser` (after `npx playwright install chromium`) and `npm run build`.
Production dependency audits pass. Tailwind 3 build-time transitive advisories
remain; do not expose development servers or compile untrusted source.

Keep all security fences/private buckets on recovery. After runtime installation,
rollback means disabling new module routes and the reminder cron while retaining
the schema/data, then repairing forward. `database/rollback_family_hub.sql` only
accepts an unused initial migration and refuses both real data and installed runtime.
Never restore the old shared-login/public-storage build. Backups in the private
schema require an authorised database operator; never grant them to app clients.

Sources: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security),
[Storage access](https://supabase.com/docs/guides/storage/security/access-control),
[scheduled functions](https://supabase.com/docs/guides/functions/schedule-functions),
[Web Push](https://github.com/web-push-libs/web-push),
[OpenAI file inputs](https://developers.openai.com/api/docs/guides/file-inputs).
