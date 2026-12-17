// ALPHA8-J2-B · загрузчик прикладного файла DINPROJ v3 для Node-тестов.
//
// Собирает цепочку «редактор → библиотека → проектный реестр → контейнер →
// прикладной файл» через type stripping, без сборки React. Все модули
// используют один экземпляр `src/model.ts`, поэтому `parseProject` из теста и
// `getLibraryIndex()` из app-file видят один и тот же каталог.

import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const srcRoot = new URL('../src/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, srcRoot), 'utf8');
const equipment = read('equipment-library.json');
const terminals = read('terminal-catalog.json');
const asData = source => 'data:text/javascript;base64,'
  + Buffer.from(stripTypeScriptTypes(source, { mode: 'strip' })).toString('base64');

export async function loadAppV3() {
  const canonicalUrl = asData(read('shared/canonical.ts'));
  const shaUrl = asData(read('shared/sha256.ts'));
  const libraryTypesUrl = asData(read('library/types.ts'));
  const projectTypesUrl = asData(read('project/types.ts'));
  const pocUrl = asData(fs.readFileSync(
    new URL('../poc/dinproj-format/src/dinproj.ts', import.meta.url), 'utf8'));

  const modelUrl = asData(read('model.ts')
    .replace("import equipmentLibrary from './equipment-library.json';", `const equipmentLibrary = ${equipment};`)
    .replace("import terminalCatalogData from './terminal-catalog.json';", `const terminalCatalogData = ${terminals};`));
  const overlayUrl = asData(read('library/project-overlay.ts'));
  const libraryUrl = asData(read('library/unified-library.ts')
    .replace("import equipmentLibrary from '../equipment-library.json';", `const equipmentLibrary = ${equipment};`)
    .replace("import * as editor from '../model';", `import * as editor from '${modelUrl}';`)
    .replace("from '../shared/canonical'", `from '${canonicalUrl}'`)
    .replaceAll("from './types'", `from '${libraryTypesUrl}'`));
  const equipmentUrl = asData(read('project/equipment.ts')
    .replace("from '../shared/canonical'", `from '${canonicalUrl}'`)
    .replaceAll("from './types'", `from '${projectTypesUrl}'`));
  const documentUrl = asData(read('project/document.ts')
    .replace("from './equipment'", `from '${equipmentUrl}'`)
    .replaceAll("from './types'", `from '${projectTypesUrl}'`));
  const containerUrl = asData(read('project/container.ts')
    .replaceAll("from '../../poc/dinproj-format/src/dinproj.ts'", `from '${pocUrl}'`)
    .replace("from '../shared/sha256'", `from '${shaUrl}'`)
    .replace("from './document'", `from '${documentUrl}'`)
    .replaceAll("from './types'", `from '${projectTypesUrl}'`));
  const appFileUrl = asData(read('project/app-file.ts')
    .replaceAll("from './types'", `from '${projectTypesUrl}'`)
    .replace("from './document'", `from '${documentUrl}'`)
    .replace("from './equipment'", `from '${equipmentUrl}'`)
    .replace("from './container'", `from '${containerUrl}'`)
    .replace("from '../library/unified-library'", `from '${libraryUrl}'`)
    .replace("from '../library/project-overlay'", `from '${overlayUrl}'`));

  const editor = await import(modelUrl);
  const canonical = await import(canonicalUrl);
  const projectDoc = await import(documentUrl);
  const equip = await import(equipmentUrl);
  const container = await import(containerUrl);
  const library = await import(libraryUrl);
  const overlay = await import(overlayUrl);
  const app = await import(appFileUrl);
  return { editor, app, projectDoc, equip, container, library, overlay, canonical };
}
