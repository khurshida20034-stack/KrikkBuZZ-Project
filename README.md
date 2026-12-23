# Krikbuzz Live

Krikbuzz Live is a full-stack cricket match centre with live ball-by-ball updates, fan predictions, chat, match summaries, and grounded AI match answers. The React client shows an initial PostgreSQL-backed snapshot, then receives real-time updates over WebSockets. Redis pub/sub can distribute those updates across multiple server instances.

## Features

- Live demo match and match selector
- Ball-by-ball scoreboard with runs, wickets, overs, and run rate
- WebSocket replay for missed deliveries after a reconnect
- JWT authentication for fans and administrators
- Over predictions with automatic scoring and a leaderboard
- Moderated, rate-limited match chat
- Gemini-powered commentary, innings summaries, and match questions
- Deterministic fallback answers and commentary behavior when Gemini is unavailable
- Redis fan-out for horizontally scaled server instances
- Dark and light themes

## Project Structure

```text
client/
  src/
    App.tsx                 # Main application state and match workflow
    components/             # Scoreboard, chat, predictions, AI, and auth UI
    hooks/useMatchSocket.ts # WebSocket connection and reconnect handling
    lib/api.ts              # Typed REST API client
    types.ts                # Shared frontend data types
  vite.config.ts            # Vite dev server and API/WebSocket proxies

server/
  src/
    index.ts                # Express, CORS, HTTP, WebSocket, and startup
    db/
      schema.sql            # PostgreSQL tables and constraints
      init.ts               # Schema initialization and seed data
      pool.ts               # PostgreSQL connection pool
    middleware/auth.ts      # JWT authentication and admin authorization
    routes/                 # Auth, match, prediction, chat, and AI endpoints
    services/
      ballIngestion.ts      # Transactional delivery writes and broadcasts
      ballSimulator.ts      # Demo match timer
      cricketEngine.ts      # Scoreboard and over-bucket calculations
      predictions.ts        # Prediction resolution and leaderboard
      chatModeration.ts     # Chat cleaning, moderation, and rate limiting
      ai.ts                 # Gemini and fallback AI behavior
    ws/hub.ts               # WebSocket rooms, replay, heartbeat, and Redis pub/sub
```

## Runtime Workflow

1. The server initializes PostgreSQL(used Neon ), Redis pub/sub (when configured)(used upstash), and the HTTP/WebSocket server.
2. The client loads matches and each selected match's REST snapshot:
   - match details and scoreboard
   - deliveries
   - leaderboard
   - recent chat
   - innings summaries
3. The client opens `/ws` with `matchId` and the last received ball sequence.
4. When reconnecting, the WebSocket hub queries PostgreSQL for deliveries newer than `since`, sends them in sequence, and then flushes live events that arrived during replay.
5. The demo simulator creates a random legal delivery or extra every three seconds.
6. `ingestBall` locks the match row, computes the next sequence and over, inserts the delivery, resolves completed-over predictions, commits, and broadcasts the result.
7. Redis forwards broadcasts to other server instances. The source instance skips its own echoed Redis message.
8. Gemini optionally enriches key commentary and generates grounded innings summaries and answers. Without a Gemini key or when Gemini fails, the server uses database-grounded fallback text.

## Data Model

- `users`: fan/admin accounts and bcrypt password hashes
- `matches`: match metadata and current innings
- `balls`: unique match delivery sequence and cricket details
- `predictions`: one prediction per user, match, innings, and over
- `chat_messages`: match chat records
- `innings_summaries`: one stored summary per match and innings

PostgreSQL row locks serialize delivery ingestion and protect prediction locking.

## Prerequisites

- Node.js 20 or newer
- npm
- PostgreSQL, preferably with SSL support for hosted databases
- Redis only if deploying multiple server instances
- A Gemini API key only for optional AI-generated commentary and summaries

## Local Setup

### 1. Install dependencies

```bash
cd server
npm install

cd ../client
npm install
```

### 2. Configure the server

Copy `server/.env.example` to `server/.env`, then set the required values:

```env
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
JWT_SECRET=replace-with-a-long-random-secret
PORT=4000
RUN_SIMULATOR=true
CLIENT_ORIGIN=http://localhost:5173
```

Optional Redis and Gemini settings:

```env
REDIS_URL=rediss://default:token@host:6379
REDIS_CHANNEL=krikbuzz:match-events
INSTANCE_ID=instance-a
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.5-flash
INNINGS_MAX_OVERS=20
```

Database initialization also accepts:

```env
ADMIN_EMAIL=admin@krikbuzz.live
ADMIN_PASSWORD=admin123456
```

The default admin is seeded only when the database initializer runs and the account is not already present.

### 3. Initialize PostgreSQL

```bash
cd server
npm run db:init
```

This creates the tables, demo match, and default admin account.

### 4. Configure the client

Copy `client/.env.example` to `client/.env.local`.

For the normal local setup, leave both values empty:

```env
VITE_API_URL=
VITE_WS_URL=
```

Vite proxies `/api` and `/ws` to `http://localhost:4000` and `ws://localhost:4000`.

For separate deployments, set the public URLs:

```env
VITE_API_URL=https://your-api.example.com
VITE_WS_URL=wss://your-api.example.com
```

### 5. Run the app

Start the backend:

```bash
cd server
npm run dev
```

Start the frontend in another terminal:

```bash
cd client
npm run dev
```

Open `http://localhost:5173`.

## Environment Variables

### Server

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `JWT_SECRET` | Yes | Signs and verifies seven-day JWT sessions |
| `PORT` | No | HTTP port; defaults to `4000` |
| `CLIENT_ORIGIN` | No | Comma-separated CORS origins; unrestricted when unset |
| `RUN_SIMULATOR` | No | Enables the demo ball timer; defaults to `true` |
| `REDIS_URL` | No | Enables Redis pub/sub for multi-instance updates |
| `REDIS_CHANNEL` | No | Redis channel; defaults to `krikbuzz:match-events` |
| `INSTANCE_ID` | No | Instance identifier; random UUID when unset |
| `GEMINI_API_KEY` | No | Enables Gemini AI features |
| `GEMINI_MODEL` | No | Gemini model; defaults to `gemini-2.5-flash` |
| `INNINGS_MAX_OVERS` | No | Auto-summary innings limit; defaults to `20` |
| `ADMIN_EMAIL` | No | Seed admin email |
| `ADMIN_PASSWORD` | No | Seed admin password |

### Client

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | No | REST API origin; empty uses same-origin Vite proxy |
| `VITE_WS_URL` | No | WebSocket origin; empty derives it from the page origin |

## REST API

| Method | Endpoint | Access |
| --- | --- | --- |
| `GET` | `/api/health` | Public |
| `POST` | `/api/auth/signup` | Public |
| `POST` | `/api/auth/login` | Public |
| `GET` | `/api/auth/me` | Authenticated |
| `GET` | `/api/matches` | Public |
| `GET` | `/api/matches/:id` | Public |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public |
| `POST` | `/api/matches/:id/simulate` | Admin |
| `POST` | `/api/matches/:id/predictions` | Authenticated |
| `GET` | `/api/matches/:id/predictions/me` | Authenticated |
| `GET` | `/api/matches/:id/leaderboard` | Public |
| `GET` | `/api/matches/:id/chat?limit=<1-100>` | Public |
| `POST` | `/api/matches/:id/chat` | Authenticated |
| `DELETE` | `/api/matches/:id/chat/:messageId` | Admin |
| `POST` | `/api/matches/:id/ask` | Public, IP rate-limited |
| `GET` | `/api/matches/:id/summaries` | Public |
| `POST` | `/api/matches/:id/summaries/generate` | Admin |

## WebSocket Protocol

Connect to:

```text
/ws?matchId=<matchId>&since=<lastSequence>
```

- `since=0` replays every stored delivery for the match.
- Omitting `since` connects for live events without a replay.
- Invalid or missing `matchId` closes the socket with policy error `1008`.

The server sends `connected`, `ball`, `commentary`, `chat`, `chat_deleted`, `leaderboard`, `innings_summary`, and `match_reset` events.

## Prediction Rules

- The bucket is one of `0-5`, `6-10`, or `11+`.
- Predictions are locked for an over once that over or a later over has started.
- A user can submit only one prediction for a match, innings, and over.
- On the sixth legal ball, all extras in that over are included in the total.
- A correct prediction receives 10 points; an incorrect prediction receives zero.
- The leaderboard ranks users by points, correct predictions, and name.
- Resetting the demo match clears its deliveries and predictions and returns it to innings one.

## Chat Moderation

Chat is limited to logged-in users, with invisible characters stripped and payloads constrained to 300 characters. The server applies a per-user rate limit and rejects configured spam and abuse patterns before persisting or broadcasting messages. Administrators can delete individual messages.

## AI Behavior

- Delivery commentary is generated asynchronously and never delays a ball commit or its initial broadcast.
- AI calls are guarded by in-flight, minimum interval, timeout, and cooldown limits.
- Match questions use the computed match snapshot, and missing details are not invented.
- Innings summaries store exactly three grounded highlights.
- Database fallback logic remains active whenever Gemini is not configured or unavailable.

## Demo Match Reset

The demo timer checks the scoreboard every three seconds. It generates a delivery until the match reaches 120 legal balls or 10 wickets. It then generates an innings summary and resets:

- deliveries
- predictions
- innings to `1`
- status to `live`

The reset is committed before a `match_reset` WebSocket event is broadcast.

## Build and Validation

```bash
# Server
cd server
npm run build

# Client
cd client
npm run build
npm run lint
```

## Deployment Notes

- Run `npm run db:init` once against the production database.
- Set `DATABASE_URL` and `JWT_SECRET` in the server environment.
- Set `CLIENT_ORIGIN` to a comma-separated list of deployed frontend origins.
- Set `VITE_API_URL` to the public API origin.
- Set `VITE_WS_URL` to the public WebSocket origin, using `wss://` for HTTPS deployments.
- Set `REDIS_URL` on every server instance for cross-instance WebSocket broadcasts.
- Set `RUN_SIMULATOR=false` on all but one instance if only one demo feed is desired.
- Set `GEMINI_API_KEY` to enable AI features; the app otherwise uses fallback behavior.
- Use HTTPS/WSS and a managed PostgreSQL/Redis service in production.
