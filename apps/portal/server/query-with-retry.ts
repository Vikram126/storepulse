export type Query = (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

const RETRY_CODES = ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P01', '57P03', '08006', '08001'];

export function isConnectionError(error: unknown) {
  if (!(error instanceof Error)) return false;
  const code = 'code' in error ? String(error.code) : '';
  return (
    RETRY_CODES.includes(code) || /connection terminated|timeout exceeded when trying to connect/i.test(error.message)
  );
}

/**
 * Lakebase stops when idle, so the first connection can fail while it wakes up.
 * Use this for reads only: repeating a write could save it twice.
 */
export function readWithRetry(query: Query, delayMs = 1000): Query {
  return async (sql, values) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await query(sql, values);
      } catch (error) {
        if (attempt === 3 || !isConnectionError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  };
}
