import type { PoolClient } from 'pg';

import {
  FinancialValidationError,
  validateIdentifier,
  validateAtomicAmount,
  validateEntryCount,
  serializeMetadata
} from './validation';

export type FinancialTransactionType =
  | 'deposit'
  | 'withdrawal'
  | 'wager_reserve'
  | 'wager_settlement'
  | 'refund'
  | 'fee'
  | 'adjustment';

export type EntryDirection = 'debit' | 'credit';

export interface LedgerEntryInput {
  accountId: string;
  assetCode: string;
  network: string;
  direction: EntryDirection;
  amountAtomic: bigint;
}

export interface PostTransactionInput {
  idempotencyKey: string;
  transactionType: FinancialTransactionType;
  referenceId?: string | null;
  metadata?: Record<string, unknown>;
  entries: LedgerEntryInput[];
}

export interface PostedTransaction {
  id: string;
  status: 'posted';
  idempotentReplay: boolean;
}

export class LedgerError extends Error {
  constructor(
    message: string,
    public readonly code: string
  ) {
    super(message);
    this.name = 'LedgerError';
  }
}

const TRANSACTION_TYPES = new Set<FinancialTransactionType>([
  'deposit',
  'withdrawal',
  'wager_reserve',
  'wager_settlement',
  'refund',
  'fee',
  'adjustment'
]);

type NormalizedEntry = {
  accountId: string;
  assetCode: string;
  network: string;
  direction: EntryDirection;
  amountAtomic: string;
};

function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareEntries(
  a: NormalizedEntry,
  b: NormalizedEntry
): number {
  return (
    compareStrings(a.accountId, b.accountId) ||
    compareStrings(a.assetCode, b.assetCode) ||
    compareStrings(a.network, b.network) ||
    compareStrings(a.direction, b.direction) ||
    compareStrings(a.amountAtomic, b.amountAtomic)
  );
}

function normalizeEntries(
  entries: LedgerEntryInput[]
): NormalizedEntry[] {
  try {
    if (!Array.isArray(entries)) {
      throw new FinancialValidationError('INVALID_LEDGER_ENTRIES');
    }

    validateEntryCount(entries.length);

    const normalized = entries.map((entry) => {
      if (!entry || typeof entry !== 'object') {
        throw new FinancialValidationError('INVALID_ENTRY');
      }

      validateIdentifier(entry.accountId, 'account_id');
      validateIdentifier(entry.assetCode, 'asset_code', 32);
      validateIdentifier(entry.network, 'network', 64);

      if (
        entry.direction !== 'debit' &&
        entry.direction !== 'credit'
      ) {
        throw new FinancialValidationError('INVALID_DIRECTION');
      }

      validateAtomicAmount(entry.amountAtomic);

      return {
        accountId: entry.accountId,
        assetCode: entry.assetCode,
        network: entry.network,
        direction: entry.direction,
        amountAtomic: entry.amountAtomic.toString()
      };
    });

    const totals = new Map<
      string,
      { debit: bigint; credit: bigint }
    >();

    for (const entry of normalized) {
      const key = JSON.stringify([
        entry.assetCode,
        entry.network
      ]);

      const total = totals.get(key) ?? {
        debit: 0n,
        credit: 0n
      };

      total[entry.direction] += BigInt(entry.amountAtomic);
      totals.set(key, total);
    }

    for (const total of totals.values()) {
      if (total.debit !== total.credit) {
        throw new LedgerError(
          'Los débitos y créditos no están equilibrados por activo y red.',
          'UNBALANCED_TRANSACTION'
        );
      }
    }

    return normalized.sort(compareEntries);
  } catch (error) {
    if (error instanceof LedgerError) {
      throw error;
    }

    if (error instanceof FinancialValidationError) {
      const code =
        error.code === 'INVALID_ATOMIC_AMOUNT' ||
        error.code === 'ATOMIC_AMOUNT_TOO_LARGE'
          ? 'INVALID_AMOUNT'
          : error.code === 'INVALID_LEDGER_ENTRY_COUNT'
            ? 'INVALID_ENTRIES'
            : 'INVALID_ENTRY';

      throw new LedgerError(
        'Uno o más asientos contienen datos inválidos.',
        code
      );
    }

    throw error;
  }
}

export async function postFinancialTransaction(
  client: PoolClient,
  input: PostTransactionInput
): Promise<PostedTransaction> {
  if (!input || typeof input !== 'object') {
    throw new LedgerError(
      'La operación financiera es inválida.',
      'INVALID_TRANSACTION'
    );
  }

  try {
    validateIdentifier(
      input.idempotencyKey,
      'idempotency_key',
      200
    );
  } catch {
    throw new LedgerError(
      'La clave de idempotencia es obligatoria y no puede superar 200 caracteres.',
      'INVALID_IDEMPOTENCY_KEY'
    );
  }

  if (!TRANSACTION_TYPES.has(input.transactionType)) {
    throw new LedgerError(
      'El tipo de transacción no está permitido.',
      'INVALID_TRANSACTION_TYPE'
    );
  }

  const entries = normalizeEntries(input.entries);

  const referenceId = input.referenceId ?? null;

  if (referenceId !== null) {
    try {
      validateIdentifier(referenceId, 'reference_id');
    } catch {
      throw new LedgerError(
        'La referencia de la transacción es inválida.',
        'INVALID_REFERENCE_ID'
      );
    }
  }

  let metadataJson: string;

  try {
    metadataJson = serializeMetadata(input.metadata ?? {});
  } catch (error) {
    throw new LedgerError(
      error instanceof FinancialValidationError
        ? error.code
        : 'INVALID_METADATA',
      'INVALID_METADATA'
    );
  }

  const inserted = await client.query<{ id: string }>(
    `
      INSERT INTO financial_transactions (
        idempotency_key,
        transaction_type,
        status,
        reference_id,
        metadata
      )
      VALUES ($1, $2, 'pending', $3, $4::jsonb)
      ON CONFLICT (idempotency_key) DO NOTHING
      RETURNING id
    `,
    [
      input.idempotencyKey,
      input.transactionType,
      referenceId,
      metadataJson
    ]
  );

  if (inserted.rowCount === 0) {
    const existing = await client.query<{
      id: string;
      transaction_type: FinancialTransactionType;
      status: string;
      reference_id: string | null;
      metadata_matches: boolean;
    }>(
      `
        SELECT
          id,
          transaction_type,
          status,
          reference_id,
          metadata = $2::jsonb AS metadata_matches
        FROM financial_transactions
        WHERE idempotency_key = $1
        FOR UPDATE
      `,
      [input.idempotencyKey, metadataJson]
    );

    const transaction = existing.rows[0];

    if (!transaction) {
      throw new LedgerError(
        'No se pudo recuperar la transacción idempotente.',
        'IDEMPOTENCY_LOOKUP_FAILED'
      );
    }

    if (
      transaction.transaction_type !== input.transactionType ||
      transaction.reference_id !== referenceId ||
      transaction.metadata_matches !== true
    ) {
      throw new LedgerError(
        'La clave de idempotencia ya existe con parámetros diferentes.',
        'IDEMPOTENCY_CONFLICT'
      );
    }

    if (transaction.status !== 'posted') {
      throw new LedgerError(
        `La transacción existente tiene estado ${transaction.status}; requiere revisión.`,
        'EXISTING_TRANSACTION_NOT_POSTED'
      );
    }

    const existingEntries = await client.query<{
      account_id: string;
      asset_code: string;
      network: string;
      direction: EntryDirection;
      amount_atomic: string;
    }>(
      `
        SELECT
          account_id,
          asset_code,
          network,
          direction,
          amount_atomic::text
        FROM financial_entries
        WHERE transaction_id = $1
      `,
      [transaction.id]
    );

    const stored: NormalizedEntry[] = existingEntries.rows.map(
      (entry) => ({
        accountId: entry.account_id,
        assetCode: entry.asset_code,
        network: entry.network,
        direction: entry.direction,
        amountAtomic: entry.amount_atomic
      })
    ).sort(compareEntries);

    if (JSON.stringify(stored) !== JSON.stringify(entries)) {
      throw new LedgerError(
        'La clave de idempotencia ya fue usada con asientos diferentes.',
        'IDEMPOTENCY_CONFLICT'
      );
    }

    return {
      id: transaction.id,
      status: 'posted',
      idempotentReplay: true
    };
  }

  const transactionId = inserted.rows[0]?.id;

  if (!transactionId) {
    throw new LedgerError(
      'No se pudo crear la transacción financiera.',
      'TRANSACTION_INSERT_FAILED'
    );
  }

  for (const entry of entries) {
    await client.query(
      `
        INSERT INTO financial_entries (
          transaction_id,
          account_id,
          asset_code,
          network,
          direction,
          amount_atomic
        )
        VALUES ($1, $2, $3, $4, $5, $6::numeric)
      `,
      [
        transactionId,
        entry.accountId,
        entry.assetCode,
        entry.network,
        entry.direction,
        entry.amountAtomic
      ]
    );
  }

  const posted = await client.query(
    `
      UPDATE financial_transactions
      SET status = 'posted'
      WHERE id = $1 AND status = 'pending'
      RETURNING id
    `,
    [transactionId]
  );

  if (posted.rowCount !== 1) {
    throw new LedgerError(
      'No se pudo contabilizar la transacción.',
      'POST_FAILED'
    );
  }

  return {
    id: transactionId,
    status: 'posted',
    idempotentReplay: false
  };
}
