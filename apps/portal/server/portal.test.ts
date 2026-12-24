import { createTestApp } from '@databricks/appkit/testing';
import { readFileSync } from 'node:fs';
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

  test('the warehouse is only a setting that AppKit does not use as the app', () => {
    const appYaml = readFromRepo('app.yaml').replace(/\r\n/g, '\n');
    expect(appYaml).toMatch(/name: GRANT_WAREHOUSE_ID\n {4}value: [0-9a-f]{16}\n/);
    expect(appYaml).not.toContain('DATABRICKS_WAREHOUSE_ID');
  });
});
