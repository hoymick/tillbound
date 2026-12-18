import { newJob, attempt, close } from './job.mjs';

const byId = (id) => document.getElementById(id);
const format = (amount) => (amount / 100).toFixed(2);
const provider = 'Supplier Registry';
let job;

function render() {
  byId('status').textContent = job?.closed ? 'Closed' : job ? 'Active' : 'Ready';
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
});
byId('pay').addEventListener('click', () => pay(provider, 20));
byId('denied').addEventListener('click', () => pay('Unknown Market', 20));
byId('over').addEventListener('click', () => pay(provider, job.remaining + 120));
byId('close').addEventListener('click', () => {
  close(job);
  record('Job closed', 'Unused balance returned to the owner', format(job.refund) + ' XLM', 'refund');
  render();
});
byId('reset').addEventListener('click', () => {
  job = undefined;
  byId('entries').replaceChildren();
  byId('empty').hidden = false;
  render();
  byId('budget').focus();
});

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
  }
} catch {
  // The interactive demo is available offline.
}
