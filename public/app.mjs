import { newJob, attempt, close } from './job.mjs';

const byId = (id) => document.getElementById(id);
const format = (amount) => (amount / 100).toFixed(2);
const provider = 'Supplier Registry';
let job;

function updateClock() {
  const open = Boolean(job && !job.closed);
  const seconds = open ? Math.max(0, Math.ceil((job.expires - Date.now()) / 1000)) : 0;
  const state = job?.closed ? 'closed' : open ? (seconds > 0 ? 'active' : 'expired') : 'ready';
  const status = byId('status');
  const labels = { ready: 'Ready to fund', active: 'Active', expired: 'Expired', closed: 'Closed' };
  if (status.dataset.state !== state) {
    status.dataset.state = state;
    status.textContent = labels[state];
  }
  byId('window-label').textContent = open ? 'Time remaining' : 'Access window';
  byId('access-window').textContent = open
    ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    : job?.closed ? 'Ended' : '15 minutes';
  for (const id of ['pay', 'denied', 'over']) byId(id).disabled = open && seconds === 0;
}

function render() {
  updateClock();
  byId('create').hidden = Boolean(job);
  byId('actions').hidden = !job || job.closed;
  byId('reset').hidden = !job?.closed;
  byId('remaining').textContent = format(job?.remaining ?? 0);
  byId('funded').textContent = format(job?.budget ?? 0);
  byId('spent').textContent = format(job?.spent ?? 0);
  byId('returned').textContent = format(job?.refund ?? 0);
  byId('progress').max = job?.budget ?? 1;
  byId('progress').value = job?.remaining ?? 0;
}

function record(title, detail, value, kind) {
  const line = document.createElement('li');
  line.dataset.kind = kind;
  const content = document.createElement('span');
  const note = document.createElement('small');
  const amount = document.createElement('b');
  content.textContent = title;
  note.textContent = detail;
  amount.textContent = value;
  content.append(note);
  line.append(content, amount);
  byId('entries').prepend(line);
  byId('empty').hidden = true;
}

function pay(merchant, amount) {
  const error = attempt(job, merchant, amount);
  if (error) {
    record('Payment rejected', error, format(amount) + ' XLM', 'rejected');
  } else {
    record('Supplier lookup purchased', merchant + ' · sample wholesale quote: $8.40 per unit', '−' + format(amount) + ' XLM', 'paid');
  }
  render();
}

byId('create').addEventListener('submit', (event) => {
  event.preventDefault();
  job = newJob(Math.round(byId('budget').valueAsNumber * 100));
  record('Job funded', 'Spending access ends in 15 minutes', '+' + format(job.budget) + ' XLM', 'funded');
  render();
  byId('pay').focus();
});
byId('pay').addEventListener('click', () => pay(provider, 20));
byId('denied').addEventListener('click', () => pay('Unknown Market', 20));
byId('over').addEventListener('click', () => pay(provider, job.remaining + 120));
byId('close').addEventListener('click', () => {
  close(job);
  record('Job closed', 'Unused balance returned to the owner', format(job.refund) + ' XLM', 'refund');
  render();
  byId('reset').focus();
});
byId('reset').addEventListener('click', () => {
  job = undefined;
  byId('entries').replaceChildren();
  byId('empty').hidden = false;
  render();
  byId('budget').focus();
});

setInterval(() => { if (job && !job.closed) updateClock(); }, 1000);

try {
  const response = await fetch('./testnet-evidence.json');
  if (response.ok) {
    const evidence = await response.json();
    for (const [label, path] of [
      ['Contract', 'contract/' + evidence.contract], ['Funding', 'tx/' + evidence.open.hash],
      ['Payment', 'tx/' + evidence.pay.hash], ['Refund', 'tx/' + evidence.refund.hash],
    ]) {
      const link = document.createElement('a');
      link.textContent = label;
      link.href = 'https://stellar.expert/explorer/testnet/' + path;
      link.target = '_blank';
      link.rel = 'noopener';
      byId('proof-links').append(link);
    }
    byId('proof').hidden = false;
    byId('proof-nav').hidden = false;
  }
} catch {
  // The interactive demo is available offline.
}
