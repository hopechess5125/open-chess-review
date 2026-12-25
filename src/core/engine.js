// Talks UCI to a set of engine workers. No network, no server.

/** Parses one "info" line; null when it carries no exact score. */
export function parseInfo(line) {
  const m = line.match(/^info .*?\bdepth (\d+) .*?\bmultipv (\d+) score (cp|mate) (-?\d+)( lowerbound| upperbound)?.*? pv (.+)$/);
  if (!m || m[5]) return null;
  return { depth: +m[1], rank: +m[2], [m[3]]: +m[4], pv: m[6].trim().split(/\s+/) };
}

class Engine {
  constructor(createWorker, options) {
    this.worker = createWorker();
    this.worker.onmessage = e => this.onLine(String(e.data));
    this.worker.onerror = e => this.job?.reject(new Error(e.message || 'The engine crashed'));
    this.send('uci');
    this.send('setoption name MultiPV value 2');
    this.send('setoption name Hash value 16');
    for (const [name, value] of Object.entries(options)) this.send(`setoption name ${name} value ${value}`);
  }

  send(cmd) { this.worker.postMessage(cmd); }

  onLine(line) {
    if (!this.job) return;
    if (line.startsWith('info ')) {
      const info = parseInfo(line);
      if (info) this.job.lines[info.rank - 1] = info;
    } else if (line.startsWith('bestmove')) {
      const { lines, resolve } = this.job;
      this.job = null;
      resolve({ lines: lines.filter(Boolean) });
    }
  }

  analyse(fen, depth, nodes) {
    return new Promise((resolve, reject) => {
      this.job = { lines: [], resolve, reject };
      // Clean slate, so the same game always gets the same review. Fairy-Stockfish keeps its pawn
      // evaluations after ucinewgame, but not after its threads are made anew.
      this.send('setoption name Threads value 1');
      this.send('ucinewgame');
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth} nodes ${nodes}`);
    });
  }

  stop() { this.worker.terminate(); }
}

/**
 * Analyses every {index, fen} job. nodes = where a search stops even if it has not reached its depth;
 * options = extra UCI options. Aborting the signal kills the workers at once.
 * Resolves true when everything finished, false when aborted.
 */
export async function analysePositions(jobs, { depth, nodes = 3000000, workers, createWorker, options, onResult, signal }) {
  const queue = [...jobs];
  const engines = [];
  let abort;
  const aborted = new Promise(resolve => {
    abort = () => { engines.forEach(e => e.stop()); resolve(false); };
  });
  if (signal.aborted) return false;
  signal.addEventListener('abort', abort, { once: true });
  const run = async () => {
    const engine = new Engine(createWorker, options);
    engines.push(engine);
    while (queue.length && !signal.aborted) {
      const job = queue.shift();
      const result = await engine.analyse(job.fen, depth, nodes);
      if (signal.aborted) return;
      onResult(job.index, result);
    }
  };
  try {
    const all = Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, run));
    return await Promise.race([all.then(() => !signal.aborted), aborted]);
  } finally {
    signal.removeEventListener('abort', abort);
    engines.forEach(e => e.stop());
  }
}
