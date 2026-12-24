import { genie, type IAppRouter, type PluginData } from '@databricks/appkit';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

/** Returns the names of the datasets this agent needs that the person can't read, or null for an unknown agent. */
export type FindMissing = (req: Request, agentId: string) => Promise<string[] | null>;

const { plugin: GeniePlugin, name } = genie();

type GenieConfig = NonNullable<Parameters<typeof genie>[0]>;

/**
 * The Genie plugin, but closed to anyone who can't read every dataset the agent needs.
 * This also covers old chats, which Genie would still open after access is revoked.
 *
 * The check has to be inside the plugin. AppKit adds plugin routes before anything in
 * server.extend(), so a check added there would come too late to run.
 */
export function guardedGenie(config: GenieConfig, findMissing: FindMissing) {
  class GuardedGenie extends GeniePlugin {
    injectRoutes(router: IAppRouter) {
      // Express runs this before every route with ":alias" in its path, which is all of Genie's.
      router.param('alias', (req, res, next, alias: string) => {
        checkAccess(req, res, next, alias, findMissing).catch(next);
      });
      super.injectRoutes(router);
    }
  }
  return { plugin: GuardedGenie, config, name } satisfies PluginData<typeof GuardedGenie, GenieConfig, 'genie'>;
}

async function checkAccess(req: Request, res: Response, next: NextFunction, agentId: string, findMissing: FindMissing) {
  let missing: string[] | null;
  try {
    missing = await findMissing(req, agentId);
  } catch (error) {
    // No user token. AppKit turns this into a 401.
    if (error instanceof Error && 'statusCode' in error && error.statusCode === 401) throw error;
    const reference = randomUUID();
    console.error(`Genie access check ${reference} failed: ${error instanceof Error ? error.name : 'unknown error'}`);
    res.status(503).json({ error: `Your access could not be checked. Reference: ${reference}` });
    return;
  }

  if (missing === null) {
    res.status(404).json({ error: 'Unknown agent.' });
    return;
  }
  if (missing.length > 0) {
    res.status(403).json({ error: `You need access to these datasets first: ${missing.join(', ')}.` });
    return;
  }

  // AppKit keeps an answer for a few minutes, so that a dropped connection can resume it by ID.
  // Tie the ID to this agent, so it can't be resumed through an agent the person can still use.
  if (typeof req.query.requestId === 'string') req.query.requestId = `${agentId}-${req.query.requestId}`;
  next();
}
