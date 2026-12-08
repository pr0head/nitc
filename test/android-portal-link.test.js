import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const javaTool = (name) => process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', name) : name;

test('native parser routes Netgress and public mirror links to map fragments', async (t) => {
  const classes = await mkdtemp(join(tmpdir(), 'nitc-portal-links-'));
  t.after(() => rm(classes, { recursive: true, force: true }));
  await run(javaTool('javac'), [
    '--release', '8', '-d', classes,
    fileURLToPath(new URL('../android/app/src/main/java/io/github/pr0head/nitc/PortalLink.java', import.meta.url)),
    fileURLToPath(new URL('./java/io/github/pr0head/nitc/PortalLinkChecks.java', import.meta.url)),
  ], { timeout: 30000 });
  const { stdout } = await run(javaTool('java'), ['-cp', classes, 'io.github.pr0head.nitc.PortalLinkChecks'], { timeout: 30000 });
  assert.match(stdout, /Portal link checks passed/);
});
