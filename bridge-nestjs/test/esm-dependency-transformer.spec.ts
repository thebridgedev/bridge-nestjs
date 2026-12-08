// TBP-1188: the unit tests load NestJS 12, which ships only as ES modules.
import { join } from 'path';
import { pathToFileURL } from 'url';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { rewriteImportMeta, createTransformer } = require('./support/esm-dependency-transformer.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const jestConfig = require('../jest.config.js');

describe('test setup for ES-module-only dependencies (TBP-1188)', () => {
  const dep = '/repo/node_modules/@nestjs/common/utils/load-package.util.js';

  it("turns a dependency's import.meta.url into the file's own URL", () => {
    const out: string = rewriteImportMeta('createRequire(import.meta.url)(name);', dep);
    expect(out).toBe("createRequire(require('url').pathToFileURL(__filename).href)(name);");
    expect(out).not.toContain('import.meta');
  });

  it('gives the same URL that import.meta.url would', () => {
    const file = join(__dirname, 'node_modules', 'x.js');
    const expr: string = rewriteImportMeta('import.meta.url', file);
    // eslint-disable-next-line no-new-func
    const url = new Function('require', '__filename', `return ${expr};`)(require, file);
    expect(url).toBe(pathToFileURL(file).href);
  });

  it('works with a Windows path and leaves our own source alone', () => {
    expect(rewriteImportMeta('import.meta.url', 'C:\\app\\node_modules\\@nestjs\\core\\x.js')).not.toContain('import.meta');
    expect(rewriteImportMeta('import.meta.url', '/repo/src/bridge.module.ts')).toBe('import.meta.url');
  });

  it('compiles a NestJS 12 style ES module to CommonJS Jest can run', () => {
    const transformer = createTransformer({ useESM: false, tsconfig: join(__dirname, '..', 'tsconfig.spec.json') });
    const src = "import { createRequire } from 'module';\nexport const req = createRequire(import.meta.url);\n";
    const out = transformer.process(src, dep, {
      config: { cwd: join(__dirname, '..'), rootDir: join(__dirname, '..'), testMatch: [], testRegex: [], globals: {}, moduleFileExtensions: ['js', 'ts'] },
      cacheFS: new Map(),
      transformerConfig: {},
      supportsStaticESM: false,
      supportsDynamicImport: false,
      supportsExportNamespaceFrom: false,
      supportsTopLevelAwait: false,
      instrument: false,
    });
    const code: string = typeof out === 'string' ? out : out.code;
    expect(code).not.toContain('import.meta');
    expect(code).toContain('exports.req');
  });

  it('transforms @nestjs, auth-core and jose in node_modules, and nothing else there', () => {
    const [pattern] = jestConfig.transformIgnorePatterns as string[];
    const ignored = (p: string) => new RegExp(pattern).test(p);
    expect(ignored('/r/node_modules/@nestjs/common/index.js')).toBe(false);
    expect(ignored('/r/node_modules/.bun/@nestjs+core@12.0.0/node_modules/@nestjs/core/index.js')).toBe(false);
    expect(ignored('/r/node_modules/@nebulr-group/bridge-auth-core/dist/index.js')).toBe(false);
    expect(ignored('/r/node_modules/jose/dist/index.js')).toBe(false);
    expect(ignored('/r/node_modules/rxjs/dist/cjs/index.js')).toBe(true);
    expect(ignored('/r/node_modules/express/index.js')).toBe(true);
  });

  it('uses this transformer for every file', () => {
    const [[, entry]] = Object.entries(jestConfig.transform as Record<string, [string, unknown]>);
    expect(entry[0]).toBe('<rootDir>/test/support/esm-dependency-transformer.js');
  });
});
