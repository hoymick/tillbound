import assert from 'node:assert/strict';
import test from 'node:test';
import { Keypair } from '@stellar/stellar-sdk';
import { friendlyError, jobIdBytes, randomJobId, sessionAgent, units } from './testnet.mjs';

test('retains a delegated agent across reloads and scopes it to the owner', () => {
  const values = new Map();
  const store = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  const owner = Keypair.random().publicKey();
  const agent = sessionAgent(owner, store);
  assert.equal(sessionAgent(owner, store).publicKey(), agent.publicKey());
  assert.notEqual(sessionAgent(Keypair.random().publicKey(), store).publicKey(), agent.publicKey());
});

test('validates job IDs and preserves Stellar amount precision', () => {
  const id = randomJobId();
  assert.equal(Buffer.from(jobIdBytes(id)).toString('hex'), id);
  assert.throws(() => jobIdBytes(id.slice(2)), /64-character/);
  assert.equal(units(20), 2_000_000n);
  assert.match(friendlyError(new Error('HostError: Error(Contract, #9)')), /remaining budget/);
});
