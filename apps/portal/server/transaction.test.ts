import { expect, test, vi } from 'vitest';
import { createTransaction } from './transaction';

const connectionError = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
const fakeClient = () => ({ query: vi.fn((_sql: string) => Promise.resolve({ rows: [] })), release: vi.fn() });
const sqlOf = (client: ReturnType<typeof fakeClient>) => client.query.mock.calls.map(([sql]) => sql);

test('saves everything together', async () => {
  const client = fakeClient();
  const transaction = createTransaction(() => Promise.resolve(client));
  expect(await transaction((query) => query('UPDATE a').then(() => 'done'))).toBe('done');
  expect(sqlOf(client)).toEqual(['BEGIN', 'UPDATE a', 'COMMIT']);
  expect(client.release).toHaveBeenCalledWith(false);
});

test('undoes everything if one step fails, and does not repeat it', async () => {
  const client = fakeClient();
  const work = vi.fn(() => Promise.reject(connectionError));
  await expect(createTransaction(() => Promise.resolve(client), 0)(work)).rejects.toThrow('ECONNREFUSED');
  expect(sqlOf(client)).toEqual(['BEGIN', 'ROLLBACK']);
  expect(work).toHaveBeenCalledTimes(1);
});

test('closes the connection if undoing fails', async () => {
  const client = fakeClient();
  client.query.mockImplementation((sql) =>
    sql === 'ROLLBACK' ? Promise.reject(connectionError) : Promise.resolve({ rows: [] })
  );
  await expect(createTransaction(() => Promise.resolve(client))(() => Promise.reject(new Error('no')))).rejects.toThrow(
    'no'
  );
  expect(client.release).toHaveBeenCalledWith(true);
});

test('tries to connect up to three times while the database wakes up', async () => {
  const connect = vi.fn().mockRejectedValueOnce(connectionError).mockResolvedValue(fakeClient());
  await createTransaction(connect, 0)(() => Promise.resolve());
  expect(connect).toHaveBeenCalledTimes(2);

  connect.mockReset().mockRejectedValue(connectionError);
  await expect(createTransaction(connect, 0)(() => Promise.resolve())).rejects.toThrow('ECONNREFUSED');
  expect(connect).toHaveBeenCalledTimes(3);
});
