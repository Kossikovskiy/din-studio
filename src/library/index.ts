// ALPHA8-J · публичная точка входа общей библиотеки для модулей приложения.
export * from './types';
export {
  LIBRARY_CONTRACT_VERSION, buildLibraryIndex, getLibraryIndex, invalidateLibraryIndex, getLibraryRecord,
  findBySku, lookupBySku, getRepresentation, createInstance, serializeInstance, readInstance,
  resolveInstance, applyConfirmedPatches, libraryContract,
} from './unified-library';
export {
  sharedLibrary, sharedCatalogReader, libraryEquipmentCandidates,
  resolveCatalogEntry, invalidateSharedLibrary,
} from './app-integration';
