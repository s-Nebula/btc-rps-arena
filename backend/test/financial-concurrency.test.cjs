const fs = require('node:fs');
const dotenv = require('dotenv');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');

const env = dotenv.parse(
  fs.readFileSync('/run/secrets/project.env')
);

if (!env.POSTGRES_PASSWORD) {
  throw new Error('POSTGRES_PASSWORD no está definido.');
}

const pool = new Pool({
  host: 'db',
  port: 5432,
  user: 'rps',
  password: env.POSTGRES_PASSWORD,
  database: 'rpsarena_financial_concurrency',
  max: 5
});

const {
  postFinancialTransaction
} = require('/app/dist/financial/ledger.js');

async function main() {
  const uid = `concurrency-${crypto.randomUUID()}`;
  const key = `concurrency-${crypto.randomUUID()}`;
  const setup = await pool.connect();

  let accountA;
  let accountB;

  try {
    await setup.query('BEGIN');

    await setup.query(
      `INSERT INTO app_users (firebase_uid, display_name)
       VALUES ($1, 'Concurrency Test')`,
      [uid]
    );

    const a = await setup.query(
      `INSERT INTO financial_accounts
       (firebase_uid, account_code, asset_code, network, account_type)
       VALUES ($1, 'available', 'BTC', 'testnet', 'user_available')
       RETURNING id`,
      [uid]
    );

    const b = await setup.query(
      `INSERT INTO financial_accounts
       (firebase_uid, account_code, asset_code, network, account_type)
       VALUES ($1, 'reserved', 'BTC', 'testnet', 'user_reserved')
       RETURNING id`,
      [uid]
    );

    accountA = a.rows[0].id;
    accountB = b.rows[0].id;

    await setup.query('COMMIT');
  } finally {
    setup.release();
  }

  const input = {
    idempotencyKey: key,
    transactionType: 'adjustment',
    referenceId: 'concurrency-test',
    metadata: { purpose: 'concurrency' },
    entries: [
      {
        accountId: accountA,
        assetCode: 'BTC',
        network: 'testnet',
        direction: 'debit',
        amountAtomic: 5000n
      },
      {
        accountId: accountB,
        assetCode: 'BTC',
        network: 'testnet',
        direction: 'credit',
        amountAtomic: 5000n
      }
    ]
  };

    async function executeIndependentTransaction() {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await postFinancialTransaction(client, input);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    }

    try {
      console.log('TEST 1: dos conexiones independientes');

      const results = await Promise.all([
        executeIndependentTransaction(),
        executeIndependentTransaction()
      ]);

      assert.equal(results[0].id, results[1].id);

      const replayCount = results.filter(
        result => result.idempotentReplay
      ).length;

      assert.equal(replayCount, 1);
      console.log('PASS: una contabilización y un replay.');

      console.log('TEST 2: unicidad de transacción y movimientos');

      const verification = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM financial_transactions
            WHERE idempotency_key = $1) AS transactions,
           (SELECT COUNT(*)::int FROM financial_entries e
            JOIN financial_transactions t ON t.id = e.transaction_id
            WHERE t.idempotency_key = $1) AS entries`,
        [key]
      );

      assert.equal(verification.rows[0].transactions, 1);
      assert.equal(verification.rows[0].entries, 2);

      console.log('PASS: una transacción y dos asientos.');
      console.log('RESULTADO: concurrencia idempotente validada.');
    } finally {
      await pool.end();
    }

}

main().catch(error => {
  console.error('ERROR:', error.message);
  process.exitCode = 1;
});
