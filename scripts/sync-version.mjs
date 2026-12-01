import { readFile, writeFile } from 'node:fs/promises';

const packageJson = JSON.parse(await readFile('package.json', 'utf8'));
const version = packageJson.version;
const checkOnly = process.argv.includes('--check');

const lockPath = 'package-lock.json';
const packageLock = JSON.parse(await readFile(lockPath, 'utf8'));
const manifestPath = 'public/manifest.json';
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const protocolPath = 'src/shared/protocol.ts';
const protocol = `// The version the side panel and the page compare when they connect. Written by scripts/sync-version.mjs.\nexport const CONTENT_VERSION = '${version}';\n`;

const mismatches = [];
if (packageLock.version !== version || packageLock.packages?.['']?.version !== version) mismatches.push(lockPath);
if (manifest.version !== version) mismatches.push(manifestPath);
if ((await readFile(protocolPath, 'utf8')).replace(/\r\n/g, '\n') !== protocol) mismatches.push(protocolPath);

if (checkOnly) {
  if (mismatches.length) {
    throw new Error(`Version ${version} is not synced to: ${mismatches.join(', ')}. Run npm run version.`);
  }
} else {
  packageLock.version = version;
  packageLock.packages[''].version = version;
  await writeFile(lockPath, `${JSON.stringify(packageLock, null, 2)}\n`);
  manifest.version = version;
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(protocolPath, protocol);
  console.log(`Synced extension version ${version}.`);
}
