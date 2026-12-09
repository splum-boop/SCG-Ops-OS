import { readdir, readFile, stat } from 'fs/promises';
import path from 'path';

const root = path.resolve('dist');

const rules = [
  { name: 'Airtable API host', re: /api\.airtable\.com/ },
  { name: 'VITE_AIRTABLE env reference', re: /VITE_AIRTABLE/ },
  { name: 'AIRTABLE_TOKEN name', re: /AIRTABLE_TOKEN/ },
  { name: 'get-token function', re: /get-token/ },
  { name: 'Bearer credential', re: /Bearer\s+[A-Za-z0-9._-]{8,}/ },
  { name: 'Airtable personal access token', re: /pat[A-Za-z0-9]{14,}\.[A-Za-z0-9]{10,}/ },
  { name: 'Airtable base id', re: /\bapp[A-Za-z0-9]{14}\b/ },
  { name: 'Airtable table id', re: /\btbl[A-Za-z0-9]{14}\b/ },
];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else files.push(full);
  }
  return files;
}

const info = await stat(root).catch(() => null);
if (!info || !info.isDirectory()) {
  console.error('check-bundle: dist/ is missing. Run vite build first.');
  process.exit(1);
}

const files = await walk(root);
const failures = [];

for (const file of files) {
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text == null) continue;
  for (const rule of rules) {
    if (rule.re.test(text)) {
      failures.push(`${path.relative(root, file)}: ${rule.name}`);
    }
  }
}

if (failures.length) {
  console.error('Built files still expose Airtable credentials or direct API access:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-bundle: scanned ${files.length} file(s) in dist/, no Airtable token or direct API access.`);
