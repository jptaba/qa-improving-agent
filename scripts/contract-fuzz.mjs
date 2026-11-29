// Property-based contract run (REQ-160): Schemathesis against the frozen OpenAPI contract.
// Requires Schemathesis 4.x (`pip install schemathesis`) and the AUT running (`npm run aut`).
// Usage: npm run contract:fuzz [-- extra schemathesis args]
import { spawnSync } from 'node:child_process';

const API = process.env.API_URL || 'http://localhost:8091';
const SCHEMA = 'requirements/openapi/products.yaml';

const health = await fetch(`${API}/__aut/health`).catch(() => null);
if (!health?.ok) {
  console.error(`AUT not reachable at ${API}. Start it with \`npm run aut\`.`);
  process.exit(2);
}

// Three checks are left out. None is about what REQ-160 freezes (the responses of two GET operations):
//   negative_data_rejection:  Toolshop ignores a malformed `page` (e.g. page=true) and serves page 1.
//   unsupported_method:       its nginx answers TRACE with 405 but no `Allow` header (RFC 9110).
//   allow_header_conformance: the contract is a trimmed subset, so the POST/QUERY methods Toolshop really
//                             supports on /products look "undocumented".
// The first two are app findings, recorded in escalations/2026-11-29T0702-api-input-strictness.yml.
const EXCLUDED = ['negative_data_rejection', 'unsupported_method', 'allow_header_conformance'];
const args = ['--config-file', 'scripts/schemathesis.toml', 'run', SCHEMA, '--url', API, '--checks', 'all', '--exclude-checks', EXCLUDED.join(','), ...process.argv.slice(2)];
console.log(`schemathesis ${args.join(' ')}`);
// `python -m` works even when pip's Scripts folder is not on PATH (common on Windows user installs).
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const r = spawnSync(python, ['-m', 'schemathesis.cli', ...args], { stdio: 'inherit' });
if (r.error) {
  console.error('Could not start schemathesis. Install it with `pip install schemathesis`.');
  process.exit(2);
}
process.exit(r.status ?? 1);
