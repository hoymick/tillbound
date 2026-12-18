# Tillbound

Tillbound gives an AI agent a spending budget for one job. The owner funds the job, names an agent and approved payment recipients, and sets an expiration. The Soroban contract authorizes each payment and returns any unspent balance when the owner closes the job.

## Run the browser demo

Use Node.js 22 or later and run `npm ci`.

```sh
npm start
```

Open http://127.0.0.1:4173. Fund a 2.00 XLM job, buy the 0.20 XLM lookup, then try an unapproved provider and an over-budget payment. Close the job to reclaim 1.80 XLM. The browser demo uses simulated funds and sample supplier data.

## Use the live testnet workspace

Open **Live testnet** in the sidebar. Connect a Varial (formerly Freighter) wallet on Testnet with testnet XLM. Fund a job, approve the transaction in your wallet, then pay the sample provider with the agent. The rejection buttons use Stellar RPC simulation. Close the job and approve the refund in your wallet.

Tillbound creates a separate Testnet agent when the wallet connects. Friendbot funds the agent for fees, and its key stays in browser session storage. The owner signs through Varial. Save your job ID if you want to load and reclaim the balance from a different browser session. The job ID alone gives no spending authority.

## Verify on Stellar testnet

Install Rust with the `wasm32v1-none` target, then run:

```sh
npm ci
rustup target add wasm32v1-none
cargo build --locked --manifest-path contract/Cargo.toml --release --target wasm32v1-none
npm run testnet
```

The testnet script uses ephemeral Friendbot-funded accounts and the testnet XLM Stellar Asset Contract. It uploads and deploys Tillbound, funds a job, pays the provider, and refunds the owner. It checks unauthorized-provider, duplicate-sequence, and over-budget requests through RPC simulation, which produces contract errors without transaction hashes. Successful transactions and public addresses are saved to `public/testnet-evidence.json` and displayed in the browser demo. The replay needs network access, but no wallet, API key, or real funds.

## Checks

```sh
npm test
cargo test --locked --manifest-path contract/Cargo.toml
```

## Current scope

- The contract supports separate owner and agent addresses, up to eight approved recipients, job budgets and expiration, ordered payment sequence numbers, and owner-only closure. The constructor fixes the settlement asset for the deployment.
- The simulation uses sample funds. The live testnet workspace uses Varial to sign funding and refunds and a separate browser-session agent to sign payments. Both use XLM.
- The payment recipient is a sample provider. The live workspace sends actual testnet transactions. Paid data delivery, x402, and a live model are pending.

## Deploy the browser demo

Run `npx wrangler deploy` from the repository root after authenticating with Cloudflare. Wrangler bundles the wallet client and serves the site from `dist/`. The browser connects directly to Stellar testnet. The Worker needs no hosted wallet credentials or API keys.
