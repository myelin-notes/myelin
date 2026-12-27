#!/usr/bin/env node
// Builds myelin-core for the webview from the revision that src-tauri/Cargo.lock pins.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cwd = path.join(root, 'src-tauri');
const targetDir = path.resolve(cwd, process.env.CARGO_TARGET_DIR ?? 'target');
const target = 'wasm32-unknown-unknown';
const cargo = (...args) =>
  execFileSync('cargo', [...args], { cwd, stdio: 'inherit' });

const build = ['build', '-p', 'canvas-wasm', '--lib'];
cargo(...build, '--profile', 'canvas-wasm', '--target', target);
cargo(
  'run',
  '-q',
  '-p',
  'canvas-wasm',
  '--bin',
  'canvas-bindgen',
  '--',
  path.join(targetDir, target, 'canvas-wasm', 'canvas_wasm.wasm'),
  path.join(root, 'packages/editor/src/canvas-core/generated'),
);
