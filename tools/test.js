#!/usr/bin/env node
// Each type's examples/*.json through its codec under Node (harness.js):
//   node tools/test.js            every type
//   node tools/test.js types/plug one
// The format is pulzr-codec test's: {fn, input, expect}, where expect states
// only what matters.

const fs = require('node:fs');
const path = require('node:path');
const { load, ROOT } = require('./harness');

function matches(want, got) {
  if (want && typeof want === 'object' && !Array.isArray(want)) {
    return got && typeof got === 'object' && Object.keys(want).every((k) => k in got && matches(want[k], got[k]));
  }
  if (Array.isArray(want)) return Array.isArray(got) && want.length === got.length && want.every((w, i) => matches(w, got[i]));
  return want === got;
}

const dirs = process.argv.length > 2 ? process.argv.slice(2).map((d) => path.resolve(d))
  : fs.readdirSync(path.join(ROOT, 'types')).map((t) => path.join(ROOT, 'types', t));
let failed = 0, ran = 0;
for (const dir of dirs) {
  const codec = load(dir);
  const exdir = path.join(dir, 'examples');
  for (const name of fs.readdirSync(exdir).filter((f) => f.endsWith('.json')).sort()) {
    const ex = JSON.parse(fs.readFileSync(path.join(exdir, name), 'utf8'));
    const got = JSON.parse(JSON.stringify(codec[ex.fn || 'encodeDownlink'](ex.input)));
    ran++;
    if (matches(ex.expect, got)) console.log(`ok    ${path.basename(dir)}/${name}`);
    else { failed++; console.log(`FAIL  ${path.basename(dir)}/${name}\n  want ${JSON.stringify(ex.expect)}\n  got  ${JSON.stringify(got)}`); }
  }
}
console.log(`${ran - failed} of ${ran} examples pass`);
process.exit(failed ? 1 : 0);
