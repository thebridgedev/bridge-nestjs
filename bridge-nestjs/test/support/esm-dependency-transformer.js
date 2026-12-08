// Jest transformer for the unit tests (TBP-1188). Not shipped: test setup only.
//
// The tests run in Jest's CommonJS runner. Some dependencies ship only as ES
// modules: auth-core, jose and, from NestJS 12 on, @nestjs/*. ts-jest turns
// their `import`/`export` into `require`, but `import.meta` has no CommonJS
// form and is a syntax error there. NestJS 12 uses `import.meta.url` (to build
// a `createRequire`), so before ts-jest runs, a dependency's `import.meta.url`
// becomes the same file URL built from `__filename`. Our own source is left
// as it is. NestJS 10 and 11 ship CommonJS and are not transformed at all.
const tsJest = require('ts-jest');

const IMPORT_META_URL = /\bimport\.meta\.url\b/g;
const FILE_URL = "require('url').pathToFileURL(__filename).href";

function rewriteImportMeta(source, filePath) {
  if (!/[\\/]node_modules[\\/]/.test(filePath)) return source;
  return source.replace(IMPORT_META_URL, FILE_URL);
}

function createTransformer(tsJestConfig) {
  const inner = (tsJest.default ?? tsJest).createTransformer(tsJestConfig);
  return {
    canInstrument: inner.canInstrument,
    process: (source, filePath, options) =>
      inner.process(rewriteImportMeta(source, filePath), filePath, options),
    getCacheKey: (source, filePath, options) =>
      inner.getCacheKey(rewriteImportMeta(source, filePath), filePath, options),
  };
}

module.exports = { createTransformer, rewriteImportMeta };
