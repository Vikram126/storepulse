import { createTestApp } from '@databricks/appkit/testing';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { guardedGenie } from './guarded-genie';
import { getSignedInEmail } from './signed-in-user';

const readFromRepo = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');

describe('signed-in user', () => {
  const requestWith = (headers: Record<string, string>) => ({
    header: (name: string) => headers[name],
    body: { email: 'fake@example.com' },
  });

  test('email comes from the Databricks header, not the request body', () => {
    expect(getSignedInEmail(requestWith({ 'x-forwarded-email': 'real@example.com' }))).toBe('real@example.com');
  });

  test('there is no user when the header is missing', () => {
    expect(getSignedInEmail(requestWith({}))).toBeUndefined();
  });
});

describe('Genie', () => {
  test('refuses a question with no user token instead of running it as the app', async () => {
    const app = await createTestApp({
      plugins: [guardedGenie({ spaces: { 'store-performance': 'test-id' } }, () => Promise.resolve([]))],
      env: { DATABRICKS_GENIE_SPACE_ID: 'test-id' },
      nodeEnv: 'production',
    });
    try {
      const res = await app.post('/api/genie/store-performance/messages', { body: { content: 'Hello' } });
      expect(res.status).toBe(401);
    } finally {
      await app.close();
    }
  });
});

describe('deployment settings', () => {
  test('agent IDs match genie/agents.json', () => {
    const ids = JSON.parse(readFromRepo('genie/agents.json')) as Record<string, string>;
    const appYaml = readFromRepo('app.yaml').replace(/\r\n/g, '\n');

    expect(appYaml).toContain(`name: DATABRICKS_GENIE_SPACE_ID\n    value: ${ids['store-performance']}`);
    expect(appYaml).toContain(`name: LABOR_GENIE_SPACE_ID\n    value: ${ids['labor-and-staffing']}`);
  });

  test('asks for only three scopes, and attaches only the database to the app', () => {
    const bundle = readFromRepo('databricks.yml').replace(/\r\n/g, '\n');

    expect(bundle).toContain('user_api_scopes:\n        - genie\n        - catalog.tables:read\n        - sql\n\n');
    // An attached agent or table would give the app's service principal access to it.
    expect(bundle).not.toMatch(/genie_space:|uc_securable:|sql_warehouse:/);
    expect(bundle.match(/- name: /g)).toHaveLength(1);
  });

  // Databricks skips a folder with one of these names at any depth. The build then fails only there.
  test('no source folder has a name that is left out of the upload', () => {
    const bundle = readFromRepo('databricks.yml');
    const skipped = [...bundle.matchAll(/^ {4}- ([\w-]+)\/\*\*/gm)].map((match) => match[1]);
    expect(skipped).toEqual(['data', 'docs', 'genie']);

    for (const source of ['apps/portal/client/src', 'apps/portal/server', 'apps/portal/db', 'packages/ui/src']) {
      const paths = readdirSync(new URL(`../../../${source}`, import.meta.url), { recursive: true, encoding: 'utf8' });
      expect(paths.flatMap((path) => path.split(/[\\/]/)).filter((name) => skipped.includes(name))).toEqual([]);
    }
  });

  test('the development tunnel is turned off', () => {
    const appYaml = readFromRepo('app.yaml').replace(/\r\n/g, '\n');
    expect(appYaml).toContain("name: DISABLE_REMOTE_SERVING\n    value: 'true'");
  });

  // If AppKit renames the setting, the "true" case fails.
  test.each([
    { setting: 'true', opens: false },
    { setting: 'false', opens: true },
  ])('with DISABLE_REMOTE_SERVING=$setting, the tunnel opens: $opens', async ({ setting, opens }) => {
    const app = await createTestApp({
      plugins: [],
      env: { DISABLE_REMOTE_SERVING: setting, DATABRICKS_CLIENT_SECRET: 'not-a-real-secret' },
      nodeEnv: 'production',
    });
    try {
      const res = await app.get('/?dev', { headers: { 'x-forwarded-email': 'someone@example.com' } });
      expect((res.headers.get('set-cookie') ?? '').includes('dev-tunnel-id')).toBe(opens);
    } finally {
      await app.close();
    }
  });

  test('the warehouse is only a setting that AppKit does not use as the app', () => {
    const appYaml = readFromRepo('app.yaml').replace(/\r\n/g, '\n');
    expect(appYaml).toMatch(/name: GRANT_WAREHOUSE_ID\n {4}value: [0-9a-f]{16}\n/);
    expect(appYaml).not.toContain('DATABRICKS_WAREHOUSE_ID');
  });
});
