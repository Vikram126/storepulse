import type { PGlite } from '@electric-sql/pglite';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Outcome } from '../table-grants';
import { addGraphqlRoute } from './route';

export const CALLERS = {
  requester: { id: '1', email: 'requester@example.com' },
  owner: { id: '2', email: 'owner@example.com' },
  admin: { id: '3', email: 'admin@example.com' },
  noRole: { id: '4', email: 'no-role@example.com' },
  otherRequester: { id: '5', email: 'other-requester@example.com' },
  otherOwner: { id: '6', email: 'other-owner@example.com' },
  unknown: { id: '99', email: 'unknown@example.com' }, // Signed in, but not in the portal's database.
};
export type Caller = keyof typeof CALLERS | 'signedOut';

export interface Result {
  // Tests check the exact shape, so a loose type is enough here.
  data?: Record<string, never> | null;
  errors?: { message: string; extensions?: { code?: string } }[];
}

interface Fakes {
  canReadTable: (req: express.Request, fullName: string) => Promise<boolean>;
  runAsUser?: (req: express.Request, statement: string) => Promise<Outcome>;
}

/** The real API and database rules, with stand-ins for the two calls to Unity Catalog. */
export async function startTestServer(db: PGlite, { canReadTable, runAsUser }: Fakes) {
  const app = express();
  app.use(express.json());
  addGraphqlRoute(app, {
    query: (sql, values) => db.query(sql, values),
    transaction: (work) => db.transaction((tx) => work((sql, values) => tx.query(sql, values))),
    canReadTable,
    runAsUser: runAsUser ?? (() => Promise.reject(new Error('Not expected in this test'))),
  });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  const url = `http://localhost:${(server.address() as AddressInfo).port}/api/graphql`;

  async function ask(caller: Caller, query: string, variables = {}, headers: Record<string, string> = {}) {
    const user = caller === 'signedOut' ? undefined : CALLERS[caller];
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(user && {
          'x-forwarded-user': `${user.id}@123`,
          'x-forwarded-email': user.email,
          'x-forwarded-access-token': `token-of-${user.id}`,
        }),
        ...headers,
      },
      // A caller who lies in the body must gain nothing.
      body: JSON.stringify({ query, variables, user: CALLERS.admin, email: CALLERS.admin.email }),
    });
    const text = await response.text();
    return { status: response.status, ...(text ? (JSON.parse(text) as Result) : {}) };
  }

  return { ask, close: () => server.close() };
}

export const code = (result: Result) => result.errors?.[0].extensions?.code;
