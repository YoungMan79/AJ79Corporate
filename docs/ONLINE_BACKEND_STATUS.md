# AJ79 Doz — Online backend foundation

## Added
- Cloudflare Worker API entry point.
- Durable Object matchmaking queue and private room registry.
- Private room creation and joining by six-character code.
- WebSocket session binding to a room/player identity.
- Server-to-server opponent action relay.
- Health endpoint at `/api/health`.

## Important limitations
This is an infrastructure foundation, not a production-ready online game:
- Accounts, password hashing, single-device sessions, recovery and authorization are not implemented.
- D1 persistence, match history, ratings, coins, gems and achievements are not implemented.
- The WebSocket relay does not validate board moves or game outcomes. It must not be used to award ranked results until authoritative game-rule validation is implemented.
- Queue polling and stale queue cleanup need to be added before public matchmaking.
- Abuse controls, rate limits, monitoring and moderation are still required.

## API
- `GET /api/health`
- `POST /api/matchmaking/queue` with `{ "config": { "size": 9, "mode": "simple", "rounds": 5, "time": 0 } }`
- `DELETE /api/matchmaking/queue?playerId=...`
- `POST /api/rooms` with the same config shape
- `POST /api/rooms/{CODE}/join`
- `GET /api/rooms/{CODE}`
- `GET /api/rooms/{CODE}/ws?playerId=...` (WebSocket upgrade)

## Deployment
The Worker uses the `ASSETS` binding to serve the existing root-level website and a Durable Object named `DOZ_HUB`. The first deployment requires the Durable Object migration in `wrangler.jsonc` to be applied.
