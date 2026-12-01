# agent-sessions/

One JSON record per cloud-agent run (`<YYYY-MM-DD>-<role>.json`), written by `scripts/agent-session/record.mjs`
as the agent's last step and merged through its own small PR (`session/<date>-<role>`, label `agent-authored`).
The nightly report (`reports/latest/trace-report.html`) shows the last 14 days in its **Agents** section.

| Field | Source |
| --- | --- |
| `role`, `outcome`, `pr`, `summary`, `requirement_ids`, `blockers` | The agent, on the command line |
| `started_at`, `model`, `turns`, `subagent_turns`, `tool_calls`, `tool_errors`, `tokens` | Measured from the session's own Claude Code transcript (counts only; no prompt, tool input or output is copied) |
| `ended_at` | The time the record was written |

`transcript_found: false` means the transcript wasn't where the script looked, so only the agent's own fields are filled in.
The blind evaluator author's records keep numbers and outcome only, because its work is sealed.
