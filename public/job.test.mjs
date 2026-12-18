import assert from 'node:assert/strict';
import test from 'node:test';
import { newJob, attempt, close } from './job.mjs';

test('only approved, active, funded payments reduce the budget', () => {
  const job = newJob(200, 0);
  assert.match(attempt(job, 'Unapproved shop', 20, 1), /approved list/);
  assert.equal(attempt(job, 'Supplier Registry', 20, 1), null);
  assert.match(attempt(job, 'Supplier Registry', 300, 2), /exceeds/);
  assert.match(attempt(job, 'Supplier Registry', 20, 900_000), /expired/);
  close(job);
  close(job);
  assert.equal(job.refund, 180);
  assert.equal(job.spent, 20);
  assert.equal(job.remaining, 0);
});
