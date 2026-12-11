# SolWatch

An autonomous risk watchdog for a Solana token watchlist. It reads CoinGecko market data and on-chain Solana facts, scores every token against a written policy, and publishes a brief that names the exact value each finding compared. When something crosses a threshold it can build an unsigned de-risk transaction for you to sign in your own wallet. It never holds a key and never sends a transaction.

**Live demo:** https://newerasolanamaxi.github.io/solwatch/ (a static capture of one real run, the agent itself runs from this repo with `npm start`).
**Demo video:** [docs/demo.mp4](docs/demo.mp4), 29 seconds, recorded from the running app.

![SolWatch dashboard](screenshots/1-dashboard.png)
![Findings with evidence](screenshots/2-findings.png)
![De-risk transaction builder](screenshots/3-transaction.png)

## Why it exists

A holder with a handful of Solana tokens has no cheap way to be told, on a schedule, that one of them lost its liquidity, that its top holders now own most of the supply, or that its mint authority is still live. Reading four dashboards a day is the current answer. SolWatch does the round itself, applies the same policy every time, and writes down the number behind every claim so you can disagree with it.

## Run it

```sh
git clone <this repo> && cd solwatch
npm install
cp .env.example .env          # optional: add a CoinGecko key for higher rate limits
npm start                     # http://localhost:3000
```

One-off run, for cron or a scheduled job:

```sh
npm run run
```

`data/watchlist.json` is the watchlist: symbol, mint, CoinGecko id, role, and the policy thresholds for that token. Edit it to watch your own.

## How the CoinGecko API is used

`src/coingecko.mjs` is the only place that talks to CoinGecko.

- `GET /coins/markets` gives every watched token's price, market cap, 24h volume and the 1h / 24h / 7d / 30d changes. Those are the inputs to the depeg, drawdown, momentum and volatility rules, and they are shown verbatim in the UI and the brief.
- The client uses `pro-api.coingecko.com` with `x-cg-pro-api-key` when `CG_API_KEY` is set, and the free demo host otherwise. The same code path serves both, so a key only changes rate limits and the extra on-chain endpoints.
- Responses are cached for 60 seconds so a run stays inside the free tier, and every finding carries the endpoint that produced its number.

Data is attributed in the UI footer, in the brief, and in this README.

## How Solana is used

- **On-chain facts** (`src/solana.mjs`, `onchainFacts`): pool liquidity in USD, holder count, top-holder share, whether the mint and freeze authorities are revoked, and the 24h holder change, read per mint from Jupiter's indexed Solana mainnet data. These drive the liquidity, concentration, authority and holders-leaving rules.
- **Wallet and transaction** (`buildTransfer`): the UI connects a browser wallet, and the server builds an unsigned SOL or SPL transfer with `@solana/web3.js` against a live blockhash. The user signs it in their own wallet. The agent has no key, signs nothing, and broadcasts nothing.

## The policy

Each signal adds points; the score is their sum, capped at 100.

| Signal | Points | Source |
| --- | --- | --- |
| Stablecoin more than 0.5% off peg | 40 | CoinGecko price |
| 24h drawdown of 8% or more | 30 | CoinGecko 24h change |
| Mint authority still live | 30 | Jupiter audit fields |
| Top holders own more than 60% of supply | 25 | Jupiter audit fields |
| Pool liquidity under $250k | 25 | Jupiter liquidity |
| 7d change of -15% or worse | 20 | CoinGecko 7d change |
| 24h change of -4% or worse | 15 | CoinGecko 24h change |
| Freeze authority still live | 12 | Jupiter audit fields |
| Top holders own more than 40% | 12 | Jupiter audit fields |
| Pool liquidity under $1M | 12 | Jupiter liquidity |
| Holders down more than 1% in 24h | 10 | Jupiter holder change |
| 7d change of -8% or worse | 10 | CoinGecko 7d change |

50 or more is **act**, 25 or more is **watch**, below that is **ok**.

## What was tested, and what was not

Tested, on 11 Dec 2026:

- A full run over the ten-token default watchlist against live CoinGecko and live Jupiter data, in `npm start` and in `npm run run`. Ten tokens scored, three flagged, brief written.
- The `/api/state`, `/api/run` and `/api/prepare-tx` routes, called over HTTP.
- The dashboard rendering in headless Chromium, which is where the screenshots come from.
- Transaction building: the unsigned transaction is produced and serialised. It has not been signed or broadcast in testing, because that needs a funded wallet and the user's own signature.

Not tested:

- A signed transaction end to end. The sign-and-broadcast path runs in your browser against your wallet, and it has not been exercised with real funds.
- Long-running behaviour beyond a few hours, and the scheduled loop under load.
- Any token outside the default watchlist, or a mint Jupiter does not index. A mint with no Jupiter record is scored on CoinGecko data alone and the missing on-chain facts are shown as `n/a`.
- The CoinGecko Pro host. The client supports it, but the run above used the demo host with no key.

## Layout

```
src/coingecko.mjs   CoinGecko client and cache
src/solana.mjs      on-chain facts, unsigned transaction builder
src/agent.mjs       the policy engine and the brief
src/server.mjs      HTTP server, JSON API, scheduler
public/             dashboard (no framework, no build step)
scripts/run-once.mjs  one-shot run for cron
data/watchlist.json   the watchlist and its policy
```

## Licence

MIT
