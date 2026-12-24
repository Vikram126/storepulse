import type { Query } from './query-with-retry';
import { isConnectionError } from './query-with-retry';

/** Saves every change made by `work`, or none of them. */
export type Transaction = <Result>(work: (query: Query) => Promise<Result>) => Promise<Result>;

interface Client {
  query: Query;
  release(error?: boolean): void;
}

/**
 * Lakebase stops when idle, so connecting is tried up to three times. Only connecting is
 * repeated. The changes are not, because repeating them could save them twice.
 */
export function createTransaction(connect: () => Promise<Client>, delayMs = 1000): Transaction {
  async function begin() {
    for (let attempt = 1; ; attempt++) {
      let client: Client | undefined;
      try {
        client = await connect();
        await client.query('BEGIN');
        return client;
      } catch (error) {
        client?.release(true);
        if (attempt === 3 || !isConnectionError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  return async (work) => {
    const client = await begin();
    let broken = false;
    try {
      const result = await work((sql, values) => client.query(sql, values));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      // If this fails too, close the connection. PostgreSQL then undoes the changes itself.
      await client.query('ROLLBACK').catch(() => (broken = true));
      throw error;
    } finally {
      client.release(broken);
    }
  };
}
