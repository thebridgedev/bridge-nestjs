import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Supported versions (TBP-825): what the READMEs say bridge-nestjs supports is what its peer and engine ranges allow.
 * CI installs and boots the packed package on every NestJS major in the range before a publish (test-install.yml).
 */
const PACKAGE = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')) as {
  peerDependencies: Record<string, string>;
  engines: { node: string };
};

/** The majors a caret range allows: `^10.0.0 || ^11.0.0` -> [10, 11]. */
export function majorsOf(range: string): number[] {
  return range.split('||').map((part) => {
    const match = /^\^(\d+)\.\d+\.\d+$/.exec(part.trim());
    if (match === null) throw new Error(`"${part.trim()}" is not a caret range; say in the README what it allows and teach this test`);
    return Number(match[1]);
  });
}

const spoken = (majors: number[]) => (majors.length === 1 ? String(majors[0]) : `${majors.slice(0, -1).join(', ')} and ${majors.at(-1)}`);

/** The line the READMEs must carry, worked out from package.json. */
export function supportedLine(peers: Record<string, string>, node: string): string {
  const common = peers['@nestjs/common'];
  const core = peers['@nestjs/core'];
  if (common === undefined || core === undefined) throw new Error('bridge-nestjs peers on @nestjs/common and @nestjs/core');
  if (spoken(majorsOf(common)) !== spoken(majorsOf(core))) throw new Error('@nestjs/common and @nestjs/core must allow the same majors');
  const minimum = /^>=(\d+)\.(\d+)\.0$/.exec(node);
  if (minimum === null) throw new Error(`engines.node "${node}" is not ">=x.y.0"; teach this test`);
  return `**Supported versions:** NestJS ${spoken(majorsOf(common))}, on Node ${minimum[1]}.${minimum[2]} or later (peer ranges \`@nestjs/common ${common}\`, \`@nestjs/core ${core}\`; \`engines.node ${node}\`).`;
}

describe('supported versions', () => {
  it('works the line out from the ranges', () => {
    expect(supportedLine({ '@nestjs/common': '^10.0.0 || ^11.0.0', '@nestjs/core': '^10.0.0 || ^11.0.0' }, '>=20.19.0')).toBe(
      '**Supported versions:** NestJS 10 and 11, on Node 20.19 or later (peer ranges `@nestjs/common ^10.0.0 || ^11.0.0`, `@nestjs/core ^10.0.0 || ^11.0.0`; `engines.node >=20.19.0`).',
    );
    expect(() => majorsOf('>=10')).toThrow(/not a caret range/);
  });

  it.each([['README.md', join(PACKAGE, 'README.md')], ['the repo README', join(PACKAGE, '..', 'README.md')]])(
    '%s states the range package.json allows',
    (_name, path) => {
      expect(readFileSync(path, 'utf8')).toContain(supportedLine(pkg.peerDependencies, pkg.engines.node));
    },
  );
});
