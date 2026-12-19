// ALPHA8-J2-B · публичная точка входа проектного уровня DIN Studio.
//
// Проект — один переносимый документ: контейнер DINPROJ v3 (манифест v2),
// project.json с реестром оборудования и документы модулей. Реестр оборудования
// не дублирует размещение: устройства и провода остаются в документах щитов.
export * from './types';
export {
  graphicsHash, graphicsAsset, modelSnapshot, buildProjectEquipment,
  emptyProjectEquipment, resolveProjectEquipment, validateProjectEquipment,
  artworkImage,
} from './equipment';
export {
  createProjectFile, parseProjectFile, serializeProjectFile, projectModules,
  validateProjectAgainstDocuments, assertModulesMatchManifest,
} from './document';
export type {
  ProjectDocumentRef, ProjectBoardContent, ProjectBoardDocument,
} from './document';
export {
  packProjectV3, unpackProjectV3, parseManifestV3, buildRelations, documentPath,
} from './container';
export type {
  PackProjectV3Input, ProjectDocumentPayload, UnpackedProjectV3, ProjectManifestV3,
  ProjectDocumentRecord, ProjectAttachmentRecord, ProjectRecord, RelationsRecord,
} from './container';
export {
  DINPROJ_CONTAINER_VERSION, DINPROJ_MANIFEST_VERSION, DINPROJ_PROJECT_PATH,
  DINPROJ_RELATIONS_PATH, PROJECT_SCHEMA, PROJECT_SCHEMA_VERSION,
} from './types';
