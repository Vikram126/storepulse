import type { Query } from '../query-with-retry';
import type { SignedInUser } from '../signed-in-user';
import { PublicError } from './errors';

export type Role = 'requester' | 'data_owner' | 'admin';

export interface Context {
  user: SignedInUser;
  query: Query;
  /** The user's roles in the portal, from the database. */
  roles: () => Promise<Role[]>;
  /** Whether the user can read a table right now, from Unity Catalog. */
  canReadTable: (fullName: string) => Promise<boolean>;
}

/** Runs a lookup once per request, however many fields need the answer. */
function once<Result>(lookUp: (key: string) => Promise<Result>) {
  const answers = new Map<string, Promise<Result>>();
  return (key: string) => {
    const answer = answers.get(key) ?? lookUp(key);
    answers.set(key, answer);
    return answer;
  };
}

export function createContext(user: SignedInUser, query: Query, canReadTable: Context['canReadTable']): Context {
  const rolesOf = once(async (userId) => {
    const { rows } = await query('SELECT role FROM portal.user_roles WHERE user_id = $1 ORDER BY role', [userId]);
    return rows.map((row) => row.role as Role);
  });
  return { user, query, roles: () => rolesOf(user.id), canReadTable: once(canReadTable) };
}

/** Every resolver except "me" must call this first. Returns the user's roles. */
export async function requireRole(context: Context, allowed: Role[]) {
  const roles = await context.roles();
  if (!roles.some((role) => allowed.includes(role))) {
    throw new PublicError('FORBIDDEN', 'You do not have permission to see this.');
  }
  return roles;
}
