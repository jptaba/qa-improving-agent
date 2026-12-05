# agent-sessions/

One JSON record per cloud-agent run (`<YYYY-MM-DD>T<HHMM>-<role>.json`; older records are `<YYYY-MM-DD>-<role>.json`), written by `scripts/agent-session/record.mjs`
as the agent's last step and merged through its own small PR (`session/<date>-<role>`, label `agent-authored`).
The nightly report (https://jptaba.github.io/qa-improving-agent/) shows the last 14 days in its **Agents** section, including token usage per role, new tokens per run, tokens per PR opened and runs over budget (more than twice their role's median).

| Field | Source |
| --- | --- |
| `role`, `outcome`, `pr`, `summary`, `requirement_ids`, `blockers` | The agent, on the command line |
| `started_at`, `model`, `turns`, `subagent_turns`, `tool_calls`, `tool_errors`, `tokens` | Measured from the session's own Claude Code transcript (counts only; no prompt, tool input or output is copied) |
| `ended_at` | The time the record was written |
| `telemetry` | Claude Code's own OpenTelemetry events, caught inside the sandbox by `scripts/agent-session/otel-sink.mjs`: cost in USD, model requests and their time, API errors, refusals, per-tool calls / failures / total and longest time, tool error types, blocked tool calls and what blocked them. `null` when telemetry was off or the sink wasn't running |

Telemetry needs four variables on the agents' cloud environment (`CLAUDE_CODE_ENABLE_TELEMETRY=1`, `OTEL_LOGS_EXPORTER=otlp`,
`OTEL_EXPORTER_OTLP_PROTOCOL=http/json`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318`) and the agent starting
`node scripts/agent-session/otel-sink.mjs` in the background first. Nothing leaves the sandbox: the events go to a file in
the temp folder, and only counts, timings and tool names reach the record (never prompts, commands, paths or your email).

`transcript_found: false` means the transcript wasn't where the script looked, so only the agent's own fields are filled in.
The blind evaluator author's records keep numbers and outcome only, because its work is sealed.
