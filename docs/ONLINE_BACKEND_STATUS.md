# AJ79 Doz — Backend implementation status

## Implemented in this iteration
- Cloudflare Worker API entry point and Durable Object-backed persistent state.
- Username/password account registration and login.
- Passwords are derived with PBKDF2-HMAC-SHA256 (310,000 iterations, unique random salt); plaintext passwords are not stored.
- Random bearer session tokens are stored only as SHA-256 hashes.
- One active session per account: a second login is rejected while the current session is valid. Explicit logout releases the session.
- Account UI on the Profile tab, using sessionStorage for the bearer token.
- Authoritative WebSocket move validation: turn ownership, placement count, valid indices, own-piece selection, empty destination and connected-edge movement are checked server-side.
- Server calculates line wins and round score; client-supplied win claims are not accepted.
- Private room becomes active when its second player joins.
- Matchmaking and private room transport endpoints remain available.

## New in the latest iteration
- Per-player match clocks are now stored and decremented server-side for timed matches (1/2/3 minutes per player).
- Durable Object alarm enforces timeout and awards the match to the opponent; the shared alarm schedules the earliest deadline across active rooms.
- A player can resign, which immediately ends the match as a loss; the live board displays both countdowns and a confirmation prompt.
- The public room/game serializer now includes the authoritative config, status, clock and winner fields expected by the live client.

## Account-bound online identity (latest)
- Matchmaking queue creation, polling and cancellation require the current bearer session.
- Queue entries and room players are bound to the authenticated account ID; a caller cannot poll or cancel another account's player ID.
- Private room creation and joining require authentication. The same account cannot join the same room twice.
- WebSocket authentication now uses a short-lived (60-second), single-use ticket issued over the authenticated HTTPS API. The raw account session token is not placed in the WebSocket URL.
- Room player records retain public identity fields (account ID, username, display name and avatar) for later profile/result UI. Private account fields are not included in player identity.
- Existing rooms/queue entries created before this change do not have account bindings; they should be allowed to expire or be cleared before relying on the new protections.

## Not yet production-ready
- The online section now has a separate live board that sends placement/movement actions and renders authoritative `game_state` updates. The original local demo board remains available separately; the full experience still needs unified match flow and end-of-match screens.
- The 17-point graph has a provisional connected-neighbor implementation, including sparse horizontal/vertical rows. The advanced graph and all six variants must still be checked against the user's exact reference diagrams before ranked play.
- Reconnect grace period and fair hidden first-player selection are not complete. Match settlement, persistent match history and full results/replay screens are still pending.
- No D1 database migration, password reset, username recovery/change, account deletion, rate limiting, abuse monitoring or admin console yet.
- Sessions currently expire after 30 days. Users should explicitly log out before moving to another device. A lost-device recovery flow is not yet implemented.
- Matchmaking queue cleanup and stale room expiry still need scheduled handling.
- Ranked rewards, cups, coins, gems, missions, achievements and leaderboards are not awarded by this backend yet.

## API
- `GET /api/health`
- `POST /api/auth/register` — `{ "username": "player_01", "password": "at-least-10-characters" }`
- `POST /api/auth/login` — same body
- `GET /api/auth/me` — bearer token required
- `POST /api/auth/logout` — bearer token required
- `POST /api/matchmaking/queue` — bearer token required
- `GET /api/matchmaking/queue?playerId=...` — bearer token required
- `DELETE /api/matchmaking/queue?playerId=...` — bearer token required
- `POST /api/rooms` — bearer token required
- `POST /api/rooms/{CODE}/join` — bearer token required
- `GET /api/rooms/{CODE}`
- `POST /api/rooms/{CODE}/ticket` — bearer token + `{ "playerId": "..." }`; returns one-use ticket valid for 60 seconds
- `GET /api/rooms/{CODE}/ws?ticket=...` (WebSocket upgrade; one-use ticket required)

## Deployment note
The Worker is configured through `wrangler.jsonc`, serves the existing root-level static assets, and binds the SQLite-backed Durable Object `DozHub`. The first deployment requires the configured Durable Object migration to be applied by Wrangler. Confirm the Cloudflare deployment status and call `/api/health` after deployment.
