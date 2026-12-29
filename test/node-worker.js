// Runs the bundled engines under Node behind the browser Worker interface.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const pathOf = file => fileURLToPath(new URL(file, import.meta.url));

export function createWorker({ script }) {
  const program = script.includes('fairy') ? pathOf('./fairy-node.cjs') : pathOf(`../src/${script}`);
  const child = spawn(process.execPath, [program], { stdio: ['pipe', 'pipe', 'inherit'] });
  const worker = {
    onmessage: null,
    onerror: null,
    postMessage: line => child.stdin.write(`${line}\n`),
    terminate: () => child.kill('SIGKILL'),
  };
  child.stdin.on('error', () => {});
  createInterface({ input: child.stdout }).on('line', data => worker.onmessage?.({ data }));
  return worker;
}
