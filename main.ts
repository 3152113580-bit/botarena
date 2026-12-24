// BotArena hand-in entry point (Node 22, standard library only, erasable
// TypeScript: run as `node main.ts`, no build step, no install).
//
// Copies game/ and screenshots/ into the output directory
// ($MAKEFUN_OUTPUT_DIR, default /output) and writes dossier.json there with
// buildDossier from ./vendor/makefun-game.ts — the make.fun game library,
// copied unchanged from the bounty kit. The scorer runs that same file on
// the hand-in and requires dossier.json to match what buildDossier writes.
//
// TODO(verify-from-kit): the caps below are the values shown in the kit
// library's own header example. Confirm them against this bounty's
// gate.json in the downloaded kit before submitting; if the gate differs,
// update CAPS to match (only text_max_bytes shapes the dossier bytes, the
// other caps only refuse).
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
};

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function fail(message: string): never {
  console.error('main.ts: ' + message);
  process.exit(1);
}

for (const required of ['game/index.html', 'screenshots']) {
  if (!existsSync(join(repoRoot, required))) fail('missing ' + required);
}
const screenshotNames = readdirSync(join(repoRoot, 'screenshots'))
  .filter((name) => !name.startsWith('.'));
if (screenshotNames.length < 3 || screenshotNames.length > CAPS.screenshots.max) {
  fail('screenshots/ must hold 3..' + CAPS.screenshots.max + ' images, found ' + screenshotNames.length);
}
for (const name of screenshotNames) {
  const size = statSync(join(repoRoot, 'screenshots', name)).size;
  if (size > CAPS.screenshots.max_bytes) {
    fail('screenshots/' + name + ' is ' + size + ' bytes, over the ' + CAPS.screenshots.max_bytes + ' cap');
  }
}

// Clean only the output directory's contents, never the directory itself:
// the grader's /output is a mount.
mkdirSync(outputDir, { recursive: true });
for (const entry of readdirSync(outputDir)) {
  rmSync(join(outputDir, entry), { recursive: true, force: true });
}

cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });
cpSync(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });

// Build the dossier from the staged copy, so it describes the files beside it.
const dossier = buildDossier(outputDir, CAPS);
writeFileSync(join(outputDir, 'dossier.json'), dossier);

function countFiles(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = countFiles(path);
      files += sub.files;
      bytes += sub.bytes;
    } else {
      files += 1;
      bytes += statSync(path).size;
    }
  }
  return { files, bytes };
}

const gameStats = countFiles(join(outputDir, 'game'));
console.log('game/: ' + gameStats.files + ' files, ' + gameStats.bytes + ' bytes');
console.log('screenshots/: ' + screenshotNames.sort().join(', '));
console.log('dossier.json: ' + Buffer.byteLength(dossier) + ' bytes');
console.log('hand-in staged in ' + outputDir);
