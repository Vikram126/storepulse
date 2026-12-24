export const PORT = 8123;
/** Where the stand-in for Genie listens. */
export const GENIE_PORT = 8124;

/** The headers Databricks adds after sign-in. The people are in db/test-database.ts. */
const signedInAs = (id: string, email: string) => ({
  'x-forwarded-user': `${id}@123`,
  'x-forwarded-email': email,
  'x-forwarded-access-token': 'not-a-real-token',
});

export const PEOPLE = {
  requester: signedInAs('1', 'requester@example.com'),
  owner: signedInAs('2', 'owner@example.com'),
  admin: signedInAs('3', 'admin@example.com'),
  noRole: signedInAs('4', 'no-role@example.com'),
};
