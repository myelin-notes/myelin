#!/usr/bin/env node
// Builds myelin-core for web views from the revision that src-tauri/Cargo.lock pins. The result is
// committed, because the website is built where neither Rust nor myelin-rs is available.
// Does nothing when it is up to date. With --check, fails instead of building.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cwd = path.join(root, 'src-tauri');
const targetDir = path.resolve(cwd, process.env.CARGO_TARGET_DIR ?? 'target');
const generated = path.join(root, 'packages/editor/src/canvas-core/generated');
const stamp = path.join(generated, 'source.sha256');
const target = 'wasm32-unknown-unknown';

/** Covers the sources of everything outside crates.io, and the versions of the rest. */
function sourceHash() {
  const args = ['metadata', '--format-version', '1'];
  const { packages, resolve } = JSON.parse(
    execFileSync('cargo', [...args, '--filter-platform', target], {
      cwd,
      maxBuffer: 1 << 28,
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  );
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const byId = new Map(packages.map((entry) => [entry.id, entry]));
  const used = new Set([packages.find((p) => p.name === 'canvas-wasm').id]);
  for (const id of used) {
    for (const dep of nodes.get(id).deps) {
      if (dep.dep_kinds.some(({ kind }) => kind !== 'dev')) {
        used.add(dep.pkg);
      }
    }
  }
  const lines = [...used].map((id) => {
    const { name, version, source, manifest_path } = byId.get(id);
    if (source?.startsWith('registry+')) {
      return `${name} ${version}`;
    }
    const directory = path.dirname(manifest_path);
    const files = readdirSync(path.join(directory, 'src'), { recursive: true })
      .filter((file) => file.endsWith('.rs'))
      .map((file) => path.join('src', file));
    const hash = createHash('sha256');
    for (const file of ['Cargo.toml', ...files.sort()]) {
      const text = readFileSync(path.join(directory, file), 'utf8');
      hash.update(`${file.replaceAll('\\', '/')}\0`);
      hash.update(`${text.replaceAll('\r\n', '\n')}\0`);
    }
    return `${name} ${hash.digest('hex')}`;
  });
  return createHash('sha256').update(lines.sort().join('\n')).digest('hex');
}

const hash = sourceHash();
if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === hash) {
  process.exit();
}
if (process.argv.includes('--check')) {
  console.error(
    'The committed canvas module is not built from the pinned core. Run `yarn build:canvas` and commit the result.',
  );
  process.exit(1);
}

const cargo = (args, env = {}) =>
  execFileSync('cargo', args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
cargo(
  [
    'build',
    '-p',
    'canvas-wasm',
    '--lib',
    '--profile',
    'canvas-wasm',
    '--target',
    target,
  ],
  // Panic messages hold source paths, and the result is public.
  { RUSTFLAGS: `--remap-path-prefix=${homedir()}=/build` },
);
cargo([
  'run',
  '-q',
  '-p',
  'canvas-wasm',
  '--bin',
  'canvas-bindgen',
  '--',
  path.join(targetDir, target, 'canvas-wasm', 'canvas_wasm.wasm'),
  generated,
]);
writeFileSync(stamp, `${hash}\n`);
