# GistPin · Is that update still current?

GistPin is a neighborhood map for commuters and residents. A forwarded message can outlive a bus diversion or lose a crucial word. Open a pin, check when its report expires and compare the wording against a public Stellar Testnet record. A match shows that the text corresponds to the recorded digest. It does not establish truth or physical presence.

## Hosted Testnet demo

[Open GistPin](https://gistpin.vercel.app) · [Map](https://gistpin.vercel.app/map) · [Sample receipt](https://gistpin.vercel.app/map?pin=7)

Vercel serves the static frontend and routes /api requests to api/index.js. Set DATABASE_URL only in the server environment, using a dedicated PostgreSQL database. The first request creates tables for posts, replies, short-lived wallet drafts and request limits. The local SQLite database is excluded from deployment. The two indexes are separate, so local guest posts and browser history do not transfer to the public site.

The hosted app is a hackathon demo. Use only disposable Testnet accounts and public example locations. On a fresh deployment check /api/posts and /api/check/7 before running the opt-in integration test. Set GISTPIN_TEST_URL to the deployed HTTPS vercel.app origin to run the test against the shared index. This writes public synthetic posts and replies.

## How to run

Use Node 22.19.0 and npm. The demo uses built-in SQLite, which can emit an experimental warning. Install the two locked dependency trees once from the repository root.

```sh
npm ci --prefix Backend
npm ci --prefix Frontend
```

Build and launch with one command.

```sh
npm run demo
```

Open [GistPin](http://127.0.0.1:3001). No environment variables, private keys, Docker or database setup are required. Internet access is required for OpenStreetMap tiles and live Stellar RPC. Guest writes use Friendbot. After building, restart with `npm run serve:demo`. Default binding is loopback only. To use separate isolated copies, stop the first server before starting another on the same port.

## Try it in two minutes

1. [Open the December 25 browser receipt](http://127.0.0.1:3001/?pin=7) or select **Check a real Testnet receipt** from the sample feed. Wait for the network check. The pin had a 15-minute lifetime. An expired record remains useful for comparison.
2. Under **Check a forwarded copy**, paste `GistPin browser test • sample community notice, no real event.` and compare. Change one word and try again. Whitespace and punctuation matter.
3. Return to the feed. The [map](http://127.0.0.1:3001/map) requests your device location. The blue dot shows the device estimate. Only select My location if you intend to publish it. If unavailable, choose a city or zoom in manually. Explore samples shows nearby examples when location is available and Lagos samples otherwise. Pan the map, filter by distance or category, or use location with permission. On a phone, switch between the feed and map.
4. **Drop a pin** at a public place. Use clearly synthetic text. Choose a lifetime and **Publish on Testnet** as a guest. Wait for the transaction link. Reopen the link to the pin in another tab on the same server. If a receipt is pending, check it before posting again.
5. Optional signed actions require a funded Testnet G-account in a compatible Freighter or Varial extension. Connect, enable wallet signing and approve in the wallet. Another wallet can confirm or dispute the pin, or tip a signed author 0.1 test XLM. Review all wallet details. Never enter a seed phrase. Test tokens have no monetary value.

The optional `node Backend/orbit/placement-live.cjs` test writes a synthetic ocean point to Testnet. [Pin 13](https://stellar.expert/explorer/testnet/tx/dd9dfc7238d87dc0d0223a2e1b3229f2d8e6e5a6cd7e20171ca2f0aed721bf89) measured approximately 8 cm of encoding error. This does not measure GPS accuracy.

## Pin lifetime and conversations

Choose **Local update** for a current observation or **Ask nearby** for a recommendation. The active map supports 15 minutes, 1 hour, 6 hours, 24 hours, 3 days and 7 days. Longer durations were simulated against the existing Testnet contract. Use a short lifetime for fast-changing situations.

Open a marker for the conversation. An update accepts replies during its active lifetime and keeps the existing signed confirmation and dispute actions. A question accepts answers for seven days from posting, even when its map lifetime is shorter. Older pins containing a question mark are displayed as questions without changing their original receipts. Public guest replies are stored on this server in SQLite, separate from the Stellar record. They are unverified, and this local demo does not provide production moderation. Receipt #7 is a bundled read-only example.

**My timeline** shows active and expired pins in chronological order, newest first. New guest posts are tracked by the last 250 post IDs stored in this browser. Clearing browser storage removes those references. Connect a wallet to include its signed posts on this index. **Save pin** adds any available pin to Saved, including guest posts made before timeline tracking. This is a local bookmark, not proof of authorship. Expiry does not delete a post, its conversation or its public location.

## Independent evidence

The existing [GistRegistry deployment](https://stellar.expert/explorer/testnet/contract/CCOVX5S3SYHVKUKM3NUXLH6COIYLV5BL3XD6HPFLLR4VLQEQGINJMDRV) dates from August 2026. The following synthetic transactions are from the December 25 integration work.

| Action | Stellar Testnet receipt |
|---|---|
| Browser guest post | [#7](https://stellar.expert/explorer/testnet/tx/1705be3283c6dc4773fd825247381414877f6df719d86eae935ae7f5760befd9) |
| Guest post used in integration test | [#8](https://stellar.expert/explorer/testnet/tx/7ce249667f2ed7831dc0af4fe7e78199a01b653440e4c2975f64d47c95a13eda) |
| Signed confirmation of #8 | [#9](https://stellar.expert/explorer/testnet/tx/a4b074532f144641ca08f9668a2223628d4e85277f64f68b5fc56091be4dc634) |
| Wallet-key signed post | [#10](https://stellar.expert/explorer/testnet/tx/94fbbe9e9407ee372865d396292da89d7b79a79cc041a926ffa5787c76a4adb9) |
| Tip to author of #10 | [0.1 test XLM](https://stellar.expert/explorer/testnet/tx/46a6d73f74f9338abf2d11c174313ef3990b30b36f355c4a5ac762b75bebd026) |
| Signed dispute of #8 | [#11](https://stellar.expert/explorer/testnet/tx/98b97289ab8be4b0f7be0a07ed30c0cf4b8f9393f8cd2a822c334d7537cdcae1) |

After building, run `node Backend/orbit/evidence.cjs` to check content, transaction results and the tip without sending anything. RPC transaction history is limited and Testnet can reset. The script reports missing history separately from a verified result. The browser receipt is a saved copy checked against the live registry on opening. The sample feed is fictional and never counts toward live results.

## How this edition works

- The Next.js static export is served by [the demo API](Backend/orbit/index.cjs). The server reuses the existing geohash service and keeps a local SQLite index in `Backend/.orbit.sqlite`. The index stores text, network references and status. Only this instance's posts are indexed. A shared link requires access to the same instance. Only receipt 7 is bundled for fresh checkouts.
- Approximate placement is the default. The browser calculates the center of a six-character geohash before submission. The offset varies by position and latitude. It does not guarantee any minimum privacy distance. **My location** uses a fresh device estimate, including its reported uncertainty. **Pick on map** allows tapping and dragging. Both precise modes use an eleven-character geohash and require explicit confirmation. These positions are public and recoverable after expiry. Preview the marker before signing. External tile requests reveal the viewed area. Never publish sensitive locations, names or secrets. Guest mode uses a temporary server signer with no author field. Wallet signatures are public.
- [Stellar code](Backend/orbit/chain.cjs) calls post_gist, waits for the transaction, then simulates get_gist. The digest is SHA-256 over the UTF-8 JSON array `["gistpin:v2",kind,cell,category,text]` for new typed posts, and `["gistpin:v1",cell,category,text]` for legacy records and signed responses. The browser recomputes it using Web Crypto. The server checks author, lifetime, cell, ID and digest. Text stays in the local index. Expiry hides a pin from active results and does not erase history.
- Confirm and Dispute are signed registry posts referencing a parent ID and hash. The API counts the latest unexpired response per address and rejects that parent's signed author. These are application rules. A wallet does not establish identity or proximity. Testnet tips are separate native payments. A response is not the contract moderation operation.
- Full Orbit additions include the new UI, signed and guest submission path, receipts, copy checks, signed responses, tipping and verification tools. [Starting checkout](https://github.com/PinSpace-Org/GistPin/tree/801289f682336791c64c394cebf3e703289fc4cb) predates this work. The existing Rust registry, geohash service and original API are prior work.

## Checks and limitations

```sh
npm --prefix Frontend run lint
npm --prefix Backend run lint:check
npm --prefix Backend test -- --watchman=false --runInBand
node --test Backend/orbit/*.test.cjs
node Backend/scripts/check-testnet.cjs
```

For an opt-in live integration test run `node Backend/orbit/live.cjs`. It creates faucet-funded disposable Testnet accounts, two synthetic pins, a confirmation, a dispute and a 0.1 test-XLM payment. It does not access a personal wallet. Extension approval itself still needs a human test. A failed faucet or RPC call can prevent posting. The local server uses SQLite and binds to loopback. Before wider use, review authentication, abuse controls and dependency updates.

The original NestJS/PostGIS/IPFS API is separate from the demo. Its new posts use a seven-character cell center and omit precise coordinates from IPFS. Its Rust report_gist expects two arguments while the August deployment accepts one. That operation is excluded here. Rust and Docker integration checks were not run. Existing metadata and prior posts are unchanged.

## Repository layout

```
GistPin/
├── Frontend/         # Next.js 15 + React 19 web client (map UI)
├── Backend/          # NestJS API + Soroban indexer + PostGIS
├── contracts/        # Soroban (Rust) smart contracts — GistRegistry
├── analytics/        # Standalone analytics dashboard (separate app)
├── infrastructure/   # Kubernetes, Terraform, CI, monitoring (DevOps)
└── docker-compose.yml
```

Each core module has its own README with deeper detail:
- [`Frontend/README.md`](Frontend/README.md)
- [`Backend/README.md`](Backend/README.md)
- [`contracts/README.md`](contracts/README.md)

---

## Contributing

Contributions are welcome. A good place to start is the [`good first issue`](https://github.com/PinSpace-Org/GistPin/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) label.

- Discuss interface/API/contract changes in an issue before implementation.
- Keep controllers thin and business logic in services (backend).
- New behavior should ship with test coverage.

---

## License

[MIT](LICENSE)

## Current work in progress

The next release adds linked Stellar Testnet receipts for edits, corrections and resolutions. Each revision keeps the original pin URL, prior wording and its own transaction reference. New guest pins use a private key stored in the publishing browser for author actions. Older guest pins cannot be edited. Wallet posts require the matching wallet signature.

The activity inbox polls replies, confirmations, disputes and confirmed Testnet tips for pins saved in the browser or belonging to a connected wallet. Reported pins enter a reviewer queue at /review. A reviewer key is stored only in the Vercel server environment and must never be committed. Hiding a pin removes it from the app while its on-chain record remains public.

The opt-in /study page collects anonymous answers to a hypothetical wayfinding scenario. No user research results are claimed until people participate. These additions are currently local and are not part of the live deployment until a new deployment is completed.
