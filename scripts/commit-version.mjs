import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const files = ['package.json', 'package-lock.json', 'public/manifest.json', 'src/shared/protocol.ts'];

const result = spawnSync('git', ['commit', '-m', `release: v${version}`, '--', ...files], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
