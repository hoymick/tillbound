# Tillbound

Tillbound gives an AI agent a spending budget for one job. The owner funds the job, names an agent and approved payment recipients, and sets an expiration. The Soroban contract authorizes each payment and returns any unspent balance when the owner closes the job.

## Run the browser demo

Use Node.js 22 or later.

```sh
npm start
```

Open http://127.0.0.1:4173. Fund a 2.00 XLM job, buy the 0.20 XLM lookup, then try an unapproved provider and an over-budget payment. Close the job to reclaim 1.80 XLM. The browser demo uses simulated funds and sample supplier data.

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
- The frontend is a browser replay. The script performs the live testnet transactions. The first build uses XLM to avoid a separate test-asset onboarding flow.
- Wallet integration, a paid data provider, x402, and a live model are still pending. No mainnet deployment is included.

## Deploy the browser demo

Run `npx wrangler deploy` from the repository root after authenticating with Cloudflare. The Worker configuration serves the static demo and testnet proof from `public/`. No hosted API keys, wallet credentials, or server process are needed.
