export function newJob(budget, now = Date.now()) {
  if (!Number.isSafeInteger(budget) || budget < 20 || budget > 100_000) {
    throw new RangeError('Use a budget between 0.20 and 1,000.00 XLM.');
  }
  return { budget, remaining: budget, spent: 0, refund: 0, expires: now + 900_000, closed: false };
}

export function attempt(job, provider, amount, now = Date.now()) {
  if (job.closed) return 'Job closed';
  if (now >= job.expires) return 'Job expired';
  if (provider !== 'Supplier Registry') return 'Provider is outside your approved list';
  if (!Number.isSafeInteger(amount) || amount <= 0) return 'Invalid payment amount';
  if (amount > job.remaining) return 'Payment exceeds the remaining budget';
  job.remaining -= amount;
  job.spent += amount;
  return null;
}

export function close(job) {
  if (job.closed) return;
  job.refund = job.remaining;
  job.remaining = 0;
  job.closed = true;
}
