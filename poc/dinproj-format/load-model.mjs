// Loads the existing editor model (src/model.ts) in plain Node without a build
// step, reusing the same technique as tests/model.test.mjs: read the TypeScript
// source, inline the JSON imports, strip types and import via a data: URL.
//
// Shared by the DINPROJ PoC demo and tests so they exercise the real
// parseProject (validation + legacy migration) rather than a stub.

import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

export async function loadModel() {
  const source = fs
    .readFileSync(new URL('../../src/model.ts', import.meta.url), 'utf8')
    .replace(
      "import equipmentLibrary from './equipment-library.json';",
      'const equipmentLibrary = ' + fs.readFileSync(new URL('../../src/equipment-library.json', import.meta.url), 'utf8') + ';',
    )
    .replace(
      "import terminalCatalogData from './terminal-catalog.json';",
      'const terminalCatalogData = ' + fs.readFileSync(new URL('../../src/terminal-catalog.json', import.meta.url), 'utf8') + ';',
    );
  const js = stripTypeScriptTypes(source, { mode: 'strip' });
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}
