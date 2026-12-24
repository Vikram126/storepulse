// Builds the portal the way Databricks does, so that problems show up before a deploy.
//
// 1. Asks the Databricks CLI which files it would upload (a dry run, so nothing is sent),
//    and copies only those to a temporary folder.
// 2. Installs the packages from scratch and runs the same build command as Databricks.
// 3. Removes pnpm's folder of undeclared packages and checks the types again. Databricks reuses the
//    packages from the last deploy, and in Stage 6 a type that came from that folder was missing there.
//
// It is close to Databricks, but not the same: it runs on this computer's system and Node version.
//
// Run it from the repository root: pnpm check:deploy-build
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const output = execSync('databricks bundle sync --dry-run --full --profile storepulse 2>&1', { encoding: 'utf8' });
const files = [...output.matchAll(/^Uploaded (.+)$/gm)]
  .map((match) => match[1].trim())
  .filter((name) => statSync(name).isFile()); // The list also names folders.
if (!files.includes('pnpm-lock.yaml')) throw new Error(`Could not read the list of files:\n${output.slice(0, 1000)}`);

const folder = mkdtempSync(path.join(tmpdir(), 'storepulse-build-'));
const run = (command) =>
  execSync(command, { cwd: folder, stdio: 'inherit', env: { ...process.env, CI: 'true', TURBO_FORCE: 'true' } });

try {
  for (const file of files) cpSync(file, path.join(folder, file));
  console.log(`Copied the ${files.length} files that would be uploaded.`);
  run('pnpm install --frozen-lockfile');
  run('pnpm run build');

  const undeclared = path.join(folder, 'node_modules/.pnpm/node_modules');
  if (!existsSync(undeclared)) throw new Error('pnpm has moved its folder of undeclared packages. Update this check.');
  rmSync(undeclared, { recursive: true });
  // The type checker skips files it has already checked, unless its notes are removed.
  rmSync(path.join(folder, 'apps/portal/node_modules/.tmp'), { recursive: true, force: true });
  run('pnpm --filter @storepulse/portal run typecheck');
  console.log('\nThe build and the types work with only the uploaded files.');
} catch (error) {
  console.error(`\nThe check failed, so don't deploy yet. ${error.message}`);
  process.exitCode = 1;
} finally {
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}
