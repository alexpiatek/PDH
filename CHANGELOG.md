# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Security

- Limit repeated login, registration and table requests independently. Display retry times and wait for table state before reconnecting.

- Update web, email and protocol dependencies and add persistent signup limits and uniform signup responses.

### Added

- Coastal poker-night homepage, shared Brad-inspired card faces with wave accents, a no-account guided practice hand, and a friend-first lobby with contextual account entry and copyable table invitations.

- Protected email updates with saved drafts, test sends, subscriber selection, a durable SMTP queue, and unsubscribe handling.

- Administrator analytics and player reports use the regular player login, with profile links and server-side account-ID authorization; separate admin credentials and cookies no longer grant access.
- Required email/password player profiles, 10,000 welcome play chips, and unlimited fixed free top-ups with retry-safe receipts.
- Persistent account/table balances and counts for hands, table sessions, wins, rebuys and free top-ups, with an administrator player report.
- Private friend-table creation and server-enforced code admission, plus real-server profile, recovery and chip conservation coverage.

### Fixed

- Real mobile hands resize correctly when the table first appears, keep the board clear of the player label, and recover expired/repeated action notices after confirming current server state. Existing players can switch to sign-in at the top of invitation entry. Two real-server phone journeys cover all three discards, reconnect and the next deal.
- Player screens carry the coastal design through the lobby, live table, profile and recovery pages. The hand guide explains the five-to-two progression during play, discard cards support keyboard selection, and six-player/short-phone layouts keep seats and betting controls clear of the hand.
- Homepage explains the five-card Hold’em twist immediately, gives no-account practice the primary entry, makes X the first community destination with optional Discord second, and turns the opening hand into a playable practice link. Invalid Discord invites can be removed without losing the X entry.
- Homepage leads with a quieter poker-night hero, restores Brad's original coastal photo cards, replaces the rank countdown with clear five-to-two instructions, and fades the ocean into the page without a hard edge.
- Deployment checks build-directory replacement permissions before activation, leaving the running release untouched when ownership needs administrator repair.
- Website-only deployments retain unchanged live dependencies and avoid restarting Nakama; dependency permission problems fail before activation.
- Coastal homepage keeps photo cards readable, explains discard timing and free play, and leads into private friend tables.

- Hands with an all-in blind advance through every discard street instead of waiting on an ineligible player; recovered turn/timer updates are saved atomically so refreshes cannot enter a save-error loop.

- Finished tables with verified outstanding chip allocations remain recoverable after the normal checkpoint expiry window.
- Persistent-chip accounting ignores storage object key order, retries concurrent profile writes safely, and retains failed departures for refund recovery.
- Table error notices recover after a current server refresh, and dense mobile seats give player names more room with clearer status text.
- Duplicate settlement on discard disconnects, premature timeout actions during reconnect grace, stale table versions and queued next-hand choices.
- Mobile lobby, landscape actions, hand-history overlap, selectable cards and nine-seat positioning.
- Deployment now follows successful CI for the exact main commit, uses a tracked lockfile, builds before activation and retains rollback artifacts.

### Added

- Contributor workflow foundations: `CONTRIBUTING.md`, feature DoD checklist, and PR template.
- Shared `@pdh/protocol` package with versioned client/server contracts and Zod validation helpers.
- SQL migration and deterministic seed scaffolding (`db/migrations`, `db/seeds`, `db:migrate`, `db:seed`).

### Changed

- README now reflects the current Bondi Poker live game, lobby, table experience, and shipping flow.
- Nakama runtime and clients now use shared protocol validation and explicit protocol version tagging.
- Local developer startup now applies app SQL migrations and seed data.

### Fixed

- Root lint and changelog checks now run from Windows-friendly Node entrypoints.

### Security

- Invalid/unsupported protocol payloads are rejected through centralized schema validation.
