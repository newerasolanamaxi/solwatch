# SolWatch

An agent that watches a Solana token watchlist, scores every token against a stated policy,
and shows the number, the threshold and the endpoint behind each finding.

- **Live dashboard:** https://newerasolanamaxi.github.io/solwatch/ (calls CoinGecko and Jupiter from your browser on every load)
- **Demo video:** [`docs/demo.mp4`](docs/demo.mp4), a 38-second screen capture of the live page, silent, recorded with `npm run video`
- **Signed-transaction proof:** [`docs/signed-tx.json`](docs/signed-tx.json), re-verify with `npm run verify`
- **Latest agent run:** [`docs/digest.json`](docs/digest.json), rewritten by the scheduled workflow
- Built for the Superteam Earn x CoinGecko **Long Tail** hackathon, **AI Agents** track.

## What it does

1. Reads market data for ten Solana tokens from CoinGecko and on-chain facts from Solana
   mainnet RPC and Jupiter's token API.
2. Scores each token with a fixed, readable policy (`docs/rules.js`): drawdown, weekly
   momentum, stablecoin peg, mint authority, freeze authority, holder concentration, pool
   depth, holders leaving.
3. Writes a short brief that names the rule that fired, the value it compared, and the
   endpoint that returned the value. Nothing is invented: a rule that has no data behind it
   stays silent rather than guessing.
4. Prepares an unsigned transfer for anything that crosses the act line. The user signs it in
   their own wallet. The agent holds no key and never sends.

### Policy

| Rule | Threshold | Points |
| --- | --- | --- |
| Stablecoin off peg | > 0.50% from $1.00 | 40 |
| Stablecoin peg drift | > 0.15% | 15 |
| 24h drawdown | <= -8% | 30 |
| 24h pullback | <= -4% | 15 |
| Week down hard | <= -15% over 7d | 20 |
| Week drifting down | <= -8% over 7d | 10 |
| Mint authority still live | authority present | 30 |
| Freeze authority still live | authority present | 12 |
| Concentrated holders | top 10 hold > 60% | 25 |
| Moderately concentrated | top 10 hold > 40% | 12 |
| Very thin pool depth | < $250,000 | 25 |
| Thin pool depth | < $1,000,000 | 12 |
| Holders leaving | 24h holder change < -1% | 10 |

Score is the sum, capped at 100. 50 or more is `act`, 25 or more is `watch`.

## Data sources, by exact call

| What | Call | Where it shows |
| --- | --- | --- |
| Price, 24h/7d/30d change, market cap, volume, 24h range, distance from ATH | `GET https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=...&price_change_percentage=1h,24h,7d,30d` | Price, 24h, 7d columns; drawdown and momentum rules |
| Pool liquidity, holder count, holder change | `GET https://lite-api.jup.ag/tokens/v2/search?query=<mint>` | Pool depth column, liquidity rule, holders-leaving rule |
| Mint authority, freeze authority, supply | `POST https://api.mainnet-beta.solana.com` `getAccountInfo` (jsonParsed) | Mint auth and Freeze auth columns |
| Top-10 holder share | `POST https://api.mainnet-beta.solana.com` `getTokenLargestAccounts` | Top 10 holders column, concentration rule |

The RPC reads run in `scripts/snapshot.mjs` and are written to `data/onchain.json` and
`docs/onchain.json` with their timestamp and slot. The browser reads that snapshot and calls
CoinGecko and Jupiter live.

## What runs on its own

`.github/workflows/watch.yml` runs every 15 minutes: it reads Solana mainnet, runs the agent,
writes `docs/digest.json` and commits the result. The dashboard footer shows the timestamp of
the on-chain snapshot it is displaying, so you can see how fresh the scheduled run is. If the
workflow has not run recently, that timestamp says so.

`data/onchain.json` carries the same information in the repository, and the last commit
touched by the workflow is visible in the commit list.

## The signed transaction

`scripts/sign-proof.mjs` prepares a 0.001 SOL transfer, has a throwaway keypair sign it, and
checks the signature twice: once with the Solana library that produced it, and once with
Node's own ed25519 implementation, which shares no code with the signer.

```
signer      FSAoqr5wv1EF6N3nWtHzwgU1WNKvWbqHpjjJUmPWDdKR
signature   4nVCdjCN6Nzd5P6JSytr5ZRYTsiP6iYesWPFvgDV9TQGt8BsskJPnx6fbDoHv2MvavVTK4dyUbvUN4UCxU7sWHma
message     150 bytes (a real devnet blockhash, a real SystemProgram transfer)
verified    solana library: true, node ed25519: true
broadcast   no
```

**It was not broadcast.** Solana's devnet faucet now requires a GitHub OAuth grant, the
public devnet RPC faucet is closed (`requestAirdrop` returns error 410), and this project does
not hold such a grant, so the signer never received devnet SOL to pay the fee. The message,
the blockhash and the signature are real, and anyone can check them without trusting this
README:

```
npm run verify
```

That script uses only `node:crypto` and the JSON in `docs/signed-tx.json`. It needs no Solana
library, no network and no key.

No user wallet and no user key is involved anywhere in this project. The keypair in the proof
is generated in memory for that run and never written to disk.

## Run it yourself

```
git clone https://github.com/newerasolanamaxi/solwatch
cd solwatch
npm install
npm run snapshot     # Solana mainnet: authority, supply, top-10 share -> data/onchain.json
npm run run          # the agent: scores the watchlist, writes data/last-run.json, prints the brief
npm test             # the policy's unit tests
npm run proof        # prepare, sign and verify a fresh transaction
npm run verify       # verify the published signature offline
npm start            # local server with the same dashboard
npm run video        # record docs/demo.mp4 against the published page
```

The published dashboard is static: open `docs/index.html` through any static server, or use
the GitHub Pages link above.

## What was tested, and what was not

Tested, and true of the build in this repository:

- `npm test`: 9 unit tests over the scoring policy and the movement reader, all passing.
- `npm run snapshot` against Solana mainnet: 10 of 10 watchlist mints read, including mint and
  freeze authority, supply and top-10 holder share (see the slot and timestamp in
  `data/onchain.json`).
- The dashboard in headless Chromium against a local static server: 10 rows rendered, 10 of 10
  tokens with on-chain facts, findings produced from the live CoinGecko response, and the
  signed-transaction card rendered from `docs/signed-tx.json`.
- `npm run verify`: the published signature verifies against the published message and signer
  using only `node:crypto`.

Not tested, and not claimed:

- The transaction was never broadcast, for the faucet reason above. No devnet explorer link is
  offered because there is no transaction on chain to look at.
- The scheduled workflow's history starts when it is first committed. Before that, the only
  runs are the ones recorded in `data/` and `docs/onchain.json`.
- CoinGecko's free endpoint and Jupiter's public endpoint rate-limit bursts. When Jupiter
  returns 429 the pool-depth and holders-leaving rules go quiet for that token instead of
  inventing a value; the authority and concentration rules still work, because those come
  from the RPC snapshot.
- No live alerting to Telegram or email. The digest is published, not pushed.

## License

MIT. See [LICENSE](LICENSE).
