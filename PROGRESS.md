# Krikbuzz Live | Build journal

Target finish is 26 December 2026, 11:59 PM IST. The build screenshot gives this earlier deadline. The submission portal and FAQ show 27 December. Keep the eventual live link working through 31 January.

## Daily milestones

| Date (IST) | Scope | Verification before moving on |
| --- | --- | --- |
| 21 Dec | Backend, persisted scoring and WebSocket baseline | Local contracts, 50 clients and ordered replay |
| 22 Dec | Connect the React drafts, implement mobile and desktop layouts, live scoreboard, feed and scorecard | Production build, visual checks, reconnect after network loss, keyboard access |
| 23 Dec | Complete sign-up, predictions, chat and leaderboard flows, review server edge cases | Two browser sessions, locking at first delivery, duplicates, rate limit and persistence |
| 24 Dec | Groq commentary, moderation, grounded Q&A and innings highlights | Verify provider responses, timeouts, unsupported questions and latency. Record fallback behavior separately |
| 25 Dec | Release preparation, offline scorecard, voice input, deployment and public link verification where authorized | Incognito run, persistent volume, 50-client remote check, bonus feature checks and secret review |
| 26 Dec | Fix outstanding issues, regression tests, README, ARCHITECTURE, AI usage log, three-line submission draft and walkthrough rehearsal | Compare against all M1–M7 items, record public URL evidence and blockers. Leave final submission to Goutham |

Keep real commits for completed work on each working day. Preserve the original history. Record what was tested and what still needs verification at the end of each milestone.

## 21 December | Day 1

A fresh local Git repo contains a Node 24 / TypeScript backend using Express, ws and SQLite. The simulator targets one delivery every 2.5 seconds for match `demo`. The server commits a sequenced event and scorecard together before fan-out. Replay reads ordered pages after the last sequence and joins live broadcasting once caught up.

### Verified locally

- [x] Two implementation commits, `6630221` and `7322774`.
- [x] TypeScript check passed with `node node_modules/typescript/bin/tsc --noEmit`.
- [x] Five tests passed with `node --test tests/*.test.ts` on a temporary local database. Four scoring tests and one API integration test.
- [x] M1. Sign-up, login, bad password, bearer checks, server-enforced fan and admin roles.
- [x] M2. Extras, legal overs, run rate, ten wickets, chase reset, increasing sequence and restart persistence.
- [x] M3. Local WebSocket load test received 250 of 250 ordered ball messages across 50 clients over five deliveries. 95th percentile 22 ms, maximum 24 ms. One reconnect replayed two missed balls before the next live ball.
- [x] M4. Duplicate concurrent submissions gave one success and one conflict. Late submission rejected. Boundary scoring and leaderboard persistence passed.
- [x] M5 partial. Chat broadcast, local abuse filter returning 422, sixth attempt in ten seconds returning 429 and persistence passed.
- [x] M6 partial. The local fallback answered a top-scorer question from stored data and refused a fabricated prediction.

### Open checks

- [ ] Groq was disabled for these tests. The current Q&A handler uses a limited pattern list and the model does not yet determine the final wording. Check actual inference, moderation, provider limits, commentary and summaries with a private server-side key.
- [ ] M7. The uncommitted UI drafts in `src/`, `public/` and `index.html` still need the React entry point, styling, integration and browser verification. A complete web build is pending.
- [ ] Single-process SQLite deployment needs persistent storage and WebSocket support. Redis scale-out and bonus features are unverified.
- [ ] No GitHub publication, hosted URL, external latency test or competition submission yet.

### Reproduce the local backend checks

Use Node 24.13 or newer. Run `npm ci` once, `npm test` for the isolated tests, then `npm start` for the API. With that server running, use a second terminal for `npm run load`. The API health endpoint is `http://localhost:3000/api/health`. The latency check uses the time difference between a server timestamp and client receipt. The local run uses the same host clock. Remote checks need synchronized clocks.

## 22 December | Day 2

- [x] Connected React to the live demo with a responsive scoreboard, feed filters, batting and bowling tables, current players and over chart. Expanded the snapshot window to 300 events to match the client.
- [x] Production build passed. Reviewed Chromium screenshots at 1240 x 850 and 375 x 810. Mobile document width was 375px. Tab and Enter opened the scorecard.
- [x] Simulated offline and online events with browser networking disabled for 5.9 seconds. The client recovered from sequence 53 to the server head at 56. This checks local recovery, not a physical network outage.
- [ ] Fan controls remain drafts for 23 December. Live Groq, offline page reload, deployment and public load testing are pending.
