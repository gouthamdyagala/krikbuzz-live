# AI usage log

[README](README.md) · [Question and commentary logic](server/ai.ts) · [Groq client](server/groq.ts) · [Tests](docs/TESTING.md)

## Development assistance

OpenAI Codex assisted with planning, implementation, testing, debugging, release packaging and documentation. The development assistant and the deployed model have different roles. The running application calls Groq through its OpenAI-compatible chat completions endpoint. It does not send requests to Codex.

| Work | How assistance was used | Check or artifact |
| --- | --- | --- |
| 21 December | Translated the brief into scoring, storage, authentication, replay and API tests. | [Scoring](shared/cricket.ts), [API contracts](tests/api.test.ts) |
| 22–23 December | Implemented the React scorecard, network recovery, fan accounts, predictions, chat and browser checks. | [Client](src/main.tsx), [multi-session checks](tests/fans.browser.ts) |
| 26 December · AI integration | Connected Groq and revised structured outputs. Added validation, bounded concurrency, cached choices and local fallbacks. | [Provider smoke test](tests/provider.ts), [mocked provider tests](tests/ai.test.ts) |
| 26 December · release and review | Prepared the public repository and Railway release, measured fan-out, added pause, reproduced stale-state and privacy defects, and wrote the handover documents. | [Load test](tests/load.ts), [snapshot regressions](tests/snapshot.test.ts), [build journal](PROGRESS.md) |
| 26 December · bonus features | Added an offline worker, browser voice controls and Web Push. Tested with an isolated Chrome profile, synthetic voice and simulated push transport. | [Browser checks](tests/bonus.browser.ts), [push checks](tests/push.test.ts) |
| 27 December · final review | Added replay feedback, keyboard and screen-reader support, snapshot checks and scorecard citations. Preserved non-English qualifiers during question matching so unsupported requests cannot lose their context. | [Delayed answer and timeout tests](tests/answer-source.test.ts), [accessibility checks](tests/accessibility.browser.ts) |

The user selected Groq, authorized free-tier tests and publication, and flagged the fast simulator pace. The final simulator target is 2.95 seconds with a local pause control. These entries describe work performed with AI assistance. The commit log records the actual revision dates.

## Runtime choices

The default model is `openai/gpt-oss-20b`. The server supplies a strict JSON schema with one required field, `choice`, and an enumerated set of allowed values. It checks the returned value against that set again. Malformed responses are discarded. A valid result may be reused for a similar event.

| Feature | Input sent to the model on a cache miss | Output the application accepts | Behavior without a validated result |
| --- | --- | --- | --- |
| Ball commentary | Outcome, runs, legality and allowed phrase and statistic options | One allowed phrase and one of score, over or pace | Keep the immediate local line. |
| Ask the match | A supported question and candidate answers computed from one current-innings snapshot | A key selecting a brief or contextual answer | Use the verified brief fact. Unsupported questions are refused locally. |
| Chat moderation | Trimmed chat text that passed local screening | `ALLOW` or `BLOCK` | Local filtering alone remains active. Subtle abuse could pass during a provider outage. |
| Innings highlights | Ending type and a list of calculated facts | Three distinct keys with score first | Show score, leading batter and sixes from the local data. |

### Where the numbers come from

1. The server captures the ball and card for the question and recognizes an allowed topic or a player on the current batting team. Unrecognized requests return a refusal, even if the model is online.
2. The application computes totals and comparisons in TypeScript. For example, the highest score is the maximum for batters who have participated. Every tied leader is included. A player yet to bat is distinguished from a batter dismissed for zero.
3. The provider can select a presentation style. The server fills that style with the current verified facts. The UI shows the innings and sequence used, so a later score change is explainable. The model cannot inject arbitrary numeric text through the choice field.
4. For commentary, the simulator broadcasts the stored delivery first. A validated phrase can arrive later as a separate `commentary` event for the same sequence. Reusing the model's choice for a given outcome saves provider quota. Every ball gets a line even when no new request is sent.

For example, in the 26 December Railway test, the answer at sequence 1925 named Mitchell Marsh with 63 runs. A separate calculation from the stored balls matched. At 1926 the leading sixes count was three. A question about an all-time record was refused.

## Limits and failure behavior

- Every process permits up to four concurrent calls and ten attempts per rolling minute across all features. Each request has a 4.5-second timeout. This is a process-level limit, not a daily account budget.
- HTTP 429 activates a cooldown of at least 15 seconds and honors longer numeric retry intervals. Other HTTP failures trigger a five-second cooldown. A timeout, missing key or invalid choice returns control to the fallback.
- Commentary selections are cached by outcome. Answer styles are cached by intent and context option. Highlights are cached by innings ending type. A successful selection lasts 12 hours in memory. A failed selection is retried after 30 seconds. Concurrent requests for the same key share one pending call. Chat moderation is not cached.
- Only choices are cached. Player totals and names are inserted from the current event or snapshot. The `ai` flag indicates that a validated choice contributed, including a reused choice. The snapshot's `groq` flag means the server has a key configured.
- The question vocabulary is deliberately limited. Unsupported historical, future and mixed questions may be refused. Voice input only fills the question field in supported browsers. The fan still submits the question.

## Data and verification

Keep `GROQ_API_KEY` in a private local `.env` or a private hosting variable. The server does not add tokens, passwords or account email addresses to model prompts. User-authored questions and messages can contain sensitive text. Use synthetic examples. Chat messages and display names are visible to other fans.

Run `npm test` to exercise delayed responses, injected numbers, refusals, rate limiting and scorecard answers without a live key. Run `npm run test:groq` only with a configured account and available quota. The five synthetic checks cover commentary, Q&A, permitted chat, abusive chat and innings highlights. The [test guide](docs/TESTING.md) separates provider evidence from local simulations.
