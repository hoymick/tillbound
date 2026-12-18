import {
  Address, BASE_FEE, Contract, Keypair, Networks, StrKey, TransactionBuilder,
  nativeToScVal, rpc, scValToNative,
} from '@stellar/stellar-sdk';

export const networkPassphrase = Networks.TESTNET;
export const endpoint = 'https://soroban-testnet.stellar.org';
export const explorer = 'https://stellar.expert/explorer/testnet';
export const units = (cents) => BigInt(cents) * 100_000n;
const address = (value) => new Address(value).toScVal();
const integer = (value, type) => nativeToScVal(value, { type });
const contractErrors = {
  4: 'A job with this ID already exists.',
  5: 'No job with this ID was found for the connected wallet.',
  6: 'This job is closed.',
  7: 'This job has expired.',
  8: 'Stellar rejected the payment because the provider is outside the approved list.',
  9: 'Stellar rejected the payment because it exceeds the remaining budget.',
  11: 'The payment sequence changed. Refresh the job and try again.',
};

export function friendlyError(error) {
  const message = error?.message || 'The request could not be completed.';
  const code = message.match(/Error\(Contract, #(\d+)\)/)?.[1];
  if (code && contractErrors[code]) return contractErrors[code];
  if (message.startsWith('Account not found:')) {
    return 'This account needs testnet XLM. Fund it and wait for Stellar to record the balance.';
  }
  return message;
}

export function jobIdBytes(id) {
  if (!/^[a-f0-9]{64}$/i.test(id)) throw new Error('Enter a 64-character job ID.');
  return Uint8Array.from(id.match(/../g), (byte) => Number.parseInt(byte, 16));
}

export function randomJobId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function ephemeralSigner(keypair) {
  return {
    address: keypair.publicKey(),
    async sign(transaction) {
      transaction.sign(keypair);
      return transaction.toXDR();
    },
  };
}

export function createClient(contractAddress, server = new rpc.Server(endpoint, { timeout: 20_000 })) {
  const contract = new Contract(contractAddress);
  const jobArgs = (owner, id) => [address(owner), nativeToScVal(jobIdBytes(id), { type: 'bytes' })];

  async function build(source, operation) {
    const account = await server.getAccount(source);
    return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase })
      .addOperation(operation).setTimeout(120).build();
  }

  async function submit(signer, operation, onHash) {
    const tx = await server.prepareTransaction(await build(signer.address, operation));
    const expectedHash = tx.hash().toString('hex');
    const envelope = TransactionBuilder.fromXDR(await signer.sign(tx), networkPassphrase);
    if (envelope.hash().toString('hex') !== expectedHash) throw new Error('The wallet returned a different transaction.');
    onHash?.(expectedHash, Number(tx.timeBounds.maxTime));
    const response = await server.sendTransaction(envelope);
    if (!['PENDING', 'DUPLICATE', 'TRY_AGAIN_LATER'].includes(response.status)) {
      throw new Error('Stellar did not accept the transaction. Refresh the job before retrying.');
    }
    const result = await server.pollTransaction(expectedHash, { attempts: 18 });
    if (result.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
      throw new Error('Stellar has not confirmed the transaction yet. Check the receipt and refresh before retrying.');
    }
    if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new Error('The transaction failed on Stellar. Open its receipt for details.');
    }
    return { hash: expectedHash, returned: result.returnValue && scValToNative(result.returnValue) };
  }

  return {
    async transaction(hash) {
      const result = await server.getTransaction(hash);
      return { status: result.status, returned: result.returnValue && scValToNative(result.returnValue) };
    },

    async now() {
      const health = await server.getHealth();
      const time = Number(health.latestLedgerCloseTime);
      if (!Number.isSafeInteger(time) || time <= 0) throw new Error('Stellar did not return the current ledger time.');
      return time;
    },

    async read(owner, id) {
      const result = await server.simulateTransaction(await build(owner, contract.call('job', ...jobArgs(owner, id))));
      if (rpc.Api.isSimulationError(result)) {
        if (result.error.includes('Error(Contract, #5)')) return null;
        throw new Error(result.error);
      }
      if (!result.result) throw new Error('Stellar did not return this job.');
      return scValToNative(result.result.retval);
    },

    async open(signer, id, agent, provider, budget, expires, onHash) {
      return submit(signer, contract.call('open', ...jobArgs(signer.address, id), address(agent),
        nativeToScVal([address(provider)]), integer(budget, 'i128'), integer(expires, 'u64')), onHash);
    },

    async pay(signer, owner, id, provider, amount, sequence, onHash) {
      return submit(signer, contract.call('pay', ...jobArgs(owner, id), address(provider),
        integer(amount, 'i128'), integer(sequence, 'u32')), onHash);
    },

    async previewPayment(signer, owner, id, recipient, amount, sequence) {
      const operation = contract.call('pay', ...jobArgs(owner, id), address(recipient),
        integer(amount, 'i128'), integer(sequence, 'u32'));
      const result = await server.simulateTransaction(await build(signer.address, operation));
      if (rpc.Api.isSimulationError(result)) throw new Error(result.error);
      throw new Error('Stellar accepted the preview. No transaction was sent.');
    },

    async close(signer, id, onHash) {
      return submit(signer, contract.call('close', ...jobArgs(signer.address, id)), onHash);
    },

    async fundAgent(keypair) {
      try {
        await server.getAccount(keypair.publicKey());
        return;
      } catch (error) {
        if (!error.message.startsWith('Account not found:')) throw error;
      }
      const response = await fetch('https://friendbot.stellar.org/?addr=' + keypair.publicKey(), {
        signal: AbortSignal.timeout(35_000),
      });
      if (!response.ok || !(await response.json()).successful) {
        throw new Error('Friendbot did not fund the testnet agent. Try again in a moment.');
      }
      for (let count = 0; count < 8; count++) {
        try {
          await server.getAccount(keypair.publicKey());
          return;
        } catch (error) {
          if (!error.message.startsWith('Account not found:')) throw error;
          await new Promise((resolve) => setTimeout(resolve, 2500));
        }
      }
      throw new Error('Friendbot funded the agent. Stellar is still indexing it. Try again shortly.');
    },
  };
}

export function sessionAgent(owner, storage = sessionStorage) {
  if (!StrKey.isValidEd25519PublicKey(owner)) throw new Error('The wallet returned an invalid Stellar address.');
  const key = 'tillbound:testnet:agent:' + owner;
  const saved = storage.getItem(key);
  if (saved) return Keypair.fromSecret(saved);
  const agent = Keypair.random();
  storage.setItem(key, agent.secret());
  return agent;
}
