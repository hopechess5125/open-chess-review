// Runs the bundled Fairy-Stockfish, which is built as a Web Worker, as a plain UCI program.
const { createInterface } = require('node:readline');

globalThis.postMessage = line => process.stdout.write(`${line}\n`);
require('../src/vendor/fairy-stockfish/fairy-stockfish.js');
createInterface({ input: process.stdin }).on('line', data => globalThis.onmessage({ data }));
