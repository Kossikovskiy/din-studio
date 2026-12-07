// Manual demo for the DINPROJ PoC: pack the example project, write the archive
// to a temp directory using a write-then-rename (atomic) pattern, read it back,
// and verify the round trip through the real parseProject.
//
// Run: node poc/dinproj-format/demo.mjs

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadModel } from './load-model.mjs';
import { packDinproj, unpackDinproj, inspectDinproj } from './src/dinproj.ts';

const m = await loadModel();
const parseProject = (text) => m.parseProject(text);
const project = m.exampleProject();

const { bytes } = await packDinproj(project, { parseProject });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dinproj-poc-'));
const target = path.join(dir, 'demo.dinproj');
const temp = target + '.tmp';

// Atomic-ish host write: write full temp file, fsync, then rename in place.
const fd = fs.openSync(temp, 'w');
fs.writeSync(fd, bytes);
fs.fsyncSync(fd);
fs.closeSync(fd);
fs.renameSync(temp, target);

const readBack = new Uint8Array(fs.readFileSync(target));
const info = await inspectDinproj(readBack);
const { project: restored } = await unpackDinproj(readBack, { parseProject });
const equal = JSON.stringify(restored) === JSON.stringify(parseProject(JSON.stringify(project)));

console.log('manifest      :', JSON.stringify(info.manifest));
console.log('entries       :', info.entries.join(', '));
console.log('archive bytes :', bytes.length);
console.log('project bytes :', info.projectBytes);
console.log('roundtrip equal:', equal);

fs.rmSync(dir, { recursive: true, force: true });
if (!equal) process.exitCode = 1;
