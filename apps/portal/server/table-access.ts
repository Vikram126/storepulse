/**
 * Turns a Unity Catalog table lookup, made as the signed-in user, into yes or no.
 * Databricks only returns a table to someone who can read it. Any other failure is
 * thrown, so a broken check is never shown as "no access" or "access".
 */
export async function canRead(lookUpTable: () => Promise<unknown>) {
  try {
    await lookUpTable();
    return true;
  } catch (error) {
    if (isNoAccess(error)) return false;
    throw error;
  }
}

function isNoAccess(error: unknown) {
  if (!(error instanceof Error) || !('statusCode' in error)) return false;
  // Without the right to use the catalog or schema, the table looks missing.
  if (error.statusCode === 404) return true;
  // A 403 about scopes means the app is set up wrongly. It says nothing about the user.
  return error.statusCode === 403 && !/scope/i.test(error.message);
}
