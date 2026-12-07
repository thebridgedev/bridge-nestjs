import { Logger } from '@nestjs/common';

const said = new Set<string>();

/**
 * Says once per process that an old name still works but goes in the next
 * major version, and which name replaces it (the naming table, TBP-840).
 * Nothing else changes: the old name does exactly what the new one does.
 */
export function deprecated(old: string, now: string): void {
  if (said.has(old)) return;
  said.add(old);
  new Logger('Bridge').warn(`${old} is deprecated and goes in the next major version: use ${now}. It still works the same.`);
}

/** For tests: forget what was said, so each test sees its own warning. */
export function forgetDeprecations(): void {
  said.clear();
}
