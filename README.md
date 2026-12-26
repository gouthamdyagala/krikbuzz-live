# Krikbuzz Live

**[Watch India vs Australia](https://krikbuzz-live-production-5a0336e9.up.railway.app/)** · [Health check](https://krikbuzz-live-production-5a0336e9.up.railway.app/api/health) · [Mobile preview](docs/mobile.png)

Follow a simulated T20, predict the next over and ask questions about the current innings. The public match `demo` loops continuously while the server runs. Each delivery has a permanent sequence number, so a reconnecting browser can recover missed balls in order.

[Architecture and data model](ARCHITECTURE.md) · [API and WebSocket reference](docs/API.md) · [Test guide and results](docs/TESTING.md) · [AI usage log](AI-USAGE.md) · [Build journal](PROGRESS.md)

![Desktop match centre showing Australia chasing India, live commentary, predictions and fan chat](docs/match-centre.png)

## Try the live demo

1. Open the [match centre](https://krikbuzz-live-production-5a0336e9.up.railway.app/) as a guest. Compare **Live feed** with **Scorecard**. A wide adds a run without using a legal ball. The simulator targets one delivery every **2.95 seconds**.
2. Select **Pause** to read a delivery. New balls continue arriving. **Go live** catches up immediately. Predictions, chat and questions stay on the live timeline throughout.
3. Sign up as a fan, select a bucket and press **Lock prediction**. On phones, expand **Predict over** first. The first delivery closes the window, including a wide or no-ball. The trophy opens the leaderboard.
4. Ask **Who has the highest score?** Compare the answer with the scorecard at the displayed ball number. Try **Who will win tomorrow?** to see how an unsupported question is handled. **Stats** includes three highlights once an innings has finished.

## Run locally

Use Git, Node.js 24.13 or newer in the 24.x series, and npm. Node includes SQLite. The default setup requires no provider key or separate database service.

```sh
git clone https://github.com/gouthamdyagala/krikbuzz-live.git
cd krikbuzz-live
npm ci
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000/) and [the local health endpoint](http://localhost:3000/api/health). Expect `{"status":"ok"}`. Keep the terminal open. Stop with Ctrl+C. Run the build again after client changes and restart after server changes. On Windows, substitute `npm.cmd` if PowerShell blocks `npm.ps1`.

The first start seeds a match in progress in `./data/live.sqlite`. Further starts resume it. Use a different empty `DATA_DIR` for a fresh match without deleting existing data.

## Offline scorecard, voice and wicket alerts

Use HTTPS or localhost and a normal browser window. The first visit needs a connection.

1. Open the **bell** and wait for **Ready on this device**. Install from the prompt if available or use your browser’s **Install app** or **Add to Home Screen**. Close the tab, disconnect, reopen the site and choose **Scorecard**. Check the saved score and timestamp. Reconnecting resumes live play. Clearing site data removes the snapshot.
2. Sign in, tap the **microphone** in **Ask the match**, say “Who is the top scorer?” and review the text before sending. Select **Read aloud** to hear the verified answer. Availability depends on browser and language support. Your browser may use a remote speech service. Krikbuzz receives only the submitted question.
3. Use the **bell** to enable a live banner without signing in. For background Web Push, sign in and choose **Enable notifications**, then allow the permission. On iPhone use the installed Home Screen app. Alerts follow this browser after sign-out. Use **Turn off notifications** when finished. The simulator runs continuously, so alerts can be frequent.

See the [test guide](docs/TESTING.md#bonus-checks) for browser and device checks.

## Test logins

| Role | How to try it |
| --- | --- |
| Guest | Open the site without signing in. Watch the match and read chat, stats and rankings. |
| Fan | Select **Sign in → New here? Create account**. Use a display name, a unique test address such as `fan-<unique-suffix>@example.test` and a new password of 8–256 characters. No email confirmation is required. Sign back in with those credentials. For a second fan, use a private window and a different address. |
| Local admin | Before starting a new local database, set both admin variables below. Use an unused email and a private password of at least 12 characters. Sign in normally. The [local admin check](docs/TESTING.md#local-admin-check) verifies the restricted endpoint. |

There are no shared test passwords or public admin credentials. The automated tests create their own temporary users. Names, chat and rankings are public. Use sample data. When Groq is enabled, questions and chat text can reach the provider.

## Optional configuration

Copy [`.env.example`](.env.example) to `.env` at the repository root if you need overrides. Keep existing private settings intact. Restart the server to apply changes. Keep secrets out of Git and browser code.

| Variable | Default or purpose |
| --- | --- |
| `PORT` | `3000` for HTTP and WebSocket traffic |
| `DATA_DIR` | `./data` locally. The hosted service mounts a persistent volume at `/data`. |
| `GROQ_API_KEY` | Empty by default. Without a key, the app uses local commentary, scorecard lookup, moderation rules and highlight selection. |
| `GROQ_MODEL` | `openai/gpt-oss-20b`. The provider must support strict JSON schema choices. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Both must be set to create the admin. Existing fans cannot be promoted through bootstrap. Changing the password variable does not rotate an existing admin password. |
| `PUBLIC_ORIGIN` | Browser WebSocket origin and VAPID contact URL on a deployment. Use HTTPS with no trailing slash. Leave blank locally to use the project repository as the Web Push contact. |
| `TRUST_PROXY_HOPS` | Leave blank locally. Set to the known number of trusted reverse proxies on the host for client IP rate limiting. |

## Verification

Run `npm test` for the isolated suite. After building, run `npm run test:fans`, `npm run test:bonus` and `npm run test:accessibility` with Chrome installed. With the local server running, run `npm run load` in a second terminal. The optional `npm run test:groq` sends synthetic requests against the configured provider and uses quota.

On 26 December 2026, 50 clients on Railway each received five consecutive live balls. All 250 receipts were within a **278 ms upper bound** in the [Phase 5 run](docs/TESTING.md#phase-5-on-railway). See [the test method and scope](docs/TESTING.md) for replay, measurement and limitations.

## Feature status

| Area | What works | Evidence or limitation |
| --- | --- | --- |
| M1 · Accounts | Fan signup, login, logout and server-side admin checks | [Auth](server/auth.ts) and [API tests](tests/api.test.ts) |
| M2 · Cricket | Stored deliveries, legal overs, wickets, run rates, chase and looping match | [Scoring engine](shared/cricket.ts). A simplified simulator with one match. |
| M3 · Realtime | WebSocket fan-out, ordered replay and silent-connection recovery | [Hub](server/hub.ts) and [browser recovery](src/live.ts) |
| M4 · Predictions | One pick per fan per over. Exact 10 points, adjacent 3, otherwise 0. Live top 100. | [Fan tests](tests/fans.test.ts) |
| M5 · Chat | Live messages, five attempts per ten seconds per fan and HTTP 422 for blocked messages | Provider outages leave the local filter active. |
| M6 · AI | Delivery commentary and current-innings answers drawn from stored facts | [AI usage log and fallback behavior](AI-USAGE.md) |
| M7 · Interface | Responsive views, loading and error states, keyboard controls and live score announcements | Tested in Chrome. Manual screen-reader testing remains open. |
| G1 · Multi-instance hub | Planned | One Node process today. Redis is not deployed. |
| G2 · Innings summary | Three verified highlights | Groq selects the ordering when available. |
| Offline PWA | Installable app shell and saved scorecard | Chrome installability and offline reopening verified on Railway. |
| Voice | Editable dictation and answer playback | Simulated browser speech APIs. Physical microphone and speaker checks remain open. |
| Wicket alerts | In-app banners and opt-in Web Push | Live banner verified on Railway. Encrypted requests and simulated notification handling tested locally. Device delivery remains open. |

## Deployment

The [Railway demo](https://krikbuzz-live-production-5a0336e9.up.railway.app/) runs one Node 24 process using a [checksum-verified release](https://github.com/gouthamdyagala/krikbuzz-live/releases). Publishing a Git commit does not update this service automatically. Check for the bell and a successful `GET /api/matches/demo/push/key` to identify a deployment with these bonus features. See [deployment and trade-offs](ARCHITECTURE.md#deployment-and-recovery) for the volume, health check and Dockerfile alternative.
