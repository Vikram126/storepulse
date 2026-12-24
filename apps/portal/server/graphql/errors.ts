import { randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';

/** An error whose message is safe to show to the user. */
export class PublicError extends Error {
  readonly code: 'FORBIDDEN' | 'BAD_INPUT' | 'CONFLICT';

  constructor(code: PublicError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** Hides unexpected errors. The user gets a reference number to match with the server log. */
export function formatError(error: Readonly<GraphQLError | Error>) {
  if (error instanceof GraphQLError) {
    const cause = error.originalError;
    // The query itself is invalid. The message only describes what the user sent.
    if (!cause) return error;
    if (cause instanceof PublicError) {
      return new GraphQLError(cause.message, { path: error.path, extensions: { code: cause.code } });
    }
  }

  const reference = randomUUID();
  const cause = error instanceof GraphQLError ? error.originalError : error;
  // Log the text only. The full error object can contain the request and its headers.
  console.error(`GraphQL error ${reference}: ${cause?.name}: ${cause?.message}`);
  return new GraphQLError(`Something went wrong. Reference: ${reference}`, { extensions: { code: 'INTERNAL' } });
}
