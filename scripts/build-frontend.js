import { cp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const sourceDir = fileURLToPath(
  new URL('../node_modules/@hexlet/js-online-store-frontend/dist', import.meta.url),
);
const targetDir = fileURLToPath(new URL('../public', import.meta.url));

await rm(targetDir, { recursive: true, force: true });
await cp(sourceDir, targetDir, { recursive: true });

console.log('Frontend build copied to public');
