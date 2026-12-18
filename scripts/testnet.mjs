import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import {
  Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder,
  nativeToScVal, rpc, scValToNative,
} from '@stellar/stellar-sdk';

const endpoint = 'https://soroban-testnet.stellar.org';
const networkPassphrase = Networks.TESTNET;
const server = new rpc.Server(endpoint, { timeout: 30_000 });
const address = (key) => new Address(key.publicKey()).toScVal();
const integer = (value, type) => nativeToScVal(value, { type });
const units = (amount) => BigInt(amount) * 100_000n;
const file = new URL('../public/testnet-evidence.json', import.meta.url);

async function loadAccount(key) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await server.getAccount(key);
    } catch (error) {
      if (!error.message.startsWith('Account not found:') || attempt >= 8) throw error;
      await wait(2500);
    }
  }
}

async function prepare(signer, operation) {
  const account = await loadAccount(signer.publicKey());
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase })
    .addOperation(operation).setTimeout(90).build();
}

async function submit(signer, operation) {
  const transaction = await server.prepareTransaction(await prepare(signer, operation));
  transaction.sign(signer);
  const { status, hash, errorResult } = await server.sendTransaction(transaction);
  if (status !== 'PENDING' && status !== 'DUPLICATE') {
    throw new Error(`Submission ${status}: ${errorResult?.toXDR('base64') ?? hash}`);
  }
  const result = await server.pollTransaction(hash, { attempts: 25 });
  assert.equal(result.status, rpc.Api.GetTransactionStatus.SUCCESS, hash);
  return { hash, ledger: result.ledger, value: result.returnValue };
}

async function expectRejection(signer, operation, code) {
  const result = await server.simulateTransaction(await prepare(signer, operation));
  assert(rpc.Api.isSimulationError(result), `Expected contract error #${code}`);
  assert.match(result.error, new RegExp(`Error\\(Contract, #${code}\\)`));
  return { contractError: code, latestLedger: result.latestLedger };
}

async function main() {
  const wasm = await readFile(new URL('../contract/target/wasm32v1-none/release/tillbound.wasm', import.meta.url));
  const owner = Keypair.random();
  const agent = Keypair.random();
  const provider = Keypair.random();
  const outsider = Keypair.random();
  for (const key of [owner, agent, provider]) {
    const response = await fetch('https://friendbot.stellar.org/?addr=' + key.publicKey(), {
      signal: AbortSignal.timeout(35_000),
    });
    if (!response.ok) throw new Error('Friendbot funding failed: HTTP ' + response.status);
    const funding = await response.json();
    assert.equal(funding.successful, true, 'Friendbot transfer did not succeed');
  }
  console.log('Funded testnet owner, agent, and provider with Friendbot.');

  const asset = Asset.native().contractId(networkPassphrase);
  const uploaded = await submit(owner, Operation.uploadContractWasm({ wasm }));
  const deployment = await submit(owner, Operation.createCustomContract({
    address: new Address(owner.publicKey()),
    wasmHash: scValToNative(uploaded.value),
    constructorArgs: [new Address(asset).toScVal()],
  }));
  const contract = new Contract(Address.fromScVal(deployment.value).toString());
  const id = nativeToScVal(randomBytes(32), { type: 'bytes' });
  const health = await server.getHealth();
  const expires = BigInt(health.latestLedgerCloseTime ?? Math.floor(Date.now() / 1000)) + 900n;
  const open = await submit(owner, contract.call('open',
    address(owner), id, address(agent), nativeToScVal([address(provider)]),
    integer(units(200), 'i128'), integer(expires, 'u64')));
  const pay = (recipient, amount, sequence) => contract.call('pay',
    address(owner), id, address(recipient), integer(units(amount), 'i128'), integer(sequence, 'u32'));

  const deniedProvider = await expectRejection(agent, pay(outsider, 20, 1), 8);
  const paid = await submit(agent, pay(provider, 20, 1));
  const replay = await expectRejection(agent, pay(provider, 20, 1), 11);
  const overBudget = await expectRejection(agent, pay(provider, 300, 2), 9);
  const refund = await submit(owner, contract.call('close', address(owner), id));
  assert.equal(scValToNative(refund.value), units(180));

  const proof = {
    network: 'Stellar testnet',
    asset: 'XLM',
    contract: contract.contractId(),
    owner: owner.publicKey(),
    agent: agent.publicKey(),
    provider: provider.publicKey(),
    jobId: Buffer.from(scValToNative(id)).toString('hex'),
    expiresAt: Number(expires),
    upload: { hash: uploaded.hash, ledger: uploaded.ledger },
    deploy: { hash: deployment.hash, ledger: deployment.ledger },
    open: { hash: open.hash, ledger: open.ledger, amount: '2.00' },
    pay: { hash: paid.hash, ledger: paid.ledger, amount: '0.20' },
    rejected: { deniedProvider, replay, overBudget },
    refund: { hash: refund.hash, ledger: refund.ledger, amount: '1.80' },
  };
  await mkdir(new URL('../public/', import.meta.url), { recursive: true });
  await writeFile(file, JSON.stringify(proof, null, 2) + '\n');
  console.log(proof);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
