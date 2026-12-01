// Packs dist into the ZIP the Chrome Web Store takes: releases/pleat-reader-chrome-vX.Y.Z.zip.
// Usage: node scripts/package-release.mjs [output directory]. Run `npm run build` first.
// A plain ZIP writer: deflated files, UTF-8 names and a fixed date, so the same dist gives the same ZIP.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const { name, version } = JSON.parse(await readFile('package.json', 'utf8'));
const source = resolve('dist');
const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'));
if (manifest.version !== version)
  throw new Error(`dist has version ${manifest.version}; expected ${version}. Run npm run build first.`);

const entries = (await readdir(source, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => relative(source, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();

const UTF8_NAMES = 0x0800;
const DEFLATE = 8;
const STORE = 0;
// 1 January 1980, the earliest date a ZIP can hold, in MS-DOS format.
const DOS_DATE = 0x0021;
const DOS_TIME = 0;

const locals = [];
const centrals = [];
let offset = 0;
for (const path of entries) {
  const data = await readFile(join(source, path));
  const deflated = deflateRawSync(data, { level: 9 });
  const method = deflated.length < data.length ? DEFLATE : STORE;
  const body = method === DEFLATE ? deflated : data;
  const fileName = Buffer.from(path, 'utf8');
  const fields = { method, crc: crc32(data), packed: body.length, size: data.length, nameLength: fileName.length };

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  writeShared(local, 6, fields);
  locals.push(local, fileName, body);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  writeShared(central, 8, fields);
  central.writeUInt32LE(offset, 42);
  centrals.push(central, fileName);

  offset += local.length + fileName.length + body.length;
}

const directory = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(entries.length, 8);
end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(directory.length, 12);
end.writeUInt32LE(offset, 16);

const outDir = resolve(process.argv[2] ?? 'releases');
const file = join(outDir, `${name}-chrome-v${version}.zip`);
await mkdir(outDir, { recursive: true });
await writeFile(file, Buffer.concat([...locals, directory, end]));
console.log(`Packed ${entries.length} files into ${relative(process.cwd(), file)}`);

/** The fields local and central headers share, from the flags to the name's length. */
function writeShared(header, at, { method, crc, packed, size, nameLength }) {
  header.writeUInt16LE(UTF8_NAMES, at);
  header.writeUInt16LE(method, at + 2);
  header.writeUInt16LE(DOS_TIME, at + 4);
  header.writeUInt16LE(DOS_DATE, at + 6);
  header.writeUInt32LE(crc, at + 8);
  header.writeUInt32LE(packed, at + 12);
  header.writeUInt32LE(size, at + 16);
  header.writeUInt16LE(nameLength, at + 20);
}
