# Testing and verification

[README](../README.md) · [API examples](API.md) · [Test sources](../tests) · [AI usage log](../AI-USAGE.md)

## Reproduce the checks

Use the [local setup](../README.md#run-locally). Run the following commands from the project root. The isolated tests start their own servers on temporary ports. They do not write to your normal match database.

| Command | Prerequisite | Expected evidence |
| --- | --- | --- |
| `npm ci` | Node.js 24.13 or newer in the 24.x line and npm | Dependencies installed from the lockfile |
| `npm run build` | Installed dependencies | TypeScript passes and Vite writes `dist/index.html` |
| `npm test` | Installed dependencies | 32 tests including push encryption, concurrent picks, offline validation and delayed answers |
| `npm run test:accessibility` | Built client and installed Chrome | axe-core on six views plus keyboard focus and wicket announcement assertions |
| `npm run test:bonus` | Built client and installed Chrome | Installability, offline reopening, recovery, simulated voice and push |
| `npm run test:fans` | Built client and installed Chrome | Multi-session browser assertions and screenshots under `output/playwright/` |
| `npm start` | Built client | [Health](http://localhost:3000/api/health) returns `{"status":"ok"}` and the [match](http://localhost:3000/) updates |
| `npm run load` | Local app running in another terminal | 50 clients, 250 ordered deliveries, an upper bound below 1,000 ms and at least two replayed deliveries |
| `npm run test:groq` | Optional private key and quota | Five synthetic provider checks. This command contacts Groq. |

Windows users can run `npm.cmd` instead of `npm`. If only Microsoft Edge is installed, set `$env:BROWSER_CHANNEL = 'msedge'` in PowerShell before the browser suite. That suite deliberately waits for a silent connection to time out. The SQLite experimental warning on Node 24.13 and a simulated Groq 429 during the unit suite are expected. Check the exit code and final test totals.

## What the tests cover

| Area | Source and cases |
| --- | --- |
| M1 · Auth | [API test](../tests/api.test.ts) and [browser suite](../tests/fans.browser.ts) check duplicate signup, bad credentials, fan/admin separation, session expiry and logout. |
| M2 · Scoring | [Cricket tests](../tests/cricket.test.ts) check extras, over boundaries, ten wickets, chase completion, loop and scoring buckets. |
| M3 · Realtime | [Archive tests](../tests/archive.test.ts) compare stored events with HTTP and WebSocket replay across compressed blocks and a restart. [Snapshot tests](../tests/snapshot.test.ts) cover damaged cache and late refreshes. |
| M4 · Predictions | [Fan tests](../tests/fans.test.ts) and the browser suite check first-ball wides, late and duplicate submissions, exact and adjacent credit, voids and live ranks. |
| M5 · Chat | Multi-session browser tests cover broadcast, blocked text, independent limits and missed chat on reconnect. |
| M6 · AI | [AI tests](../tests/ai.test.ts) simulate delayed or invalid model output and throttling. [Question tests](../tests/questions.test.ts) check scorecard facts without a key. [Provider checks](../tests/provider.ts) use real Groq requests only when explicitly run. |
| M7 · Interface | The browser suite exercises sign-in, narrow layouts, pause and catch-up, lost connections, late feedback, logout privacy and page errors. |

## Local admin check

Stop any existing local server on port 3000. In a **disposable local checkout**, copy `.env.example` to `.env`. Choose a fresh `DATA_DIR`, a new `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of at least 12 characters. Keep the default port and leave Groq blank. Run `npm start`.

In a second terminal at the same project root, run `node --env-file=.env`. Paste this block into the Node prompt. It reads your local settings, triggers one extra ball on localhost and signs out. It prints only the role, HTTP status, event type and sequence.

```js
(async () => {
  const root = 'http://127.0.0.1:' + (process.env.PORT || '3000')
  const email = process.env.ADMIN_EMAIL
  const password = process.env.ADMIN_PASSWORD
  if (!email || !password) throw Error('Missing local admin settings')
  const post = (route, body, token) => fetch(root + route, {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body)
  })
  const login = await post('/api/auth/login', { email, password })
  if (!login.ok) throw Error('Local login failed')
  const { token, user } = await login.json()
  try {
    if (user.role !== 'admin') throw Error('Expected local admin')
    const result = await post('/api/matches/demo/simulate', {}, token)
    if (!result.ok) throw Error('Simulation failed')
    const ball = await result.json()
    console.log(user.role, result.status, ball.type, ball.seq)
  } finally {
    await post('/api/auth/logout', {}, token)
  }
})()
```

Expect output like `admin 200 ball 54`. The sequence varies with elapsed time. Enter `.exit` to leave Node. No admin credentials are distributed with the project. The regular API suite checks that a fan receives HTTP 403 on the same endpoint.

## Manual browser checks

1. Open the site in two independent browser profiles. In one, pause the score for two balls. The counter should advance while the score stays fixed. **Go live** should match the second browser.
2. Create two distinct local fans. Pick different buckets for the same upcoming over. Verify that a duplicate pick fails and that both tabs see the same leaderboard after six legal balls or an innings-ending delivery.
3. On the local app, post one message in each direction. A rejected message should never appear in the other profile. Six attempts in a ten-second window produce HTTP 429 on the sixth. Wait ten seconds before trying again.
4. Take one browser offline for at least seven seconds without reloading. Bring it back online. Compare the recovered sequence with the other profile. The socket must replay in order before the next live delivery.
5. Check **Who has the highest score?** against the card for the returned sequence. Ask for a future winner. Expect a refusal. Sign out and verify the prior question and answer disappear.
6. Use Tab and Enter to open the sign-in dialog. Confirm initial focus, field order, Escape and return focus. At 320 and 375 pixels check that the document has no horizontal overflow. These checks complement manual testing with assistive technology.

## How the load test works

[tests/load.ts](../tests/load.ts) opens 50 sockets, waits for all to finish replay, then allows a warm-up ball. It tracks each client's consecutive sequence numbers over five further deliveries. It also samples the match head over HTTP.

For delivery N, the last request that still returned N−1 must have started before N committed. The test subtracts that request's start time from the time each client received N. Both are measured on the same machine using a monotonic clock. The interval includes polling and network overhead, so it bounds delivery time from above. It does not measure the time to paint the score on screen.

The script closes the sockets, waits 6.2 seconds, reconnects from the last measured sequence and verifies at least two missed balls followed by a live ball. To repeat against your own deployment, use `npm run load -- https://your-host.example` with its actual origin. Use only a service you control or have permission to test.

## Recorded results

Tests on 26 December 2026 used [application revision cf7147d](https://github.com/gouthamdyagala/krikbuzz-live/commit/cf7147d643e5cd46f9ef732eb9f1f777cf1ed70e). Each row describes one run.

| Environment | Clients | Ordered deliveries | p95 upper bound | Maximum upper bound | Replayed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Local clean checkout, Windows, Node 24.13 | 50 | 250/250 | 168 ms | 169 ms | 2 |
| Railway public URL, Phase 2 | 50 | 250/250 | 316 ms | 330 ms | 2 |

- **Production history.** Through sequence 1931, 16 innings included 65 wides and 64 no-balls. Totals, wickets, run rates and legal-ball counts matched the history. Previous chat and rankings survived redeployment. Ten sampled delivery gaps were 2.950–2.955 seconds.
- **Recovery.** A browser that withheld live packets after sequence 1925 received 1926–1929 in order after reconnecting. A separate offline/online check recovered from 1929 to 1931.
- **Fan actions.** During Phase 1 the three buckets earned 3, 10 and 3 for a ten-run over. In Phase 2 a delayed pick returned 409 and the new form displayed the rejection. The [desktop](match-centre.png) and [phone](mobile.png) screenshots are from the same simulated chase.
- **AI.** Five direct Groq checks passed during Phase 1. Phase 2 confirmed live answers using the recorded ball sequences. A provider outage was simulated locally. No outage was induced on Railway.

These are point-in-time results from the earlier release. Multi-instance delivery, a 100,000-fan load and a manual screen-reader audit remain outside the verified scope.

## Day 5 on Railway

The 27 December 2026 run used [release 9538bfe](https://github.com/gouthamdyagala/krikbuzz-live/releases/tag/demo-9538bfe). All 18 public files, including the service worker, matched the packaged bytes. A fresh checkout passed the build, 32 tests and all three browser suites.

- The public load test delivered 250 ordered messages to 50 clients over five balls. The p95 upper bound was 212 ms and the maximum was 232 ms. Reconnection replayed two missed deliveries.
- In an isolated Chrome profile the scorecard reopened offline at sequence 6914. Reconnection caught up to 6916 and announced two missed deliveries. Pause, Go live, focus return and tab navigation worked at 320, 375 and 1366 pixels.
- The live answer at sequence 6905 reported India at 119/1 after 11.2 overs. Its citation matched the corresponding stored ball. The server refused a question with an unsupported qualifier without supplying a citation.
- Local axe-core checks reported zero violations in the live feed, scorecard, stats, mobile sign-in, mobile alerts and mobile chat views. The tests cover selected WCAG A and AA rules. They do not establish full accessibility or replace checking with a screen reader.

## Phase 5 on Railway

On 26 December 2026, the [public match](https://krikbuzz-live-production-5a0336e9.up.railway.app/) served [release 1a31b79](https://github.com/gouthamdyagala/krikbuzz-live/releases/tag/demo-1a31b79). All 17 app shell files and the service worker matched the packaged files byte for byte. Health, match, manifest and public push key requests returned HTTP 200.

- **Fan-out.** The public load test received 250 ordered deliveries across 50 connections. Receipt-time upper bounds were 271 ms at p95 and 278 ms maximum. A reconnect replayed two missed deliveries. The simulator interval observed in the browser was 2.95 seconds.
- **Offline.** Chrome reported no installation eligibility errors. After closing the tab, a new offline tab showed the saved batting table at sequence 4143. It resumed at 4145 on reconnect.
- **Browser.** At 320, 375 and 1366 pixels, checks passed for keyboard focus, pause and resume, tabs and horizontal overflow. The live wicket banner appeared at 158/5. Dictation populated the question field with simulated speech. Web Push delivery to a physical device, real microphone input, audible playback and manual installation remain open.

## Bonus checks

The [Chrome test](../tests/bonus.browser.ts) uses a temporary profile and a local server on a temporary port. It checks Chrome installability, a 320 px viewport, a cold offline tab, saved batting figures, reconnect without replay banners and an actual live wicket banner. It simulates speech recognition, playback, cancellation, permission denial and typed fallback. It also simulates browser subscription, opt-out, returning to live play on a notification click and a push event after closing the match tab. The [server tests](../tests/push.test.ts) use real Web Push request encryption with a fake transport and check restart and expiration handling.

For a physical device check, use the [instructions in the README](../README.md#offline-scorecard-voice-and-wicket-alerts). Verify these separately on the target browser.

- Install the app, launch in airplane mode and compare the saved batting figures with the last online view.
- Dictate a question, check the transcript, compare the reply to the scorecard and listen to the answer.
- Enable device notifications. Close the match tab, keep the device online and wait for a wicket. Compare the notification to the live feed on a second screen. Tap it to reopen the app. Disable notifications and verify the next wicket is silent.

The automated checks do not install anything on a personal device, record audio or contact a push provider. Browser policies, OS notification settings and connectivity affect delivery.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Health works but the page is missing | Run `npm run build` in the project root. Confirm `dist/index.html` exists. |
| Port already in use | Stop the other local instance or set a different `PORT`. Update the browser URL and load-test URL accordingly. Use a separate data directory for each instance. |
| Browser retries continuously | Check the WebSocket upgrade, the selected match and the exact `PUBLIC_ORIGIN`. Leave it unset on localhost. |
| Answers show “Scorecard lookup” | A local answer is available. Check the provider key, model and quota using the optional smoke test. |
| A local admin cannot sign in | Both bootstrap variables must be set before startup. Use an unused email on a fresh local database. Changing the environment does not rotate an existing password. |
