const fs = require('fs');
const target = process.argv[2];
const before = fs.readFileSync(target, 'utf8');
const from = "page.$$eval('[data-mount]', list => list.map(g => {";
const to = "page.$$eval('[data-mount-kind]', list => list.map(g => {";
if (before.split(from).length !== 2) throw new Error('target substring must occur exactly once');
const after = before.replace(from, to);
fs.writeFileSync(target, after, 'utf8');
console.log('replaced; bytes ' + Buffer.byteLength(before) + ' -> ' + Buffer.byteLength(after));
