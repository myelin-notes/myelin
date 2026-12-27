#!/usr/bin/env node
// Builds myelin-core for web views from the revision that src-tauri/Cargo.lock pins. The result is
// committed, because the website is built where Rust is not available.
//   (no option)        builds when something it is made from changed
//   --check            fails instead of building, and when Cargo.lock does not match the pin
//   --check-committed  the part of --check that needs no Rust, for the website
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
const profile = 'canvas-wasm';
const cargoHome = process.env.CARGO_HOME ?? path.join(homedir(), '.cargo');
const outputs = [
  'canvas_wasm.d.ts',
  'canvas_wasm.js',
  'canvas_wasm_bg.wasm',
  'canvas_wasm_bg.wasm.d.ts',
];

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function hashPackage(directory) {
  const files = readdirSync(path.join(directory, 'src'), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) =>
      path.relative(directory, path.join(entry.parentPath, entry.name)),
    );
  if (existsSync(path.join(directory, 'build.rs'))) {
    files.push('build.rs');
  }
  const hash = createHash('sha256');
  for (const file of ['Cargo.toml', ...files.sort()]) {
    // latin1 keeps every byte apart; only line endings may differ between checkouts.
    const text = readFileSync(path.join(directory, file), 'latin1');
    hash.update(`${file.replaceAll('\\', '/')}\0`);
    hash.update(`${text.replaceAll('\r\n', '\n')}\0`, 'latin1');
  }
  return hash.digest('hex');
}

/** The commit Cargo.lock pins, or `null` when it was written with a local checkout in place. */
function pinnedCore() {
  const lock = readFileSync(path.join(cwd, 'Cargo.lock'), 'utf8');
  const entry = lock
    .split('[[package]]')
    .find((text) => /^name = "myelin-core"$/m.test(text));
  return entry?.match(/^source = "git\+.*#([0-9a-f]{40})"$/m)?.[1] ?? null;
}

/** Covers the sources of everything outside crates.io, and the versions and features of the rest. */
function describeSource(locked) {
  const args = [
    'metadata',
    '--format-version',
    '1',
    '--filter-platform',
    target,
    ...(locked ? ['--locked'] : []),
  ];
  const { packages, resolve } = JSON.parse(
    execFileSync('cargo', args, {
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
    const features = [...nodes.get(id).features].sort().join(',');
    const content = source?.startsWith('registry+')
      ? version
      : hashPackage(path.dirname(manifest_path));
    return `${name} ${content} ${features}`;
  });
  const manifest = readFileSync(path.join(cwd, 'Cargo.toml'), 'utf8');
  const settings = manifest
    .split(/^(?=\[)/m)
    .find((section) => section.startsWith(`[profile.${profile}]`));
  lines.push(settings.replaceAll('\r\n', '\n').trim());
  const core = packages.find((p) => p.name === 'myelin-core');
  return {
    source: sha256(lines.sort().join('\n')),
    core: core.source?.split('#')[1] ?? 'local checkout',
  };
}

const describeOutputs = () =>
  outputs.map((file) => {
    const full = path.join(generated, file);
    return `${file} ${existsSync(full) ? sha256(readFileSync(full)) : 'missing'}`;
  });

function describe({ source, core }) {
  return [
    `source ${source}`,
    `core ${core}`,
    `canvas-wasm ${hashPackage(path.join(cwd, 'canvas-wasm'))}`,
    ...describeOutputs(),
  ];
}

const committed = existsSync(stamp)
  ? readFileSync(stamp, 'utf8').trim().split(/\r?\n/)
  : [];
const recorded = (name) =>
  committed.find((line) => line.startsWith(`${name} `))?.split(' ')[1] ?? '';

const check = process.argv.includes('--check');
const checkCommitted = process.argv.includes('--check-committed');
if (check || checkCommitted) {
  const pinned = pinnedCore();
  if (!pinned) {
    fail(
      'src-tauri/Cargo.lock does not name a commit of myelin-core. It was written with the local override in src-tauri/.cargo/config.toml. Move that file away, run `cargo metadata` in src-tauri and commit Cargo.lock.',
    );
  }
  let now = { source: recorded('source'), core: pinned };
  if (check) {
    try {
      now = describeSource(true);
    } catch {
      fail(
        'src-tauri/Cargo.lock does not match src-tauri/Cargo.toml. If src-tauri/.cargo/config.toml exists, move it away. Then run `cargo metadata` in src-tauri and commit Cargo.lock.',
      );
    }
  }
  const changed = describe(now).filter((line) => !committed.includes(line));
  if (changed.length > 0) {
    fail(
      `The committed canvas module is not the one built from core ${pinned.slice(0, 8)}. Run \`yarn build:canvas\` without src-tauri/.cargo/config.toml and commit the result. Different: ${changed.map((line) => line.split(' ')[0]).join(', ')}.`,
    );
  }
  process.exit();
}

const now = describeSource(false);
const save = () => writeFileSync(stamp, `${describe(now).join('\n')}\n`);
if (
  recorded('source') === now.source &&
  describeOutputs().every((line) => committed.includes(line))
) {
  // Moving the pin to a commit with the same sources needs no build.
  if (recorded('core') !== now.core) {
    save();
  }
  process.exit();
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
    profile,
    '--target',
    target,
  ],
  // Panic messages hold source paths, and the result is public. The last match wins.
  {
    CARGO_ENCODED_RUSTFLAGS: [
      `--remap-path-prefix=${homedir()}=/build`,
      `--remap-path-prefix=${root}=/myelin`,
      `--remap-path-prefix=${cargoHome}=/cargo`,
    ].join('\x1f'),
  },
);
cargo([
  'run',
  '-q',
  '-p',
  'canvas-wasm',
  '--bin',
  'canvas-bindgen',
  '--',
  path.join(targetDir, target, profile, 'canvas_wasm.wasm'),
  generated,
]);
save();
