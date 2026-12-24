interface RequestHeaders {
  header(name: string): string | undefined;
}

export interface SignedInUser {
  id: string;
  email: string;
}

/**
 * Returns the signed-in user's email, or undefined if there isn't one.
 * Databricks adds this header after sign-in, so a user cannot fake it.
 */
export function getSignedInEmail(req: RequestHeaders) {
  return req.header('x-forwarded-email');
}

/** Returns the signed-in user, using only the headers that Databricks adds after sign-in. */
export function getSignedInUser(req: RequestHeaders): SignedInUser | undefined {
  // Databricks sends "<user ID>@<workspace ID>".
  const id = req.header('x-forwarded-user')?.split('@')[0];
  const email = getSignedInEmail(req)?.toLowerCase();
  return id && email ? { id, email } : undefined;
}
