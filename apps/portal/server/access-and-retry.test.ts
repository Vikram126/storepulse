import { describe, expect, test, vi } from 'vitest';
import { readWithRetry } from './query-with-retry';
import { getSignedInUser } from './signed-in-user';
import { canRead } from './table-access';

describe('Unity Catalog lookup', () => {
  const failWith = (statusCode: number, message: string) => () =>
    Promise.reject(Object.assign(new Error(message), { statusCode }));

  test('a table that is returned can be read', async () => {
    expect(await canRead(() => Promise.resolve({ name: 'sales' }))).toBe(true);
  });

  test.each([
    [403, 'User does not have SELECT on Table'],
    [404, 'Table does not exist'],
  ])('a %i means no access', async (status, message) => {
    expect(await canRead(failWith(status, message))).toBe(false);
  });

  test.each([
    [403, 'Provided OAuth token does not have required scopes: unity-catalog'],
    [401, 'Token expired'],
    [429, 'Too many requests'],
    [500, 'Internal error'],
  ])('a %i "%s" is an error, not an answer', async (status, message) => {
    await expect(canRead(failWith(status, message))).rejects.toThrow(message);
  });
});

describe('database retry', () => {
  const connectionError = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

  test('tries again when the database is still waking up', async () => {
    const query = vi
      .fn()
      .mockRejectedValueOnce(connectionError)
      .mockResolvedValue({ rows: [{ id: 1 }] });
    expect(await readWithRetry(query, 0)('SELECT 1')).toEqual({ rows: [{ id: 1 }] });
  });

  test('gives up after three tries', async () => {
    const query = vi.fn().mockRejectedValue(connectionError);
    await expect(readWithRetry(query, 0)('SELECT 1')).rejects.toThrow('ECONNREFUSED');
    expect(query).toHaveBeenCalledTimes(3);
  });

  test('does not repeat a query that is wrong', async () => {
    const query = vi.fn().mockRejectedValue(new Error('syntax error'));
    await expect(readWithRetry(query, 0)('SELEC')).rejects.toThrow('syntax error');
    expect(query).toHaveBeenCalledTimes(1);
  });
});

test('there is no signed-in user unless both Databricks headers are present', () => {
  const requestWith = (headers: Record<string, string>) => ({ header: (name: string) => headers[name] });
  expect(getSignedInUser(requestWith({ 'x-forwarded-email': 'a@example.com' }))).toBeUndefined();
  expect(getSignedInUser(requestWith({ 'x-forwarded-user': '1@2' }))).toBeUndefined();
  expect(getSignedInUser(requestWith({ 'x-forwarded-user': '1@2', 'x-forwarded-email': 'A@Example.com' }))).toEqual({
    id: '1',
    email: 'a@example.com',
  });
});
