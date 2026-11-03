export const MAX_ATOMIC_DIGITS = 78;
export const MAX_LEDGER_ENTRIES = 100;
export const MAX_METADATA_BYTES = 16 * 1024;
export const MAX_IDENTIFIER_LENGTH = 200;

export class FinancialValidationError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = 'FinancialValidationError';
    this.code = code;
  }
}

export function validateIdentifier(
  value: unknown,
  field: string,
  maxLength = MAX_IDENTIFIER_LENGTH
): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maxLength ||
    value.trim() !== value
  ) {
    throw new FinancialValidationError(
      `INVALID_${field.toUpperCase()}`
    );
  }
}

export function validateAtomicAmount(
  value: unknown
): asserts value is bigint {
  if (typeof value !== 'bigint' || value <= 0n) {
    throw new FinancialValidationError('INVALID_ATOMIC_AMOUNT');
  }

  if (value.toString().length > MAX_ATOMIC_DIGITS) {
    throw new FinancialValidationError('ATOMIC_AMOUNT_TOO_LARGE');
  }
}

export function validateEntryCount(count: number): void {
  if (
    !Number.isSafeInteger(count) ||
    count < 2 ||
    count > MAX_LEDGER_ENTRIES
  ) {
    throw new FinancialValidationError('INVALID_LEDGER_ENTRY_COUNT');
  }
}

export function serializeMetadata(value: unknown): string {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new FinancialValidationError('INVALID_METADATA');
  }

  let serialized: string | undefined;

  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new FinancialValidationError('METADATA_NOT_SERIALIZABLE');
  }

  if (typeof serialized !== 'string') {
    throw new FinancialValidationError('METADATA_NOT_SERIALIZABLE');
  }

  if (Buffer.byteLength(serialized, 'utf8') > MAX_METADATA_BYTES) {
    throw new FinancialValidationError('METADATA_TOO_LARGE');
  }

  return serialized;
}
