// node scripts/experiment.js E1 [--seeds 5] [--prefix q] [--out e1.csv]   one experiment, CSV to stdout or a file
// node scripts/experiment.js all [--seeds 3]                              every experiment, one CSV file each in --dir (default .)
// node scripts/experiment.js --list
// The same id, seed count and prefix always give the same CSV, whatever the machine; the fingerprint on stderr shows it.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { experiments, runExperiment } from '../src/sim/experiments.js';
import { fingerprint } from '../src/sim/csv.js';

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const id = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));

if (args.includes('--list') || !id) {
  for (const e of experiments) console.log(`${e.id}  ${e.title.replace(/^E\d: /, '')}  (default ${e.seeds} seeds)\n    ${e.question}`);
  process.exit(args.includes('--list') ? 0 : 1);
}

const seeds = option('seeds') ? Number(option('seeds')) : undefined;
const prefix = option('prefix') ?? 'q';
for (const exp of id === 'all' ? experiments : [experiments.find((e) => e.id === id.toUpperCase())]) {
  if (!exp) { console.error(`No experiment ${id}. Try --list.`); process.exit(1); }
  const started = Date.now();
  const { csv, rows } = runExperiment(exp.id, { seeds, prefix }, (done, total) => process.stderr.write(`\r${exp.id} ${done}/${total}`));
  process.stderr.write(`\r${exp.id}: ${rows.length} runs in ${((Date.now() - started) / 1000).toFixed(1)} s, fingerprint ${fingerprint(csv)}\n`);
  if (id === 'all') writeFileSync(join(option('dir') ?? '.', `${exp.id}.csv`), csv);
  else if (option('out')) writeFileSync(option('out'), csv);
  else process.stdout.write(csv);
}
