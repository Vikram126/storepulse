/**
 * Returns the signed-in user's email, or undefined if there isn't one.
 * Databricks adds this header after sign-in, so a user cannot fake it.
 */
export function getSignedInEmail(req: { header(name: string): string | undefined }) {
  return req.header('x-forwarded-email');
}
