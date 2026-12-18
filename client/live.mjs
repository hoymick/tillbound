import { getAddress, getNetworkDetails, isAllowed, isConnected, requestAccess, signTransaction } from '@stellar/varial-sdk';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import {
  createClient, ephemeralSigner, explorer, friendlyError, jobIdBytes, networkPassphrase,
  randomJobId, sessionAgent, units,
} from './testnet.mjs';

const byId = (id) => document.getElementById(id);
const sessionFlag = 'tillbound:testnet:connected';
const paymentAmount = units(20);
const short = (address) => address.slice(0, 6) + '…' + address.slice(-5);
let wallet;
let agent;
let client;
let provider;
let sampleOwner;
let current;
let job;
let ledgerTime;
let expiresLocallyAt;
let busy = false;

function amountText(value) {
  if (value === null) return '—';
  const stroops = BigInt(value ?? 0);
  const whole = stroops / 10_000_000n;
  const fraction = (stroops % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '').padEnd(2, '0');
  return whole + '.' + fraction;
}

function notice(message, kind = 'info') {
  byId('notice').textContent = message;
  byId('notice').dataset.kind = kind;
  byId('notice').hidden = !message;
}

function accountLink(id, address) {
  byId(id).href = explorer + '/account/' + address;
  if (id !== 'provider') byId(id).textContent = short(address);
  byId(id).title = address;
}

function metadataKey(owner) {
  return 'tillbound:testnet:job:' + owner;
}

function save() {
  localStorage.setItem(metadataKey(wallet), JSON.stringify(current));
}

function record(kind, title, detail, amount, hash) {
  current.activity.unshift({ kind, title, detail, amount: String(amount), hash });
  save();
}

function renderActivity() {
  const items = current?.activity ?? [];
  byId('empty').hidden = items.length !== 0;
  byId('entries').replaceChildren(...items.map((item) => {
    const row = document.createElement('li');
    row.dataset.kind = item.kind;
    const summary = document.createElement('span');
    summary.textContent = item.title;
    const detail = document.createElement('small');
    detail.textContent = item.detail;
    summary.append(detail);
    if (item.hash && /^[a-f0-9]{64}$/i.test(item.hash)) {
      const link = document.createElement('a');
      link.href = explorer + '/tx/' + item.hash;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Transaction';
      summary.append(link);
    }
    const amount = document.createElement('b');
    amount.textContent = amountText(item.amount) + ' XLM';
    row.append(summary, amount);
    return row;
  }));
}

function render() {
  const expired = Boolean(job && !job.closed && Date.now() >= expiresLocallyAt);
  const state = !wallet ? 'disconnected' : current?.pending ? 'pending' : job?.closed
    ? 'closed' : expired ? 'expired' : job ? 'active' : 'ready';
  const labels = {
    disconnected: 'Connect wallet', pending: 'Confirmation pending', ready: 'Ready to fund',
    active: 'Active', expired: 'Expired', closed: 'Closed',
  };
  if (byId('status').dataset.state !== state) {
    byId('status').dataset.state = state;
    byId('status').textContent = labels[state];
  }
  byId('connect-panel').hidden = Boolean(wallet);
  byId('wallet-panel').hidden = !wallet;
  byId('create').hidden = Boolean(job || current?.pending);
  byId('actions').hidden = !job && !current?.pending;
  byId('reset').hidden = !job?.closed || Boolean(current?.pending);
  byId('recovery').hidden = Boolean(job && !job.closed || current?.pending);
  byId('job-reference').hidden = !current?.id;
  byId('current-id').value = current?.id ?? '';
  byId('window').textContent = job?.closed ? 'Ended' : expired ? 'Expired'
    : job ? new Date(Number(job.expires_at) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '15 minutes';
  const delegated = Boolean(job && agent && job.agent === agent.publicKey());
  const canPay = delegated && !expired && !job.closed && !current.pending;
  for (const id of ['pay', 'denied', 'over']) byId(id).disabled = busy || !canPay;
  byId('close').disabled = busy || !job || job.closed || Boolean(current?.pending);
  byId('refresh').disabled = busy;
  byId('fund').disabled = busy;
  byId('connect').disabled = busy;
  byId('disconnect').disabled = busy;
  byId('reset').disabled = busy;
  byId('load').querySelector('button').disabled = busy;

  const refund = current?.activity.find((item) => item.kind === 'refund');
  const returned = job?.closed ? (refund ? BigInt(refund.amount) : null) : 0n;
  const spent = !job ? 0n : job.closed && returned === null ? null : job.budget - job.remaining - returned;
  byId('remaining').textContent = amountText(job?.remaining);
  byId('funded').textContent = amountText(job?.budget);
  byId('spent').textContent = amountText(spent);
  byId('returned').textContent = amountText(returned);
  byId('progress').max = Number(job?.budget ?? 1n);
  byId('progress').value = Number(job?.remaining ?? 0n);
  renderActivity();
}

async function requireTestnetWallet() {
  const network = await getNetworkDetails();
  if (network.error || network.networkPassphrase !== networkPassphrase) {
    throw new Error('Switch Varial to Stellar Testnet and try again.');
  }
}

function walletSigner() {
  return {
    address: wallet,
    async sign(tx) {
      await requireTestnetWallet();
      const active = await getAddress();
      if (active.error || active.address !== wallet) throw new Error('Reconnect with the wallet that owns this job.');
      const { signedTxXdr, error } = await signTransaction(tx.toXDR(), { address: wallet, networkPassphrase });
      if (error || !signedTxXdr) throw new Error(error?.message || 'The transaction was not signed.');
      return signedTxXdr;
    },
  };
}

function onHash(kind, title, amount) {
  return (hash, validUntil) => {
    current.pending = { kind, title, amount: String(amount), hash, until: validUntil + 10 };
    save();
  };
}

function confirm(result) {
  const { kind, title, amount } = current.pending;
  current.pending = null;
  record(kind, title, 'Confirmed on Stellar testnet', result.returned ?? amount, result.hash);
}

async function refresh() {
  if (!current?.id) {
    job = null;
    return;
  }
  ledgerTime = await client.now();
  if (current.pending) {
    const pending = current.pending;
    const status = await client.transaction(pending.hash);
    if (status.status === 'SUCCESS') {
      confirm({ hash: pending.hash, returned: pending.kind === 'refund' ? status.returned : undefined });
    } else if (status.status === 'FAILED' || ledgerTime >= pending.until) {
      current.pending = null;
      record('rejected', 'Transaction did not settle', 'Stellar did not confirm this transaction.', pending.amount, pending.hash);
    }
  }
  job = await client.read(wallet, current.id);
  expiresLocallyAt = Date.now() + (Number(job?.expires_at ?? 0) - ledgerTime) * 1000;
}

async function run(action, pendingLabel) {
  if (busy) return;
  busy = true;
  render();
  notice(pendingLabel || '');
  try {
    await action();
  } catch (error) {
    notice(friendlyError(error), 'error');
  } finally {
    busy = false;
    render();
  }
}

async function connect(ask) {
  if (!(await isConnected()).isConnected) throw new Error('Install or unlock the Varial browser extension to connect.');
  await requireTestnetWallet();
  const result = await (ask ? requestAccess() : getAddress());
  if (result.error || !StrKey.isValidEd25519PublicKey(result.address)) {
    throw new Error(result.error?.message || 'The wallet did not return a Stellar address.');
  }
  const chosen = result.address;
  const keypair = sessionAgent(chosen);
  const saved = JSON.parse(localStorage.getItem(metadataKey(chosen)) ?? 'null');
  wallet = chosen;
  agent = keypair;
  current = saved;
  sessionStorage.setItem(sessionFlag, 'yes');
  accountLink('owner', wallet);
  accountLink('agent', agent.publicKey());
  await refresh();
  notice('');
}

async function pay(kind) {
  await refresh();
  if (!job || job.closed || job.agent !== agent.publicKey() || current.pending) {
    throw new Error('This job is unavailable to the session agent. Refresh the job or reclaim the balance.');
  }
  const signer = ephemeralSigner(agent);
  const sequence = job.payments + 1;
  const amount = kind === 'over' ? job.remaining + units(120) : paymentAmount;
  if (kind !== 'pay') {
    try {
      await client.previewPayment(signer, wallet, current.id, kind === 'over' ? provider : sampleOwner, amount, sequence);
    } catch (error) {
      if (!/Error\(Contract, #(8|9)\)/.test(error.message)) throw error;
      const detail = friendlyError(error);
      record('rejected', 'Payment rejected', detail, amount);
      notice(detail);
    }
    return;
  }
  const result = await client.pay(signer, wallet, current.id, provider, amount, sequence,
    onHash('paid', 'Sample provider paid', amount));
  confirm({ hash: result.hash });
  await refresh();
  notice('Payment confirmed.');
}

try {
  const response = await fetch('./testnet-evidence.json');
  if (!response.ok) throw new Error('The deployment configuration could not be loaded.');
  const evidence = await response.json();
  provider = evidence.provider;
  sampleOwner = evidence.owner;
  client = createClient(evidence.contract);
  accountLink('provider', provider);
  byId('contract-proof').href = explorer + '/contract/' + evidence.contract;
  if (sessionStorage.getItem(sessionFlag) && (await isAllowed()).isAllowed) {
    await run(() => connect(false), 'Loading your job from Stellar…');
  }
} catch (error) {
  notice(friendlyError(error), 'error');
}

byId('connect').addEventListener('click', () => run(async () => {
  if (!client) throw new Error('Reload this page to load the testnet configuration.');
  await connect(true);
}, 'Connecting to Varial…'));

byId('disconnect').addEventListener('click', () => {
  sessionStorage.removeItem(sessionFlag);
  wallet = agent = current = job = null;
  notice('Switch accounts in Varial and connect again.');
  render();
});

byId('create').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    if (current?.pending) throw new Error('Refresh the pending transaction before funding another job.');
    if (job) throw new Error('Close the current job before starting another one.');
    const budget = units(Math.round(byId('budget').valueAsNumber * 100));
    await client.fundAgent(agent);
    ledgerTime = await client.now();
    current ??= { id: randomJobId(), activity: [], pending: null };
    save();
    const result = await client.open(walletSigner(), current.id, agent.publicKey(), provider, budget,
      ledgerTime + 900, onHash('funded', 'Job funded', budget));
    confirm({ hash: result.hash });
    await refresh();
    notice('Job funded. The agent can now pay the approved provider.');
  }, 'Preparing the testnet agent and wallet transaction…');
});

byId('load').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    const id = byId('job-id').value.trim().toLowerCase();
    jobIdBytes(id);
    if (id === current?.id) {
      await refresh();
      if (!job) throw new Error('Your wallet has no job with this ID on testnet.');
    } else {
      const found = await client.read(wallet, id);
      if (!found) throw new Error('Your wallet has no job with this ID on testnet.');
      current = { id, activity: [], pending: null };
      save();
      await refresh();
    }
    notice(job.agent === agent.publicKey() || job.closed
      ? 'Job loaded from Stellar.' : 'Job loaded. The original agent is in another browser session. You can still reclaim the balance.');
  }, 'Looking up the job…');
});

for (const kind of ['pay', 'denied', 'over']) {
  byId(kind).addEventListener('click', () => run(() => pay(kind), kind === 'pay' ? 'Submitting the testnet payment…' : 'Simulating the payment on Stellar…'));
}

byId('close').addEventListener('click', () => run(async () => {
  await refresh();
  if (!job || job.closed || current.pending) throw new Error('Refresh the job before requesting a refund.');
  const result = await client.close(walletSigner(), current.id, onHash('refund', 'Job closed', job.remaining));
  confirm(result);
  await refresh();
  notice('The unused balance was returned to your wallet.');
}, 'Preparing the wallet refund transaction…'));

byId('refresh').addEventListener('click', () => run(async () => {
  await refresh();
  notice(current?.pending ? 'The transaction is still pending. Refresh again after Stellar confirms it.' : 'Job refreshed from Stellar.');
}, 'Checking Stellar testnet…'));

byId('reset').addEventListener('click', () => {
  current = job = null;
  localStorage.removeItem(metadataKey(wallet));
  notice('');
  render();
});

setInterval(() => {
  if (job && !job.closed && !busy && byId('status').dataset.state !== 'expired' && Date.now() >= expiresLocallyAt) render();
}, 1000);
render();
