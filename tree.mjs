// run from the repo root: node tree.mjs
import { readdirSync, writeFileSync } from 'node:fs';

const walk = (dir, name) => ({
  name,
  children: readdirSync(dir, { withFileTypes: true })
    .filter(e => !e.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(e => e.isDirectory() ? walk(`${dir}/${e.name}`, e.name) : { name: e.name }),
});

writeFileSync('tree.json', JSON.stringify(walk('assets', 'assets'), null, 2));
console.log('wrote tree.json');