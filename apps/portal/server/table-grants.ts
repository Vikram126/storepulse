import { Context, type sql } from '@databricks/sdk-experimental';

export type AccessAction = 'grant' | 'revoke';

export type Outcome =
  | { ok: true }
  | {
      ok: false;
      code: 'NOT_ALLOWED' | 'SIGN_IN_AGAIN' | 'TIMED_OUT' | 'NOT_CONFIRMED' | 'FAILED';
      /** False when Databricks may still have carried out the change. */
      certain: boolean;
      /** Databricks' own name for the error, such as TABLE_OR_VIEW_NOT_FOUND. Never the full message. */
      reason?: string;
    };

/** The three calls needed to run a statement. Each one is made as the signed-in user. */
export interface StatementApi {
  submit(statement: string, signal: AbortSignal): Promise<sql.StatementResponse>;
  check(id: string, signal: AbortSignal): Promise<sql.StatementResponse>;
  cancel(id: string, signal: AbortSignal): Promise<unknown>;
}

// Together these must stay well below the 5-minute lock in access-actions.ts.
export const TIME_LIMITS = { run: 60_000, cancel: 10_000, poll: 1_000 };

const TABLE_NAME = /^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_]+$/;
const EMAIL = /^[\w.+-]+@[\w.-]+$/;

const quote = (name: string) => `\`${name.replace(/`/g, '``')}\``;

/**
 * The only two statements the portal can run. GRANT and REVOKE do not accept parameters,
 * so the names, which must come from the database, are checked and then quoted.
 */
export function buildStatement(action: AccessAction, tableName: string, email: string) {
  if (!TABLE_NAME.test(tableName)) throw new Error('Unsafe table name. Nothing was run.');
  if (!EMAIL.test(email)) throw new Error('Unsafe email address. Nothing was run.');

  const table = tableName.split('.').map(quote).join('.');
  return action === 'grant'
    ? `GRANT SELECT ON TABLE ${table} TO ${quote(email)}`
    : `REVOKE SELECT ON TABLE ${table} FROM ${quote(email)}`;
}

/** Runs a statement, and cancels it if it takes too long. It never throws. */
export async function runStatement(statement: string, api: StatementApi, limits = TIME_LIMITS): Promise<Outcome> {
  const signal = AbortSignal.timeout(limits.run);
  let id: string | undefined;
  try {
    let response = await stopWaitingAt(signal, api.submit(statement, signal));
    id = response.statement_id;
    while (id && isRunning(response)) {
      await stopWaitingAt(signal, new Promise((resolve) => setTimeout(resolve, limits.poll)));
      response = await stopWaitingAt(signal, api.check(id, signal));
    }
    return toOutcome(response.status);
  } catch (error) {
    // Databricks refused to start it, so nothing was changed.
    if (!id && isRefusal(error)) return refusal(error);

    const finishedAnyway = id ? await cancel(id, api, limits.cancel) : false;
    if (finishedAnyway) return { ok: true };
    return { ok: false, code: signal.aborted ? 'TIMED_OUT' : 'NOT_CONFIRMED', certain: false };
  }
}

/** Returns true if the statement had already succeeded. */
async function cancel(id: string, api: StatementApi, limitMs: number) {
  const signal = AbortSignal.timeout(limitMs);
  try {
    await stopWaitingAt(signal, api.cancel(id, signal));
  } catch {
    // It may have just finished. The check below finds out.
  }
  try {
    const { status } = await stopWaitingAt(signal, api.check(id, signal));
    return toOutcome(status).ok;
  } catch {
    return false;
  }
}

const isRunning = ({ status }: sql.StatementResponse) => status?.state === 'PENDING' || status?.state === 'RUNNING';

function toOutcome(status?: sql.StatementStatus): Outcome {
  if (status?.state === 'SUCCEEDED' || status?.state === 'CLOSED') return { ok: true };
  if (status?.state !== 'FAILED') return { ok: false, code: 'NOT_CONFIRMED', certain: false };

  const message = status.error?.message ?? '';
  const reason = /\b[A-Z]+(?:_[A-Z]+)+\b/.exec(message)?.[0];
  const notAllowed = /PERMISSION|PRIVILEGE|does not have/i.test(message);
  return { ok: false, code: notAllowed ? 'NOT_ALLOWED' : 'FAILED', certain: true, reason };
}

const statusCodeOf = (error: unknown) =>
  error instanceof Error && 'statusCode' in error ? Number(error.statusCode) : undefined;

function isRefusal(error: unknown) {
  const status = statusCodeOf(error);
  return status !== undefined && status >= 400 && status < 500 && status !== 408;
}

function refusal(error: unknown): Outcome {
  // Someone who signed in before the app asked for the sql scope has a token without it.
  const oldSignIn = statusCodeOf(error) === 401 || (error instanceof Error && /scope/i.test(error.message));
  if (oldSignIn) return { ok: false, code: 'SIGN_IN_AGAIN', certain: true };
  return { ok: false, code: statusCodeOf(error) === 403 ? 'NOT_ALLOWED' : 'FAILED', certain: true };
}

/** Stops waiting when time is up, even if the call itself does not stop. */
function stopWaitingAt<Result>(signal: AbortSignal, work: Promise<Result>) {
  return new Promise<Result>((resolve, reject) => {
    const stop = () => reject(new Error('Time is up.'));
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** The parts of the Databricks client used here. */
interface StatementClient {
  statementExecution: {
    executeStatement(request: sql.ExecuteStatementRequest, context?: Context): Promise<sql.StatementResponse>;
    getStatement(request: sql.GetStatementRequest, context?: Context): Promise<sql.StatementResponse>;
    cancelExecution(request: sql.CancelExecutionRequest, context?: Context): Promise<unknown>;
  };
}

/** Lets the Databricks client stop when time is up, including between its own retries. */
const toContext = (signal: AbortSignal) =>
  new Context({
    cancellationToken: {
      get isCancellationRequested() {
        return signal.aborted;
      },
      onCancellationRequested: (stop: () => void) => signal.addEventListener('abort', stop, { once: true }),
    },
  });

/** The client must belong to the signed-in user, so that every call runs as them. */
export function createStatementApi({ statementExecution }: StatementClient, warehouseId: string): StatementApi {
  return {
    submit: (statement, signal) =>
      // Return at once with an ID, so that the statement can always be cancelled.
      statementExecution.executeStatement(
        { statement, warehouse_id: warehouseId, wait_timeout: '0s' },
        toContext(signal)
      ),
    check: (id, signal) => statementExecution.getStatement({ statement_id: id }, toContext(signal)),
    cancel: (id, signal) => statementExecution.cancelExecution({ statement_id: id }, toContext(signal)),
  };
}
