import type { Application, Request } from 'express';
import { parse } from 'graphql';
import { createHandler } from 'graphql-http/lib/use/express';
import type { Query } from '../query-with-retry';
import { getSignedInUser, type SignedInUser } from '../signed-in-user';
import type { Outcome } from '../table-grants';
import type { Transaction } from '../transaction';
import { createContext } from './context';
import { formatError } from './errors';
import { depthLimit, MAX_TOKENS, oneMutation } from './limits';
import { resolvers } from './resolvers';
import { schema } from './schema';

interface Dependencies {
  query: Query;
  transaction: Transaction;
  /** Looks the table up in Unity Catalog as the person who sent the request. */
  canReadTable: (req: Request, fullName: string) => Promise<boolean>;
  /** Runs a grant or revoke as the person who sent the request. */
  runAsUser: (req: Request, statement: string) => Promise<Outcome>;
}

/** Adds POST /api/graphql. The user comes from Databricks' headers, never from the request body. */
export function addGraphqlRoute(app: Application, { query, transaction, canReadTable, runAsUser }: Dependencies) {
  app.post('/api/graphql', (req, res, next) => {
    const user: SignedInUser | undefined = getSignedInUser(req);
    if (!user) {
      res.status(401).json({ errors: [{ message: 'Sign in to continue.', extensions: { code: 'UNAUTHENTICATED' } }] });
      return;
    }

    const handler = createHandler({
      schema,
      rootValue: resolvers,
      context: {
        ...createContext({
          user,
          query,
          transaction,
          hasUserToken: Boolean(req.header('x-forwarded-access-token')?.trim()),
          canReadTable: (fullName) => canReadTable(req, fullName),
          runAsUser: (statement) => runAsUser(req, statement),
        }),
      },
      parse: (source, options) => parse(source, { ...options, maxTokens: MAX_TOKENS }),
      validationRules: [depthLimit, oneMutation],
      formatError,
    });
    Promise.resolve(handler(req, res, next)).catch(next);
  });
}
