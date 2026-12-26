# Architecture

[README](README.md) · [Wire protocol](docs/API.md) · [AI design](AI-USAGE.md) · [Verification](docs/TESTING.md)

Krikbuzz Live runs a single simulated match, `demo`. One Node process owns the simulator, the SQLite writer, HTTP routes and the WebSocket hub. The key ordering rule is simple. **Commit the delivery and its scorecard before publishing the ball.** This makes the database the replay source even if the process exits between the commit and the broadcast.

## System diagram

```mermaid
flowchart TB
    Fan["React client · scorecard and last sequence"]
    subgraph App["Node 24 · one process"]
        HTTP["Express · REST and built frontend"]
        Sim["Simulator · 2950 ms target"]
        Score["Scoring and over settlement"]
        Store["SQLite store"]
        Hub["WebSocket hub"]
        AI["AI choices and local validation"]
        Sim --> Score
        HTTP -->|admin simulation| Score
        HTTP <-->|read and write| Store
        Score -->|transaction| Store
        Store -->|committed deliveries and replay| Hub
        HTTP -->|accepted chat| Hub
        Score -.->|after broadcast| AI
        Score -.->|new wicket after broadcast| Push["Web Push sender"]
        Store -->|registered devices| Push
        HTTP <-->|questions and moderation| AI
        AI -->|validated lines and summaries| Store
        AI -->|updates by sequence or innings| Hub
    end
    Fan <-->|HTTPS| HTTP
    Hub -->|WSS| Fan
    Push -->|encrypted alert| Provider["Browser push service"]
    Provider --> Worker["Service worker"]
    Worker -->|offline app shell and notification clicks| Fan
    Store <--> Volume[("Persistent volume · live.sqlite")]
    AI <-->|optional strict JSON choices| Groq["Groq"]
```

The diagram shows logical components in the same process. [server/app.ts](server/app.ts) coordinates calls. [server/index.ts](server/index.ts) starts the HTTP server and handles shutdown. The browser and server share the [cricket rules](shared/cricket.ts).

## From delivery to scorecard

1. On a new database the store seeds 53 deliveries through the normal scoring function. On restart it reads the newest ball and the stored card. The simulator runs while the process is alive. It does not manufacture events for server downtime.
2. The scheduler chooses a simulated outcome. `advance` returns the next ball and card. A wide or no-ball adds one extra and advances `seq` without consuming a legal ball. Six legal balls make an over. The run rate is runs multiplied by six divided by legal balls, or zero before the first legal ball.
3. [The store](server/store.ts) opens `BEGIN IMMEDIATE`, writes the ball and the singleton scorecard, archives an eligible block and settles any completed over in one transaction. A failure rolls back. The in-memory head advances only after commit.
4. The hub encodes each live event once and sends it to the live sockets. Every ball has an immediate local line. An asynchronous AI update can replace that line by sequence. End-of-innings highlights are also asynchronous.
5. An innings ends at 120 legal balls, ten wickets or a successful chase. Odd innings set a target of the total plus one. The following even innings chase it. A new pair starts another match. Both `innings` and `seq` continue increasing, keeping earlier predictions and history distinct.

The simulator models runs, wickets, wides and no-balls. Real fixtures, detailed dismissal types, byes, leg byes and free-hit decisions are outside this simplified model.

## Reconnect without missing a ball

```mermaid
sequenceDiagram
    participant C as Browser
    participant A as HTTP API
    participant H as WebSocket hub
    participant D as SQLite store
    Note over C: Cursor at 41
    C->>H: Connect to demo with since=41
    H->>D: Read committed balls after 41
    D-->>H: Page of 128 balls from 42 through 169
    H-->>C: Balls 42 through 169 in order
    Note over H,D: Ball 171 commits between pages
    H->>D: Compare cursor with latest head
    D-->>H: 170, 171
    H-->>C: Balls 170 and 171
    Note over H: Join live set
    H-->>C: ready at 171
    C->>A: Refresh chat and rankings
    H-->>C: live ball 172
    A-->>C: Snapshot which may be older than ball 172
```

The sequence numbers above are illustrative. The browser's HTTP refresh goes through Express. The [hub](server/hub.ts) keeps a replaying socket out of the live set. Each pass sends at most 128 deliveries and checks the **current** head again. There is no asynchronous gap between the final comparison, joining the live set and sending `ready`. That guarantee relies on a single writer and the Node event loop.

- The [client](src/live.ts) ignores duplicates and retries from the last contiguous sequence on a gap or a mismatched `ready`. It accumulates replay before rendering the new live state. A policy close with code 1008 discards its in-memory cursor for a fresh snapshot.
- During recovery the browser counts accepted replay deliveries across socket attempts, including wides and no-balls. Matching `ready` announces the total once. A fresh snapshot clears the replay count. The [offline validator](src/snapshot.ts) checks the head against recent history and checks the totals against batting, extras, dismissals and legal balls bowled.
- After 12 seconds without a delivery or handshake progress, the browser attempts recovery. Retry delays start at 500 ms and double up to 10 seconds. The server pings sockets every 20 seconds and terminates unresponsive peers.
- The hub pauses replay above 256 KiB of queued outbound data. A live socket above 512 KiB is disconnected so it can recover by sequence.
- Only balls are replayed by cursor. The [snapshot merge](src/snapshot.ts) refreshes the most recent 60 chat messages, rankings, commentary and summary. An older HTTP response cannot rewind a newer ball. Chat older than the refresh window is not recovered by this UI.
- A paused viewer holds a local snapshot. Incoming balls continue updating the current state and saved cursor. **Go live** swaps back to that state. The server keeps prediction deadlines unchanged.

## Data model

The SQL schema lives in [createStore](server/store.ts) and [createPush](server/push.ts). SQLite uses write-ahead logging and foreign-key enforcement. This is a single-match schema. Deliveries, predictions, summaries and chat all belong to `demo` implicitly.

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : owns
    USERS ||--o{ PICKS : submits
    USERS ||--o{ CHAT : writes
    USERS ||--o{ PUSH_DEVICES : registers
    PUSH_DEVICES {
        TEXT endpoint PK
        INTEGER user FK
        TEXT auth
        TEXT p256dh
    }
    PUSH_IDENTITY {
        INTEGER id PK
        TEXT publicKey
        TEXT privateKey
    }
    USERS {
        INTEGER id PK
        TEXT email UK
        TEXT name
        TEXT password
        TEXT role
    }
    SESSIONS {
        TEXT digest PK
        INTEGER user FK
        INTEGER expires
    }
    PICKS {
        INTEGER innings PK
        INTEGER over PK
        INTEGER user PK, FK
        TEXT bucket
        INTEGER points
    }
    CHAT {
        INTEGER id PK
        INTEGER user FK
        TEXT text
        INTEGER timestamp
    }
    BALLS {
        INTEGER seq PK
        TEXT payload
    }
    ARCHIVE {
        INTEGER last_seq PK
        BLOB payload
    }
    SNAPSHOT {
        INTEGER id PK
        TEXT card
    }
    SUMMARIES {
        INTEGER innings PK
        TEXT payload
    }
```

The four match-state tables have logical links by sequence or innings. They have no SQL foreign keys to individual ball rows because rows move into compressed blocks.

| Stored state | Invariant and reason |
| --- | --- |
| `users`, `sessions` | Normalized email is unique. The password field contains a random salt and scrypt output. The client holds a random opaque bearer token in session storage. SQLite holds its SHA-256 digest and seven-day expiry. Logout revokes only that session. Roles are read from the database on protected requests. |
| `balls`, `archive` | Recent JSON deliveries allow late commentary edits. Once 512 newer rows exist beyond the next 256-row block, the block moves to a compressed BLOB keyed by its final sequence. The reader joins the archive and hot rows in order. Archiving saves space but history still grows. |
| `snapshot`, `summaries` | Row 1 holds the current batting and bowling card. Summaries persist three highlights per completed innings when available. The snapshot endpoint returns the latest saved summary. |
| `picks` | The composite primary key enforces one pick per innings, over and user. A null points value means unsettled. The `fan_results` index supports recent settled picks. |
| `chat` | Increasing message IDs supply ordering and deduplication. The `recent_chat` index covers user and time. The rolling rate limits themselves are in process memory and reset on restart. |
| `push_identity`, `push_devices` | One generated VAPID key pair survives restarts. Each endpoint has one row with its browser keys. Treat the SQLite file and backups as private. Losing the identity requires subscribing again. |

### Offline, voice and notifications

The [build step](server/precache.ts) hashes the worker and public assets. The [worker](public/sw.js) installs that shell together, retires old shell caches on activation and falls back to the saved page if navigation fails. API requests bypass this cache. The browser separately stores the current scorecard, recent deliveries and sequence with empty chat and ranking arrays. On reopening, the client validates the snapshot, shows the last ball time when offline and resumes by sequence. Browser storage can be cleared or evicted.

The [voice controls](src/Ask.tsx) use browser speech recognition and synthesis with Indian English selected. The fan reviews the text before submitting it to the regular authenticated question endpoint. Reading aloud uses the answer returned by the same endpoint.

The browser shows [opt-in banners](src/Alerts.tsx) only after replay finishes. The server schedules encrypted Web Push after broadcasting each new wicket. Up to six sends run at once per wicket, with a five-second timeout and 45-second message lifetime. HTTP 404 or 410 removes a dead subscription. Sending is best effort. A process exit can drop outstanding alerts. For a large audience, move fan-out to a separate bounded worker queue and expire stale tasks.

### Prediction boundary

The server derives the eligible innings and one-based over from the latest committed ball. It checks the target and attempts the unique insert synchronously. A duplicate returns 409. The very first delivery, including an extra, moves the target forward. A stale target returns 409 with `OVER_LOCKED`.

Six legal deliveries or an early innings end settle the over. An exact bucket scores 10, its neighbor scores 3, and the opposite extreme scores 0. For 11 runs the buckets `0-5`, `6-10` and `11+` earn 0, 3 and 10. The store deletes picks for unplayed later overs in a shortened innings. Rankings aggregate settled picks across the demo's history and sort by points, exact hits, then user ID.

## Deployment and recovery

The hosted service uses a pinned [release](https://github.com/gouthamdyagala/krikbuzz-live/releases) on a Node 24 image. The start command verifies a cached package by SHA-256 or downloads and verifies it, extracts the runtime files and starts `node server/index.ts`. The persistent volume at `/data` holds SQLite. A Git push alone does not redeploy this release. A future release needs a new package, digest and deployment.

For a separate Docker deployment, the [Dockerfile](Dockerfile) builds the frontend, prunes development dependencies and copies the runtime into the final image. [railway.json](railway.json) describes a source build. Use one replica, a writable mount at `/data`, port 3000, HTTPS with WebSocket upgrades, and the exact browser origin in `PUBLIC_ORIGIN`. Supply credentials at runtime. Check `/api/health`, then confirm `/api/matches/demo` advances and a WebSocket receives `ready` and new balls. An HTTP health response alone cannot verify the simulator or Groq.

The SQLite volume survives a process restart. Deleting or replacing the volume loses that state without a backup. No automatic backup or uptime guarantee is claimed.

## What changes at 100,000 fans?

The measured test used 50 sockets. The following is a capacity analysis, not a benchmark at 100,000.

- **Fan-out and bandwidth.** A single process holds every socket and loops over all of them for each broadcast. At an illustrative 500 bytes per ball, 100,000 recipients need about 50 MB per delivery before transport overhead. A commentary update or busy chat adds more sends. Socket memory, write queues and event-loop delay are likely pressure points.
- **Reconnect bursts.** Many clients can request history and snapshots simultaneously. Decompression, JSON encoding, ranking queries and synchronous SQLite work compete with the simulator. Current retry delays have no jitter. Watch event-loop lag, socket queues, reconnect rates, replay duration and commit-to-receipt latency.
- **Scale-out design.** Keep one authoritative sequencer per match. Move shared state to a transactional store, partition by match ID and publish committed sequence references through Redis to multiple WebSocket hubs. Subscribe before replay, buffer live messages during catch-up, discard duplicates and recover gaps from durable storage. Redis Pub/Sub alone cannot recover missed history. Move throttling and provider budgets into shared storage, precompute rankings and add randomized retry delays.

The current implementation has no Redis dependency. Starting two independent simulators would break ordering.
