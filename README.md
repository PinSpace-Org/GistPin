# GistPin

**Check a forwarded local alert before you act on it.**

"The bus stop has moved." "The market gate is closed." Messages like these keep getting forwarded long after they stop being true, and the wording changes along the way.

GistPin is a neighbourhood map where every update has an expiry and a public receipt on Stellar. Paste a message you were sent, and GistPin finds the pin it came from and tells you if it is current, expired, corrected by its author, or not the original wording.

**[Open the app](https://gistpin.vercel.app)** · [Check a message](https://gistpin.vercel.app/check) · [Map](https://gistpin.vercel.app/map) · [Contract on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCOVX5S3SYHVKUKM3NUXLH6COIYLV5BL3XD6HPFLLR4VLQEQGINJMDRV)

![A forwarded message compared with the original pin, with the changed word highlighted](docs/check.png)

## Try it in two minutes

No wallet or sign-up is needed for steps 1 to 3.

1. **Check a message.** Open [/check](https://gistpin.vercel.app/check) and select **An outdated alert**. It was real, but its author has since corrected it. Then select **An altered alert** to see the changed word highlighted.
2. **Look at the pin.** Open [pin #43](https://gistpin.vercel.app/map?pin=43). It shows both versions, each with its own Testnet transaction.
3. **Post your own.** Select **Drop a pin**, write some clearly made-up text and publish as a guest. It is confirmed on Testnet in a few seconds. Select **Share this pin**, then **Correct** it, and paste the shared text into /check. GistPin now says it is out of date.
4. **Optional, with a wallet.** Connect Freighter on Testnet to sign a pin, confirm or dispute someone else's, or tip its author 0.1 test XLM.

Please use public places and made-up text. Never enter a seed phrase. Test XLM has no monetary value.

![A corrected pin with its revision history and Stellar receipt](docs/pin.jpg)

## Who it is for

Commuters and residents who get local news through group chats. The person who receives a forward usually has no link, no author and no time to investigate. They do have the text, so that is all GistPin asks for. The person who posts can correct or close an update, and copies that are already circulating can be checked against the new version.

## Why Stellar

- **The app cannot quietly rewrite a post.** A fingerprint of the wording, place and category is stored in a Soroban contract, along with the time and expiry. Your browser recomputes it for each pin you open.
- **Corrections add to the record.** Each one is a new contract entry that includes the fingerprint of the version before it.
- **Signed actions belong to the user.** Wallet posts, confirmations, disputes and tips are signed in the wallet. The app never holds those keys.
- **Tips go straight to the author** as a native Stellar payment.

A match proves what was written and when. It does not prove the event happened or that the author was there.

## How it works

```mermaid
flowchart LR
  B[Browser<br/>Next.js map and message check] -->|post, look up| A[API<br/>Express]
  B -->|sign| W[Freighter wallet]
  A -->|post_gist, get_gist| C[GistRegistry<br/>Soroban contract]
  A -->|text, replies, activity| D[(PostgreSQL<br/>or local SQLite)]
```

| Part | Where |
|---|---|
| Stellar transactions and receipts | [`Backend/orbit/chain.cjs`](Backend/orbit/chain.cjs) |
| Finding the pin behind a message | [`Backend/orbit/lookup.cjs`](Backend/orbit/lookup.cjs) |
| Edits, corrections and resolutions | [`Backend/orbit/lifecycle.cjs`](Backend/orbit/lifecycle.cjs) |
| API and resending | [`Backend/orbit/index.cjs`](Backend/orbit/index.cjs) |
| Map and message check | [`Frontend/src/components`](Frontend/src/components) |
| Smart contract | [`contracts/src/lib.rs`](contracts/src/lib.rs) |

**Fingerprint.** SHA-256 of a JSON array. New posts use `["gistpin:v2",kind,cell,category,text]`. Revisions use `["gistpin:v3",root,previous,action,kind,cell,category,text]`. Older posts and signed responses use `["gistpin:v1",cell,category,text]`.

**Many people posting at once.** The contract numbers pins in sequence, and a Soroban transaction must declare the storage it will touch. When several posts reached the same ledger, only the first succeeded. GistPin now declares the next ten slots as well, so they can all succeed. Guest posts that still miss are rebuilt and sent again, up to five attempts.

**Location.** The default shares only the centre of a map cell. Sharing a precise spot needs explicit consent, because it stays public after the pin expires. If you don't allow location, the map opens on the latest active pin or on labelled samples. If you choose **Near me** and your device can't find a position, the map opens on the approximate area of your network connection. That area is not stored and is never used as your device location when you place a pin.

## Proof on Testnet

Contract: [`CCOVX5S3SYHVKUKM3NUXLH6COIYLV5BL3XD6HPFLLR4VLQEQGINJMDRV`](https://stellar.expert/explorer/testnet/contract/CCOVX5S3SYHVKUKM3NUXLH6COIYLV5BL3XD6HPFLLR4VLQEQGINJMDRV)

All of these are synthetic records made by the team.

| Action | Transaction |
|---|---|
| Demo pin | [#43](https://stellar.expert/explorer/testnet/tx/c59a7cbc8ef503595bccbd1257c20d13a24e21934334281f3aa3d74b9dc4d196) |
| Correction of #43 | [#45](https://stellar.expert/explorer/testnet/tx/242300c9b410e3221ff4f4088e03e4480f53d9b726739e1c1de3367cf1443b5e) |
| Three guest pins in ledger 6449064 | [#65](https://stellar.expert/explorer/testnet/tx/1641779675ee889bc92479cdddfce9f4c82a531c3e7b12507306f471ae29f6cb) · [#66](https://stellar.expert/explorer/testnet/tx/2a5609d9d86c7074db30f40d408c645ca9741ba7b3ede571786e7d8751a82db2) · [#67](https://stellar.expert/explorer/testnet/tx/f2bdee37e800e361e1c0fc466c53597cb72dcb36b040bb5237b0a7b22032a1c2) |
| Wallet-signed pin | [#10](https://stellar.expert/explorer/testnet/tx/94fbbe9e9407ee372865d396292da89d7b79a79cc041a926ffa5787c76a4adb9) |
| Signed confirmation of #8 | [#9](https://stellar.expert/explorer/testnet/tx/a4b074532f144641ca08f9668a2223628d4e85277f64f68b5fc56091be4dc634) |
| Signed dispute of #8 | [#11](https://stellar.expert/explorer/testnet/tx/98b97289ab8be4b0f7be0a07ed30c0cf4b8f9393f8cd2a822c334d7537cdcae1) |
| Tip to the author of #10 | [0.1 test XLM](https://stellar.expert/explorer/testnet/tx/46a6d73f74f9338abf2d11c174313ef3990b30b36f355c4a5ac762b75bebd026) |

After building, run `node Backend/orbit/evidence.cjs` to check these against the live contract without sending anything. Testnet can reset, and its RPC keeps only recent transactions.

## Built during Full Orbit

**New in December 2026:** the map and landing page, guest and wallet posting, receipts, message check, revisions, confirmations and disputes, tips, conversations, timeline, activity inbox, reporting and the hosted app. [See every change since the starting commit](https://github.com/PinSpace-Org/GistPin/compare/801289f682336791c64c394cebf3e703289fc4cb...main).

**Already existed:** the GistRegistry contract, deployed in August 2026, the geohash service, and the NestJS API, analytics and infrastructure folders. The hosted app does not use the original API beyond its geohash service.

## Run it yourself

You need Node 22 and internet access. There are no keys, environment variables or database to set up.

```sh
npm ci --prefix Backend
npm ci --prefix Frontend
npm run demo
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001). Guest posts are paid for by Testnet's Friendbot. Data is stored locally in SQLite. After the first build, use `npm run serve:demo`.

**Hosting.** Vercel serves the static frontend and `api/index.js`. Set `DATABASE_URL` to a dedicated PostgreSQL database. Tables are created on the first request. Set `GISTPIN_REVIEW_KEY` (32 characters or more) to use the report queue at /review. Never commit either value.

## Tests

```sh
npm --prefix Backend run test:orbit   # the demo API
npm --prefix Frontend test            # map and message check
npm --prefix Backend test -- --watchman=false   # the original API
npm --prefix Frontend run lint
npm --prefix Backend run lint:check
```

These also create public, synthetic Testnet records:

```sh
node Backend/orbit/live.cjs              # post, sign, confirm, dispute, tip
node Backend/orbit/lifecycle-live.cjs    # revise, resolve, report
node Backend/orbit/concurrency-live.cjs  # five posts at once
```

## Known limits

- GistPin runs on Testnet only. It has not had a security audit.
- It can only recognise messages that began as a GistPin pin. "No matching pin" does not mean a message is false.
- Text and replies are stored in the app's database. The contract holds the fingerprint, so checking a pin needs both.
- Hiding a reported pin removes it from the app. Its fingerprint stays on Testnet.
- Guest pins can only be corrected from the browser that posted them.
- A wallet can sign one pin per area per minute, which is a contract rule.

## Repository

```
Frontend/         Next.js web app
Backend/orbit/    API for the hosted demo
Backend/src/      Original NestJS API and indexer
contracts/        GistRegistry, in Rust
analytics/        Separate analytics dashboard
infrastructure/   Deployment and monitoring configuration
```

Contributions are welcome. Start with a [good first issue](https://github.com/PinSpace-Org/GistPin/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and open an issue before changing the API or contract.

[MIT licence](LICENSE)
