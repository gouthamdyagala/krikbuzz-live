# HTTP and WebSocket reference

[README](../README.md) · [Server routes](../server/app.ts) · [Event types](../shared/cricket.ts) · [Replay algorithm](../ARCHITECTURE.md#reconnect-without-missing-a-ball)

The local base URL is `http://localhost:3000`. The [public service](https://krikbuzz-live-production-5a0336e9.up.railway.app/api/health) uses HTTPS. Replace `:id` with `demo`, the only match ID. Send JSON with `Content-Type: application/json`. Protected requests require `Authorization: Bearer <token>`. Request bodies are limited to 8 KiB. Successful requests return HTTP 200 except logout, which returns 204.

## HTTP routes

| Method and path | Access | Input | Successful response |
| --- | --- | --- | --- |
| `GET /api/health` | Public | None | `{"status":"ok"}` |
| `POST /api/auth/signup` | Public | `email`, `password`, `name` | `{token,user}` with role `fan` |
| `POST /api/auth/login` | Public | `email`, `password` | `{token,user}` with a new session |
| `POST /api/auth/logout` | Signed in | `{}` | Current token revoked, empty body |
| `GET /api/matches` | Public | None | `{matches:[...]}` with ID, name, live flag and latest ball fields |
| `GET /api/matches/:id` | Public | None | `{id,ball,card,recent,chat,leaderboard,next,summary,groq}` |
| `GET /api/matches/:id/balls?since=42` | Public | Exclusive sequence cursor | `{balls:[...]}` in ascending sequence order |
| `GET /api/matches/:id/predictions` | Signed in | None | `{innings,over,bucket,playing,latest}` for this account |
| `POST /api/matches/:id/predictions` | Signed in | `{"innings":1,"over":10,"bucket":"6-10"}` | Accepted innings, over and bucket |
| `GET /api/matches/:id/leaderboard` | Public | None | `{leaderboard:[...]}` rows with `id,name,points,correct,played` |
| `POST /api/matches/:id/chat` | Signed in | `{"text":"Great catch!"}` | `{id,name,text,timestamp}` |
| `POST /api/matches/:id/ask` | Signed in | `{"question":"Who is the top scorer?"}` | `{answer,seq,innings,ai,supported,source}` |
| `POST /api/matches/:id/simulate` | Admin | `{}` | One new simulated ball immediately |
| `GET /api/matches/:id/push/key` | Public | None | `{publicKey}` with the VAPID public key |
| `POST /api/matches/:id/push/subscribe` | Signed in | Browser `PushSubscription.toJSON()` | `{"enabled":true}` |
| `POST /api/matches/:id/push/unsubscribe` | Device | Same subscription and secret | `{"enabled":false}` |

- Push subscriptions contain a supported HTTPS provider endpoint and `keys` with `auth` and `p256dh`. Keep this object private. Registration allows ten attempts per minute per fan and up to five endpoints per fan. Invalid input returns 400. A conflict or full allocation returns 409. The browser can opt out after logout with its own endpoint and matching auth secret. Unsubscribe is idempotent, allows 30 attempts per IP per minute and does not reveal whether an endpoint exists.

- A user has `id`, `name` and `role`. The email is trimmed and lowercased. Display names are 1–40 characters and passwords 8–256 characters. Each bearer token expires after seven days. Login and signup share 30 attempts per IP per minute.
- Use the snapshot's **next** object as the prediction target. It has integer `innings` and one-based `over` values. Innings numbers continue past two as the match loops. Pick exactly one of the strings `0-5`, `6-10`, `11+`. A locked over may include only an opening extra. `playing` and `latest` may be null.
- Chat and questions accept 1–300 trimmed characters. Per-user limits are five chat attempts per ten seconds, ten questions per minute and 15 admin simulations per ten seconds. A rejected chat attempt counts toward the limit.
- Each supported answer cites the recorded delivery at question time. Its `source` contains `score`, `wickets` and `legalBalls` at `seq`. With a local answer, `supported` can be true while `ai` is false. For an unsupported question the server returns a refusal with `supported:false`, `ai:false` and `source:null`.
- The snapshot returns up to 300 recent events from the current innings, 60 chat messages and 100 ranked fans. The latest summary can be absent. `groq` indicates provider configuration. The answer's `ai` flag indicates a validated model choice was used, possibly from cache.
- HTTP history defaults to `since=0` and streams one JSON object through the head captured when handling the request. A cursor at or beyond that head yields an empty array. Use a recent cursor for routine checks. A long-running demo can have a large history.

## Local fan example

In a second PowerShell terminal with the local server running, paste the block below. It creates a disposable fan in the local database, predicts the next over, asks one question and revokes the session. With a configured Groq key the question may use provider quota.

```powershell
$base = 'http://localhost:3000'
$match = "$base/api/matches/demo"
$fan = @{
  name = 'Local Fan'
  email = "fan-$([guid]::NewGuid())@example.test"
  password = [guid]::NewGuid().ToString()
}
$signup = Invoke-RestMethod -Method Post -Uri "$base/api/auth/signup" -ContentType 'application/json' -Body ($fan | ConvertTo-Json)
$headers = @{ Authorization = "Bearer $($signup.token)" }
$snapshot = Invoke-RestMethod -Uri $match
$snapshot.ball | Select-Object seq, innings, over, score, wickets
$pick = @{
  innings = $snapshot.next.innings
  over = $snapshot.next.over
  bucket = '6-10'
}
Invoke-RestMethod -Method Post -Uri "$match/predictions" -Headers $headers -ContentType 'application/json' -Body ($pick | ConvertTo-Json)
Invoke-RestMethod -Method Post -Uri "$match/ask" -Headers $headers -ContentType 'application/json' -Body '{"question":"Who is the top scorer?"}'
Invoke-RestMethod -Method Post -Uri "$base/api/auth/logout" -Headers $headers -ContentType 'application/json' -Body '{}'
```

A 409 can occur if the over starts while the request is in flight. Fetch a fresh snapshot before trying a new over. For a duplicate, read the account's existing prediction.

## WebSocket protocol

Connect to `/ws?matchId=demo&since=42` using `ws` locally or `wss` on Railway. A fan can watch without signing in. The cursor is the last contiguous sequence applied locally. Server pushes are JSON text. No subscription message is needed.

| Event type | Client action |
| --- | --- |
| `ball` | Apply only the next sequence. Use the same rule during replay and after joining live. |
| `ready` | Confirm that `seq` matches the applied cursor. The socket has joined live fan-out. |
| `commentary` | Replace the line for `seq` with `commentary`. Do not count a second ball. |
| `chat` | Append the nested `message`, deduplicated by message ID. |
| `leaderboard` | Replace the ranking with the supplied `leaderboard`. |
| `summary` | Display `summary.innings`, its three `highlights` and its `ai` flag. |

A ball is the top-level event. This illustrative first delivery shows the local commentary before a possible amendment.

```json
{
  "type": "ball", "matchId": "demo", "seq": 1, "timestamp": 1798243200000,
  "innings": 1, "over": 1, "ball": 1, "outcome": 1,
  "batter": "Rohit Sharma", "bowler": "Adam Zampa",
  "runs": 1, "legal": true, "legalBalls": 1, "score": 1,
  "wickets": 0, "overRuns": 1, "runRate": 6, "end": false,
  "commentary": "Adam Zampa to Rohit Sharma, a single."
}
```

`timestamp` is Unix time in milliseconds. A previously amended ball can also carry `ai: true`. Outcomes are numbers 0, 1, 2, 3, 4, 6 or strings `W`, `Wd`, `Nb`. An extra can repeat a ball label. Use `seq` for identity and `legalBalls` for over notation.

### Browser console check

Run this read-only snippet in the console of the match page. It closes after 12 seconds. The full [client](../src/live.ts) also implements retry and recovery.

```js
const match = await (await fetch('/api/matches/demo')).json()
let last = match.ball.seq
const url = new URL('/ws', location.href)
url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
url.search = 'matchId=demo&since=' + last
const socket = new WebSocket(url)
socket.onmessage = ({ data }) => {
  const event = JSON.parse(data)
  if (event.type === 'ready') console.log('Replay complete', event.seq)
  if (event.type !== 'ball') return
  if (event.seq !== last + 1) {
    console.warn('Reconnect from', last)
    socket.close()
    return
  }
  last = event.seq
  console.log(last, event.score, event.wickets)
}
setTimeout(() => socket.close(), 12000)
```

## Error handling

| Response | Meaning and recovery |
| --- | --- |
| HTTP 400 or 413 | Invalid JSON, fields, bucket or cursor, or an oversized body. Correct the input. |
| HTTP 401 or 403 | Sign in again for a missing, revoked or expired session. An authenticated fan cannot simulate a delivery. |
| HTTP 404 | Unknown route or match. Use `demo`. |
| HTTP 409 | Duplicate email, duplicate prediction or closed over. A closed target includes `code: "OVER_LOCKED"`. |
| HTTP 422 | Moderation blocked the chat message. It is neither saved nor broadcast. |
| HTTP 429 | Rate limit reached. Wait for the `Retry-After` interval in seconds. |
| WebSocket 1008 | Invalid match, invalid or future cursor, or disallowed browser origin. Correct the origin and match, then request a new snapshot. |

HTTP errors generally include an `error` string. A question outside the supported scope returns HTTP 200 with a refusal in `answer`.
