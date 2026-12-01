import { DatabaseSync } from 'node:sqlite';
import { closeSync, openSync, lstatSync } from 'node:fs';
import { isAbsolute } from 'node:path';

export const MAX_MODEL_ATTEMPTS = 10_000;
const budgets = new WeakSet();

export function assertPrivateScope(scope) {
  if (typeof scope !== 'string' || !/^private-[a-zA-Z0-9_-]{1,100}$/.test(scope)) {
    throw new Error('An explicit private campaign scope is required');
  }
}

export function assertModelBudget(budget, scope) {
  assertPrivateScope(scope);
  if (!budgets.has(budget) || budget.snapshot().scope !== scope) {
    throw new Error('Private scope must match the persistent model budget');
  }
}

/** The caller must keep this file and its directory outside the test process sandbox.
 * One ledger is one campaign for its entire lifetime; deleting it resets the budget.
 * Reservations are durable before forwarding, and are deliberately never refunded.
 */
export function openModelBudget({ ledgerPath, scope, limit = MAX_MODEL_ATTEMPTS } = {}) {
  assertPrivateScope(scope);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid model attempt limit');
  if (typeof ledgerPath !== 'string' || !isAbsolute(ledgerPath)) throw new Error('Absolute ledger path required');
  try { closeSync(openSync(ledgerPath, 'wx', 0o600)); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(ledgerPath).isFile()) throw new Error('Ledger must be a regular file');
  const db = new DatabaseSync(ledgerPath);
  try {
    db.exec(`PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS model_budget (
        id INTEGER PRIMARY KEY CHECK(id=1), scope TEXT NOT NULL,
        cap INTEGER NOT NULL CHECK(cap BETWEEN 1 AND 10000),
        used INTEGER NOT NULL CHECK(used BETWEEN 0 AND 10000)
      ); BEGIN IMMEDIATE;`);
    db.prepare('INSERT OR IGNORE INTO model_budget(id,scope,cap,used) VALUES(1,?,?,0)')
      .run(scope, Math.min(limit, MAX_MODEL_ATTEMPTS));
    if (db.prepare('SELECT scope FROM model_budget WHERE id=1').get().scope !== scope) {
      throw new Error('Ledger belongs to a different private scope');
    }
    db.prepare('UPDATE model_budget SET cap=MIN(cap,?) WHERE id=1').run(Math.min(limit, MAX_MODEL_ATTEMPTS));
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* No transaction may have started. */ }
    db.close();
    throw error;
  }
  const snapshot = db.prepare('SELECT scope,cap AS "limit",used FROM model_budget WHERE id=1');
  const reserve = db.prepare('UPDATE model_budget SET used=used+1 WHERE id=1 AND used<cap AND used<10000 RETURNING used');
  let closed = false;
  const budget = Object.freeze({
    snapshot() { return { ...snapshot.get() }; },
    reserve() {
      // A single autocommit statement serializes independent processes and commits
      // before this method returns. A crash afterwards consumes the reservation.
      const row = reserve.get();
      return row ? { accepted: true, attempt: row.used } : { accepted: false };
    },
    close() { if (!closed) { closed = true; db.close(); } },
  });
  budgets.add(budget);
  return budget;
}
