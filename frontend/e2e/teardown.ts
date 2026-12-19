// Runs once after every Playwright run. On a failure Playwright writes test-results/**/error-context.md with an
// aria snapshot of the page, which includes the values typed into inputs (sign-in passwords). Delete the whole
// folder so no such file stays on disk; failures are read from the list reporter output instead.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export default function teardown(): void {
  rmSync(fileURLToPath(new URL('../test-results', import.meta.url)), { recursive: true, force: true });
}
