const fs = require('node:fs');
const assert = require('node:assert/strict');
const dotenv = require('dotenv');
const { Pool } = require('pg');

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
  database: 'rpsarena_financial_test',
  max: 3
});

const {
  postFinancialTransaction,
  LedgerError
} = require('/app/dist/financial/ledger.js');

async function expectLedgerError(promise, expectedCode) {
  try {
    await promise;
    assert.fail(`Se esperaba LedgerError: ${expectedCode}`);
  } catch (error) {
    assert.ok(error instanceof LedgerError);
    assert.equal(error.code, expectedCode);
  }
}

async function main() {
  const client = await pool.connect();
  const key = `ledger-test-${require('node:crypto').randomUUID()}`;
  let uid;

  try {
    await client.query('BEGIN');

    uid = `ledger-test-${require('node:crypto').randomUUID()}`;

    await client.query(
      `INSERT INTO app_users (firebase_uid, display_name)
       VALUES ($1, 'Financial Ledger Test')`,
      [uid]
    );

    const available = await client.query(
      `INSERT INTO financial_accounts
        (firebase_uid, account_code, asset_code, network, account_type)
       VALUES ($1, 'available', 'BTC', 'testnet', 'user_available')
       RETURNING id`,
      [uid]
    );

    const reserved = await client.query(
      `INSERT INTO financial_accounts
        (firebase_uid, account_code, asset_code, network, account_type)
       VALUES ($1, 'reserved', 'BTC', 'testnet', 'user_reserved')
       RETURNING id`,
      [uid]
    );

    const availableId = available.rows[0].id;
    const reservedId = reserved.rows[0].id;

    const entries = [
      {
        accountId: availableId,
        assetCode: 'BTC',
        network: 'testnet',
        direction: 'debit',
        amountAtomic: 1000n
      },
      {
        accountId: reservedId,
        assetCode: 'BTC',
        network: 'testnet',
        direction: 'credit',
        amountAtomic: 1000n
      }
    ];

    const metadata = {
      purpose: 'test',
      nested: { a: 1, b: 2 }
    };

    console.log('TEST 1: contabilización equilibrada');

    const first = await postFinancialTransaction(client, {
      idempotencyKey: key,
      transactionType: 'adjustment',
      referenceId: 'ledger-test',
      metadata,
      entries
    });

    assert.equal(first.status, 'posted');
    assert.equal(first.idempotentReplay, false);

    const stored = await client.query(
      `SELECT status, posted_at
       FROM financial_transactions
       WHERE idempotency_key = $1`,
      [key]
    );

    assert.equal(stored.rows[0].status, 'posted');
    assert.ok(stored.rows[0].posted_at);
    console.log('PASS: transacción contabilizada.');

    console.log('TEST 2: repetición idempotente y orden JSON diferente');

    const replay = await postFinancialTransaction(client, {
      idempotencyKey: key,
      transactionType: 'adjustment',
      referenceId: 'ledger-test',
      metadata: {
        nested: { b: 2, a: 1 },
        purpose: 'test'
      },
      entries: [...entries].reverse()
    });

    assert.equal(replay.id, first.id);
    assert.equal(replay.idempotentReplay, true);

    const count = await client.query(
      `SELECT COUNT(*)::int AS total
       FROM financial_entries
       WHERE transaction_id = $1`,
      [first.id]
    );

    assert.equal(count.rows[0].total, 2);
    console.log('PASS: replay sin duplicar asientos.');

    console.log('TEST 3: rechazo de parámetros diferentes');

    await expectLedgerError(
      postFinancialTransaction(client, {
        idempotencyKey: key,
        transactionType: 'adjustment',
        referenceId: 'ledger-test',
        metadata,
        entries: entries.map(entry => ({
          ...entry,
          amountAtomic: 2000n
        }))
      }),
      'IDEMPOTENCY_CONFLICT'
    );

    console.log('PASS: conflicto detectado.');

    console.log('TEST 4: rechazo de transacción desequilibrada');

    await expectLedgerError(
      postFinancialTransaction(client, {
        idempotencyKey: `${key}-unbalanced`,
        transactionType: 'adjustment',
        entries: [
          { ...entries[0], amountAtomic: 1000n },
          { ...entries[1], amountAtomic: 999n }
        ]
      }),
      'UNBALANCED_TRANSACTION'
    );

    const invalidCount = await client.query(
      `SELECT COUNT(*)::int AS total
       FROM financial_transactions
       WHERE idempotency_key = $1`,
      [`${key}-unbalanced`]
    );

    assert.equal(invalidCount.rows[0].total, 0);
    console.log('PASS: asiento desequilibrado rechazado.');

    await client.query('ROLLBACK');
    console.log('TEST 5: rollback de todos los datos temporales');

    const verification = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM financial_transactions
       WHERE idempotency_key = $1`,
      [key]
    );

    assert.equal(verification.rows[0].total, 0);
    console.log('PASS: no quedaron transacciones de prueba.');

    console.log('\nRESULTADO: 5 pruebas completadas correctamente.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error('ERROR EN PRUEBAS:', error.message);
  process.exitCode = 1;
});
