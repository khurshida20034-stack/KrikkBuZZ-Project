# Krikbuzz Live Architecture

## 1. System Overview

Krikbuzz Live is a full-stack cricket match application built as a React single-page application and a Node.js/Express API. PostgreSQL is the source of truth, Redis optionally distributes real-time events across server instances, and Gemini optionally enriches cricket content.

```mermaid
flowchart LR
    Browser["React client"]

    subgraph Frontend["Frontend"]
        App["Match UI"]
        APIClient["REST API client"]
        SocketClient["WebSocket hook"]
    end

    subgraph Backend["Backend"]
        Express["Express API"]
        Auth["JWT middleware"]
        Routes["Domain routes"]
        Services["Match and AI services"]
        Hub["WebSocket hub"]
    end

    Postgres[("PostgreSQL")]
    Redis[("Redis pub/sub")]
    Gemini["Gemini API"]

    Browser --> App
    App --> APIClient
    App --> SocketClient
    APIClient -->|HTTP REST| Express
    SocketClient <-->|WebSocket| Hub

    Express --> Auth
    Express --> Routes
    Routes --> Services
    Routes --> Hub
    Services --> Postgres
    Services --> Gemini
    Hub --> Redis
    Redis --> Hub
```

## 2. Component Architecture

### 2.1 React Client

The client is a Vite application using React and TypeScript.

- `App.tsx` owns the selected match, scoreboard, predictions, chat, summaries, authentication, and UI state.
- `lib/api.ts` is the typed REST client for authentication and match resources.
- `useMatchSocket.ts` opens and reconnects the `/ws` connection using the last delivery sequence.
- Components render the scoreboard, commentary, chat, predictions, AI answers, and summaries.
- `types.ts` defines the REST and WebSocket data contracts.

The client first loads a REST snapshot, then applies live WebSocket events. REST and WebSocket updates are deliberately merged, with delivery sequence deduplication preventing replayed balls from appearing twice.

### 2.2 Express Server

`server/src/index.ts` creates the Express application and HTTP server, mounts REST routers, configures CORS, initializes Redis, attaches the WebSocket server, starts the demo simulator, and handles graceful shutdown.

The server is split by responsibility:

- `routes/auth.ts`: signup, login, and session restoration
- `routes/matches.ts`: match details, ball history, and admin simulation
- `routes/predictions.ts`: prediction submission, personal predictions, and leaderboard
- `routes/chat.ts`: chat retrieval, posting, moderation, deletion, and chat broadcasts
- `routes/ai.ts`: grounded questions and innings summaries
- `middleware/auth.ts`: bearer JWT verification and admin authorization
- `services/`: PostgreSQL transactions, cricket calculations, predictions, chat moderation, simulator, and AI
- `ws/hub.ts`: WebSocket rooms, replay, heartbeat, and Redis forwarding

## 3. Request and Event Flows

### 3.1 Initial Match Load

```mermaid
sequenceDiagram
    participant C as React client
    participant A as Express REST API
    participant D as PostgreSQL

    C->>A: GET /api/matches
    A->>D: Load matches and scoreboards
    D-->>A: Match rows and balls
    A-->>C: Match summaries

    C->>A: GET selected match resources
    A->>D: Load match, balls, leaderboard, chat, summaries
    D-->>A: Resource rows
    A-->>C: Initial REST snapshot

    C->>A: Connect /ws?matchId=demo&since=lastSeq
    A-->>C: connected event
```

### 3.2 Delivery Ingestion

The demo simulator and the admin simulation endpoint both use the same transactional ingestion service.

```mermaid
sequenceDiagram
    participant Source as Simulator or admin
    participant I as ballIngestion
    participant D as PostgreSQL
    participant W as WebSocket hub
    participant R as Redis
    participant C as Connected clients

    Source->>I: Ball input
    I->>D: BEGIN
    I->>D: Lock match row
    I->>D: Load existing deliveries
    I->>D: Insert next delivery
    I->>D: Resolve completed over predictions
    I->>D: COMMIT
    I->>W: Broadcast ball
    W->>C: Send to local clients
    W->>R: Publish Redis envelope
    R-->>W: Forward envelope to peer instances
    W->>C: Send to peer-instance clients
```

Broadcasts occur only after PostgreSQL commit. The Redis envelope includes a source instance ID, allowing an instance to ignore its own echoed publication.

### 3.3 WebSocket Reconnection

```mermaid
sequenceDiagram
    participant C as React client
    participant H as WebSocket hub
    participant D as PostgreSQL

    C->>H: Connect with matchId and since
    H->>H: Mark client replaying
    H->>H: Add client to match room
    H->>D: SELECT deliveries seq > since
    D-->>H: Missing deliveries
    H-->>C: Ball events in ascending sequence
    H->>H: Flush live events buffered during replay
    H-->>C: Remaining live events
```

If replay fails, the server closes the WebSocket with code `1011`, prompting the client to reconnect and retry. The client uses exponential backoff capped at ten seconds.

## 4. Data Architecture

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : submits
    USERS ||--o{ CHAT_MESSAGES : writes
    MATCHES ||--o{ BALLS : contains
    MATCHES ||--o{ PREDICTIONS : has
    MATCHES ||--o{ CHAT_MESSAGES : contains
    MATCHES ||--o{ INNINGS_SUMMARIES : summarizes

    USERS {
        serial id PK
        varchar name
        varchar email UK
        text password_hash
        varchar role
    }

    MATCHES {
        varchar id PK
        varchar title
        varchar team_a
        varchar team_b
        varchar status
        int current_innings
    }

    BALLS {
        serial id PK
        varchar match_id FK
        int seq
        int innings
        int over
        int ball_in_over
        varchar batter
        varchar bowler
        int runs
        int extras
        boolean is_legal
        boolean is_wicket
        text commentary
    }

    PREDICTIONS {
        serial id PK
        varchar match_id FK
        int user_id FK
        int innings
        int over
        varchar bucket
        int points
    }

    CHAT_MESSAGES {
        serial id PK
        varchar match_id FK
        int user_id FK
        text text
    }

    INNINGS_SUMMARIES {
        serial id PK
        varchar match_id FK
        int innings
        int runs
        int wickets
        varchar overs
        jsonb highlights
        varchar source
    }
```

PostgreSQL enforces uniqueness for:

- users by email
- deliveries by match and sequence
- predictions by match, user, innings, and over
- innings summaries by match and innings

Match and prediction transactions use row locks or transaction scoping to prevent concurrent delivery and prediction writes from corrupting state.

## 5. Authentication and Authorization

Authentication uses short application state plus long-lived browser storage:

1. The client submits signup or login credentials.
2. The server verifies or creates the user and returns a JWT.
3. The client stores the token and sends it as `Authorization: Bearer <token>`.
4. `requireAuth` validates the JWT and attaches `req.user`.
5. `requireAdmin` checks the authenticated role for admin operations.

JWTs expire after seven days. Passwords are hashed with bcrypt before storage.

## 6. Prediction Architecture

Before accepting a prediction, the server:

- locks the match row for the current innings
- validates the match
- derives the innings from the database
- rejects over values already started or later
- inserts a unique prediction

At the sixth legal ball of an over, delivery ingestion calculates all runs and extras in that over and updates predictions from `points IS NULL` to either ten points or zero. The leaderboard aggregates these scored values.

## 7. AI Architecture

Gemini is optional and has database-grounded fallbacks.

```mermaid
flowchart TD
    Request["AI request or background enrichment"] --> Config{"GEMINI_API_KEY set?"}
    Config -->|No| Fallback["Build deterministic database-grounded result"]
    Config -->|Yes| Guards{"Cooldown, timeout, or in-flight guard?"}
    Guards -->|Blocked| Fallback
    Guards -->|Allowed| Gemini["Call Gemini API"]
    Gemini -->|Valid structured response| Store["Persist or broadcast result"]
    Gemini -->|Failure or invalid response| Fallback
    Fallback --> Store
```

AI usage has:

- request timeout
- commentary minimum interval
- commentary in-flight deduplication
- 429 cooldown
- grounded match snapshots
- strict fallback behavior

AI operations never invent match details absent from the PostgreSQL snapshot.

## 8. Scaling Architecture

The application can run multiple backend instances when Redis is configured.

```mermaid
flowchart LR
    LB["Load balancer"]

    subgraph Instances["Backend instances"]
        S1["Server instance A"]
        S2["Server instance B"]
    end

    Postgres[("PostgreSQL")]
    Redis[("Redis")]

    LB --> S1
    LB --> S2
    S1 --> Postgres
    S2 --> Postgres
    S1 <--> Redis
    S2 <--> Redis
```

PostgreSQL remains the shared write source of truth. Redis carries broadcasts so clients attached to different backend instances receive the same events.

If Redis is unavailable or unset, each server continues operating in single-instance mode. If the demo simulator is enabled on every instance, set `RUN_SIMULATOR=false` on all instances except one to avoid duplicate feeds.

## 9. Frontend Data and State

The main client state follows three sources:

1. **REST snapshot**: initializes match state and persisted history.
2. **WebSocket events**: incrementally updates balls, chat, leaderboard, summaries, and reset state.
3. **Local state**: theme, JWT, selected tabs, loading status, and connection status.

Delivery sequence is stored in `lastSeqRef`. Every incoming ball is merged only if its sequence is not already present. Match reset explicitly clears sequence state and reloads the match snapshot.

## 10. Failure Handling

| Failure | Behavior |
| --- | --- |
| Database unavailable | Route errors are surfaced to the client; the simulator logs and retries |
| Redis unavailable | Server logs a warning and continues in single-instance mode |
| Redis publish failure | Failure is logged; PostgreSQL state remains intact |
| WebSocket disconnect | Client retries with exponential backoff |
| Missed ball replay failure | Server closes the socket with code `1011`; client reconnects |
| Gemini unavailable | Deterministic database-grounded fallback is returned |
| Invalid chat or payload | Zod, moderation, or validation rejects the request |
| Invalid JWT | Authentication middleware returns `401` |
| Non-admin admin action | Authorization middleware returns `403` |

## 11. Deployment Model

Deploy the frontend as static files and the backend as a Node.js service. Both can use environment variables for separate origins.

- `DATABASE_URL`: PostgreSQL connection
- `JWT_SECRET`: JWT signing secret
- `CLIENT_ORIGIN`: allowed frontend origins
- `VITE_API_URL`: browser REST origin
- `VITE_WS_URL`: browser WebSocket origin
- `REDIS_URL`: Redis connection for multi-instance deployments
- `GEMINI_API_KEY`: optional Gemini integration
- `RUN_SIMULATOR`: controls demo match generation

In production:

- serve the frontend over HTTPS
- use `wss://` for WebSockets
- allow only deployed frontend origins through `CLIENT_ORIGIN`
- use HTTPS/SSL for PostgreSQL and Redis
- run database initialization once
- disable the demo simulator on duplicate instances
