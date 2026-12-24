// Runs SQL files on Databricks, one statement at a time, using the Databricks CLI.
// Usage: node data/run.mjs data/01_schema.sql data/02_load.sql data/03_checks.sql
// For a Markdown file, it runs every ```sql block.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROFILE = process.env.DATABRICKS_CONFIG_PROFILE ?? 'storepulse';

function readStatements(file) {
  const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const sql = file.endsWith('.md')
    ? [...text.matchAll(/```sql\n(.*?)```/gs)].map((match) => match[1]).join('\n')
    : text;
  // A statement ends with a semicolon at the end of a line.
  return sql
    .split(/;[ \t]*$/m)
    .map((part) => part.trim())
    .filter(Boolean);
}

function runStatement(sql, folder) {
  // Pass the SQL in a file, so quotes in it cannot confuse the command line.
  const sqlFile = join(folder, 'statement.sql');
  writeFileSync(sqlFile, sql);
  const result = spawnSync(
    'databricks',
    ['experimental', 'aitools', 'tools', 'query', '--file', sqlFile, '--output', 'json', '--profile', PROFILE],
    { encoding: 'utf8' }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  // CREATE and INSERT may print a message instead of JSON.
  try {
    return JSON.parse(result.stdout);
  } catch {
    return [];
  }
}

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: node data/run.mjs <file.sql or file.md> ...');
  process.exit(1);
}

const folder = mkdtempSync(join(tmpdir(), 'storepulse-'));
let failed = false;
try {
  for (const file of files) {
    for (const [index, sql] of readStatements(file).entries()) {
      console.log(`\n${file}, statement ${index + 1}`);
      const rows = runStatement(sql, folder);
      if (rows.length > 0) console.table(rows);
      else console.log('OK, no rows returned');
      // Values can come back as strings, so convert before comparing.
      if (rows.some((row) => 'bad_rows' in row && Number(row.bad_rows) !== 0)) failed = true;
    }
  }
} catch (error) {
  console.error(error.message);
  failed = true;
} finally {
  rmSync(folder, { recursive: true, force: true });
}

if (failed) {
  console.error('\nFAILED: see the error or the non-zero bad_rows above.');
  process.exitCode = 1;
}
