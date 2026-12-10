import { readFileSync, writeFileSync, mkdirSync, copyFileSync, cpSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const assets = Object.fromEntries([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/app.css', 'app.css', 'text/css; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8']
].map(([route, file, contentType]) => [route, { body: readFileSync(resolve(root, 'dist', file), 'utf8'), contentType }]));
const worker = readFileSync(resolve(root, 'worker/index.js'), 'utf8');
const hosting = JSON.parse(readFileSync(resolve(root, '.openai/hosting.json'), 'utf8'));
mkdirSync(resolve(root, 'dist/server'), { recursive: true });
mkdirSync(resolve(root, 'dist/.openai'), { recursive: true });
writeFileSync(resolve(root, 'dist/server/index.js'), `const ASSETS = ${JSON.stringify(assets)};\nconst MCP_CAPABILITY_DECLARED = ${JSON.stringify(hosting.capabilities?.includes('mcp') ?? false)};\n${worker}`);
copyFileSync(resolve(root, '.openai/hosting.json'), resolve(root, 'dist/.openai/hosting.json'));
cpSync(resolve(root, 'drizzle'), resolve(root, 'dist/.openai/drizzle'), { recursive: true });
