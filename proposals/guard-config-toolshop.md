# Proposal: point the guard config at Toolshop (owner action)

The guard's config file (`harness/config.json`) is human-owned, so Claude did not change it.
Its `baseUrl` still names the retired demo app (`http://localhost:4173`). Nothing breaks: the
orchestrator falls back to `http://localhost:4200` when it sees the old port. To make it explicit,
change one line yourself:

```json
"baseUrl": "http://localhost:4200",
```

Then run `npm run selftest:hooks` and commit.
