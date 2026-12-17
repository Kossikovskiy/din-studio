// ALPHA8-J · публичная точка входа общей библиотеки для модулей приложения.
export * from './types';
export {
  LIBRARY_REVISION, buildLibraryIndex, getLibraryIndex, getLibraryRecord,
  findBySku, getRepresentation, createInstance, serializeInstance, readInstance,
  resolveInstance, applyConfirmedPatches, libraryContract,
} from './unified-library';
