/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testMatch: ['**/*.spec.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.spec.ts', '!src/index.ts'],
  // auth-core, jose and NestJS 12 (@nestjs/*) are native ESM. Jest's CommonJS
  // runner loads them once ts-jest transforms their `.js` files too, they are
  // not skipped in node_modules (any install layout, including bun's
  // `.bun/<name>@<ver>`), and auth-core's internal `.js` subpath imports
  // resolve. The wrapper around ts-jest turns a dependency's `import.meta.url`
  // into CommonJS (TBP-1188); NestJS 10 and 11 are CommonJS and load as they
  // are. CI runs this suite on NestJS 10, 11 and 12 (test-install.yml).
  transform: {
    '^.+\\.[jt]sx?$': [
      '<rootDir>/test/support/esm-dependency-transformer.js',
      { useESM: false, tsconfig: '<rootDir>/tsconfig.spec.json' },
    ],
  },
  transformIgnorePatterns: ['node_modules/(?!.*(@nebulr-group[+/]bridge-auth-core|jose[@/]|@nestjs[+/]))'],
  moduleNameMapper: {
    '^@nebulr-group/bridge-auth-core/(.*)\\.js$': '@nebulr-group/bridge-auth-core/$1',
  },
};
