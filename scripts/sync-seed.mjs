import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const pairs = [
  {
    src: path.join(rootDir, 'data', 'zemuria.latest.json'),
    targets: [
      path.join(rootDir, 'public', 'data', 'zemuria.latest.json'),
      path.join(rootDir, 'wp-plugin', 'kiseki-archive', 'seed', 'zemuria.seed.json'),
    ],
  },
  {
    src: path.join(rootDir, 'data', 'history.latest.json'),
    targets: [
      path.join(rootDir, 'public', 'data', 'history.latest.json'),
      path.join(rootDir, 'wp-plugin', 'kiseki-archive', 'seed', 'history.seed.json'),
    ],
  },
];

for (const { src, targets } of pairs) {
  if (!fs.existsSync(src)) {
    console.error(`Missing canonical dataset: ${src}`);
    process.exit(1);
  }
  for (const dest of targets) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}
