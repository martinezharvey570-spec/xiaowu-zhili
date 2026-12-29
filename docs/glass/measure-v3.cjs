// Third-round baseline measurement (gzip per local file, same algorithm as review-2da1772/measure-v3.cjs).
// Usage: node docs/glass/measure-v3.cjs   (run from repository root; read-only)
const fs = require('node:fs'), zlib = require('node:zlib'), assert = require('node:assert/strict');
const read = p => fs.readFileSync('frontend/' + p);
const d = 'studydesk/';
const get = p => JSON.parse(read(d + p));
const html = read(d + 'index.html').toString();
const m = JSON.parse(html.match(/id="sd-boot-manifest"[^>]*>(.*?)<\/script>/)[1]);
const gz = v => zlib.gzipSync(v).length;
const size = f => gz(read(f));
const total = arr => arr.reduce((acc, f) => acc + size(f), 0);
const assets = (prefix = '') => [prefix + 'index.html', ...Array.from(read(prefix + 'index.html').toString().matchAll(/(?:src|href)="([\w.-]+\.(?:css|js))(?:\?[^"]*)?"/g), r => prefix + r[1])];
const home = assets(), desk = assets(d);
const files = Object.fromEntries([...home, ...desk].map(f => [f, size(f)]));
const full = read(d + 'data/subjects.js').toString();
const source = JSON.parse(full.slice(full.indexOf('['), full.lastIndexOf(']') + 1));
assert.equal(m.subjects.length, source.length);
const subjects = m.subjects.map((s, i) => {
  const meta = get(s.catalog), orig = source[i];
  const entries = Object.values(s.qb || {}), chapters = Object.values(s.kb || {});
  const qs = entries.flatMap(x => get(x.path).questions);
  const kb = chapters.map(x => get(x.path));
  assert.equal(s.id, orig.id);
  assert.deepEqual(qs, orig.questions);
  assert.deepEqual(kb, orig.knowledgeBase || []);
  assert.deepEqual(meta.questions.map(q => q.id), qs.map(q => q.id));
  const shell = total(desk), catalog = size(d + s.catalog);
  const sizes = entries.map(e => size(d + e.path));
  const kbSearch = s.searchKb ? size(d + s.searchKb) : 0;
  const qSearch = s.searchQ ? size(d + s.searchQ) : 0;
  return {
    id: s.id, questions: qs.length, blocks: entries.length,
    tinyBlocks: sizes.filter(v => v < 3072).length, chapters: kb.length,
    catalog, overview: shell + catalog,
    firstChapter: chapters.length ? size(d + chapters[0].path) : 0,
    search: kbSearch + qSearch, searchKb: kbSearch, searchQ: qSearch
  };
});
const sum = k => subjects.reduce((n, s) => n + s[k], 0);
console.log(JSON.stringify({
  unit: 'gzip bytes per local file, includes CRLF where present',
  home: total(home), deskShell: total(desk), homeCSS: total(home.filter(f => f.endsWith('.css'))),
  files, subjects,
  totals: { questions: sum('questions'), chapters: sum('chapters'), blocks: sum('blocks'), tiny: sum('tinyBlocks') }
}, null, 2));
