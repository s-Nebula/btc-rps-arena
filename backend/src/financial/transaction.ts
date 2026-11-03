import type { Pool, PoolClient } from 'pg';

export interface TransactionOptions {
  statementTimeoutMs?: number;
  lockTimeoutMs?: number;
  idleTransactionTimeoutMs?: number;
}

const DEFAULTS = {
  statementTimeoutMs: 15_000,
  lockTimeoutMs: 5_000,
  idleTransactionTimeoutMs: 20_000
};

export class TransactionCommitUncertainError extends Error {
  readonly code = 'TRANSACTION_COMMIT_UNCERTAIN';
  readonly originalError: unknown;

  constructor(originalError: unknown) {
    super(
      'The COMMIT result is uncertain. Verify the operation using its idempotency key.'
    );
    this.name = 'TransactionCommitUncertainError';
    this.originalError = originalError;
  }
}

function validateTimeout(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > 300_000) {
    throw new Error(`INVALID_TRANSACTION_OPTION:${name}`);
  }
}

export async function withFinancialTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
  options: TransactionOptions = {}
): Promise<T> {
  const settings = {
    ...DEFAULTS,
    ...options
  };

  validateTimeout('statementTimeoutMs', settings.statementTimeoutMs);
  validateTimeout('lockTimeoutMs', settings.lockTimeoutMs);
  validateTimeout(
    'idleTransactionTimeoutMs',
    settings.idleTransactionTimeoutMs
  );

  const client = await pool.connect();

  let transactionStarted = false;
  let commitAttempted = false;
  let releaseError: Error | undefined;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    await client.query(
      `SELECT
        set_config('statement_timeout', $1, true),
        set_config('lock_timeout', $2, true),
        set_config('idle_in_transaction_session_timeout', $3, true)`,
      [
        `${settings.statementTimeoutMs}ms`,
        `${settings.lockTimeoutMs}ms`,
        `${settings.idleTransactionTimeoutMs}ms`
      ]
    );

    const result = await work(client);

    commitAttempted = true;
    await client.query('COMMIT');

    transactionStarted = false;
    return result;
  } catch (error) {
    if (commitAttempted) {
      releaseError = error instanceof Error
        ? error
        : new Error('UNKNOWN_COMMIT_ERROR');

      throw new TransactionCommitUncertainError(error);
    }

    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
        transactionStarted = false;
      } catch (rollbackError) {
        releaseError = rollbackError instanceof Error
          ? rollbackError
          : new Error('ROLLBACK_FAILED');
      }
    }

    throw error;
  } finally {
    client.release(releaseError);
  }
}
