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

## Not yet production-ready
- The online section now has a separate live board that sends placement/movement actions and renders authoritative `game_state` updates. The original local demo board remains available separately; the full experience still needs unified match flow and end-of-match screens.
- The 17-point graph has a provisional connected-neighbor implementation, including sparse horizontal/vertical rows. The advanced graph and all six variants must still be checked against the user's exact reference diagrams before ranked play.
- Per-player clocks, server-enforced timeout, reconnect grace period, resignation, fair hidden first-player selection, match settlement and full match history are not complete.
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
- `POST /api/matchmaking/queue`
- `GET /api/matchmaking/queue?playerId=...`
- `DELETE /api/matchmaking/queue?playerId=...`
- `POST /api/rooms`
- `POST /api/rooms/{CODE}/join`
- `GET /api/rooms/{CODE}`
- `GET /api/rooms/{CODE}/ws?playerId=...` (WebSocket upgrade)

## Deployment note
The Worker is configured through `wrangler.jsonc`, serves the existing root-level static assets, and binds the SQLite-backed Durable Object `DozHub`. The first deployment requires the configured Durable Object migration to be applied by Wrangler. Confirm the Cloudflare deployment status and call `/api/health` after deployment.
