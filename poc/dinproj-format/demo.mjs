// Manual demo for the DINPROJ PoC: pack the example project, write the archive
// with the atomic host helper (temp -> fsync -> rename, backup), read it back,
// show preserved payload entries, and verify the round trip through the real
// parseProject.
//
// Run: node poc/dinproj-format/demo.mjs

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadModel } from './load-model.mjs';
import { writeFileAtomic } from './host-write.mjs';
import { packDinproj, unpackDinproj, inspectDinproj } from './src/dinproj.ts';

const m = await loadModel();
const parseProject = (text) => m.parseProject(text);
const project = m.exampleProject();

const { bytes } = await packDinproj(project, {
  parseProject,
  extraFiles: { 'assets/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' },
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dinproj-poc-'));
const target = path.join(dir, 'demo.dinproj');
writeFileAtomic(target, bytes);

const readBack = new Uint8Array(fs.readFileSync(target));
const info = await inspectDinproj(readBack);
const { project: restored, preserved } = await unpackDinproj(readBack, { parseProject });
const equal = JSON.stringify(restored) === JSON.stringify(parseProject(JSON.stringify(project)));

console.log('manifest       :', JSON.stringify(info.manifest));
console.log('entries        :', info.entries.join(', '));
console.log('preserved      :', preserved.map((entry) => entry.name + ' (' + entry.compressed.length + ' B)').join(', ') || '-');
console.log('archive bytes  :', bytes.length);
console.log('project bytes  :', info.projectBytes);
console.log('roundtrip equal:', equal);

// A second save must keep the previous archive as .bak (recovery path).
writeFileAtomic(target, bytes);
console.log('backup created :', fs.existsSync(target + '.bak'));

fs.rmSync(dir, { recursive: true, force: true });
if (!equal) process.exitCode = 1;
