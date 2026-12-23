// Creates or updates the two Genie agents from the JSON files in this folder.
// Usage: node genie/deploy.mjs
// It never shares an agent or grants table access.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROFILE = process.env.DATABRICKS_CONFIG_PROFILE ?? 'storepulse';
const WAREHOUSE_ID = '50c72b31afb9ea6f'; // Serverless Starter Warehouse
const PARENT_PATH = '/Workspace/StorePulse'; // Only admins can access this folder
const SCHEMA = 'storepulse.storepulse';
const AGENTS = ['store-performance', 'labor-and-staffing'];

const here = import.meta.dirname;
const idsFile = join(here, 'agents.json');
const examplesFile = join(here, '..', 'docs', 'genie-examples.md');

// Genie needs a 32-character ID for each item. Hashing a name keeps IDs the same on every run.
const makeId = (name) => createHash('md5').update(name).digest('hex');
const byId = (a, b) => a.id.localeCompare(b.id);

// Reads "## 1. Question" headings and the SQL block under each one.
function readExamples() {
  const text = readFileSync(examplesFile, 'utf8').replaceAll('\r\n', '\n');
  const examples = new Map();
  for (const section of text.split(/^## /m).slice(1)) {
    const heading = section.match(/^(\d+)\. (.+)/);
    const sql = section.match(/```sql\n(.*?)```/s);
    if (heading && sql) {
      examples.set(Number(heading[1]), {
        question: heading[2].trim(),
        sql: sql[1].trim().replace(/;$/, ''),
      });
    }
  }
  return examples;
}

// Builds the configuration in the format the Genie API expects. It requires sorted lists.
function buildSpace(name, config, examples) {
  return {
    version: 2,
    data_sources: {
      tables: [...config.tables].sort().map((table) => ({ identifier: `${SCHEMA}.${table}` })),
    },
    instructions: {
      text_instructions: [
        { id: makeId(`${name}/instructions`), content: config.instructions.map((line) => `- ${line}\n`) },
      ],
      example_question_sqls: config.exampleNumbers
        .map((number) => {
          const example = examples.get(number);
          if (!example) throw new Error(`Example ${number} is not in docs/genie-examples.md`);
          return { id: makeId(`${name}/example/${number}`), question: [example.question], sql: [example.sql] };
        })
        .sort(byId),
      join_specs: config.joinToStores
        .map((table) => ({
          id: makeId(`${name}/join/${table}`),
          left: { identifier: `${SCHEMA}.${table}`, alias: table },
          right: { identifier: `${SCHEMA}.stores`, alias: 'stores' },
          sql: [`\`${table}\`.\`store_id\` = \`stores\`.\`store_id\``, '--rt=FROM_RELATIONSHIP_TYPE_MANY_TO_ONE--'],
        }))
        .sort(byId),
    },
  };
}

function callGenie(args, body, folder) {
  const bodyFile = join(folder, 'body.json');
  writeFileSync(bodyFile, JSON.stringify(body));
  const result = spawnSync(
    'databricks',
    ['genie', ...args, '--json', `@${bodyFile}`, '--output', 'json', '--profile', PROFILE],
    { encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

const examples = readExamples();
const ids = existsSync(idsFile) ? JSON.parse(readFileSync(idsFile, 'utf8')) : {};
const folder = mkdtempSync(join(tmpdir(), 'storepulse-'));
try {
  for (const name of AGENTS) {
    const config = JSON.parse(readFileSync(join(here, `${name}.json`), 'utf8'));
    const body = {
      warehouse_id: WAREHOUSE_ID,
      title: config.title,
      description: config.description,
      serialized_space: JSON.stringify(buildSpace(name, config, examples)),
    };
    if (ids[name]) {
      callGenie(['update-space', ids[name]], body, folder);
      console.log(`Updated ${config.title}: ${ids[name]}`);
    } else {
      const created = callGenie(['create-space'], { ...body, parent_path: PARENT_PATH }, folder);
      ids[name] = created.space_id;
      // Save straight away, so a later failure cannot lead to a duplicate agent.
      writeFileSync(idsFile, `${JSON.stringify(ids, null, 2)}\n`);
      console.log(`Created ${config.title}: ${ids[name]}`);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(folder, { recursive: true, force: true });
}
