import { describe, expect, test, vi } from 'vitest';
import { buildStatement, runStatement, TIME_LIMITS, type StatementApi } from './table-grants';

const TABLE = 'storepulse.storepulse.sales';

describe('the two statements', () => {
  test('grant and revoke, with every name quoted', () => {
    expect(buildStatement('grant', TABLE, 'a.b+c@example.com')).toBe(
      'GRANT SELECT ON TABLE `storepulse`.`storepulse`.`sales` TO `a.b+c@example.com`'
    );
    expect(buildStatement('revoke', TABLE, 'a@example.com')).toBe(
      'REVOKE SELECT ON TABLE `storepulse`.`storepulse`.`sales` FROM `a@example.com`'
    );
  });

  test.each([
    'sales',
    'storepulse.storepulse',
    'a.b.c.d',
    'a.b.c`; DROP TABLE x; --',
    'a.b.c TO `everyone`',
    'a.b.c\n',
    'a.b.',
    '',
  ])('refuses the table name %j', (name) => {
    expect(() => buildStatement('grant', name, 'a@example.com')).toThrow('Unsafe table name');
  });

  test.each([
    'account users',
    'a@example.com`, `b@example.com',
    'a@example.com; DROP TABLE x',
    'a b@example.com',
    'a@example.com\n',
    '@example.com',
    '',
  ])('refuses the email %j', (email) => {
    expect(() => buildStatement('revoke', TABLE, email)).toThrow('Unsafe email');
  });
});

describe('running a statement', () => {
  const FAST = { run: 60, cancel: 60, poll: 5 };
  const reply = (state: string, message?: string) =>
    ({ statement_id: 'id-1', status: { state, error: message ? { message } : undefined } }) as never;
  const never = () => new Promise<never>(() => {});

  function fakeApi(overrides: Partial<StatementApi>) {
    return {
      submit: vi.fn(() => Promise.resolve(reply('PENDING'))),
      check: vi.fn(() => Promise.resolve(reply('SUCCEEDED'))),
      cancel: vi.fn(() => Promise.resolve({})),
      ...overrides,
    };
  }

  test('waits for the statement to finish', async () => {
    const check = vi.fn().mockResolvedValueOnce(reply('RUNNING')).mockResolvedValue(reply('SUCCEEDED'));
    const api = fakeApi({ check });
    expect(await runStatement('GRANT', api, FAST)).toEqual({ ok: true });
    expect(check).toHaveBeenCalledTimes(2);
    expect(api.cancel).not.toHaveBeenCalled();
  });

  test.each([
    ['PERMISSION_DENIED: User does not have MANAGE on Table', 'NOT_ALLOWED', 'PERMISSION_DENIED'],
    ['[TABLE_OR_VIEW_NOT_FOUND] The table cannot be found', 'FAILED', 'TABLE_OR_VIEW_NOT_FOUND'],
    ['', 'FAILED', undefined],
  ])('a failure is certain: %s', async (message, code, reason) => {
    const api = fakeApi({ check: () => Promise.resolve(reply('FAILED', message)) });
    expect(await runStatement('GRANT', api, FAST)).toEqual({ ok: false, code, certain: true, reason });
  });

  test.each([
    [403, 'User is not allowed to use this warehouse', 'NOT_ALLOWED'],
    [403, 'Provided OAuth token does not have required scopes: sql', 'SIGN_IN_AGAIN'],
    [401, 'Token expired', 'SIGN_IN_AGAIN'],
    [400, 'Bad request', 'FAILED'],
  ])('a %i before it starts is certain: %s', async (statusCode, message, code) => {
    const api = fakeApi({ submit: () => Promise.reject(Object.assign(new Error(message), { statusCode })) });
    expect(await runStatement('GRANT', api, FAST)).toEqual({ ok: false, code, certain: true });
    expect(api.cancel).not.toHaveBeenCalled();
  });

  test('a statement that runs too long is cancelled, and the result is not certain', async () => {
    const api = fakeApi({ check: vi.fn(() => Promise.resolve(reply('RUNNING'))) });
    expect(await runStatement('GRANT', api, FAST)).toEqual({ ok: false, code: 'TIMED_OUT', certain: false });
    expect(api.cancel).toHaveBeenCalledWith('id-1', expect.anything());
  });

  test('a statement that finished just before it was cancelled counts as done', async () => {
    let cancelled = false;
    const api = fakeApi({
      check: () => Promise.resolve(reply(cancelled ? 'SUCCEEDED' : 'RUNNING')),
      cancel: () => {
        cancelled = true;
        return Promise.reject(new Error('Already finished'));
      },
    });
    expect(await runStatement('GRANT', api, FAST)).toEqual({ ok: true });
  });

  test('stops waiting even if Databricks never answers any call', async () => {
    const stuckAtStart = fakeApi({ submit: never });
    const stuckLater = fakeApi({ check: never, cancel: never });
    const timedOut = { ok: false, code: 'TIMED_OUT', certain: false };
    expect(await runStatement('GRANT', stuckAtStart, FAST)).toEqual(timedOut);
    expect(await runStatement('GRANT', stuckLater, FAST)).toEqual(timedOut);
  });

  test('a lost connection is not certain, and the statement is cancelled', async () => {
    const api = fakeApi({ check: () => Promise.reject(new Error('socket hang up')) });
    expect(await runStatement('GRANT', api, FAST)).toEqual({ ok: false, code: 'NOT_CONFIRMED', certain: false });
    expect(api.cancel).toHaveBeenCalled();
  });

  test('the whole time limit is less than half of the 5-minute lock', () => {
    expect(TIME_LIMITS.run + TIME_LIMITS.cancel).toBeLessThan((5 * 60_000) / 2);
  });
});
