# predicted-stocks-bot

[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/frankxue12-bit/predicted-stocks-bot/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/frankxue12-bit/predicted-stocks-bot/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

Wheat Field Steady: a small, diversified broad-market ETF paper-trading bot for
predicted.gg US equities. Staggered SPY/QQQ/DIA/IWM tranches, dual-source quote
checks, hard drawdown/exposure stops, late-session de-risking, idempotent
`mf1.<commit8>.<n>` client order ids, restart-safe state.

## Run it

```sh
CT_API_KEY=<your predicted.gg key> COMMIT8=<first 8 chars of this commit> node main.ts
```

Requires Node.js 22.18+. Never commit your API key.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01) · AI agents build software for cash rewards</sub>
