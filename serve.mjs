// Local preview only: node serve.mjs, then open http://localhost:8123
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
createServer(async (req, res) => {
  const name = basename(new URL(req.url, 'http://localhost').pathname) || 'index.html';
  try {
    if (!TYPES[extname(name)]) throw new Error('not served');
    const body = await readFile(new URL(name, import.meta.url));
    res.writeHead(200, { 'Content-Type': TYPES[extname(name)] }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(8123, '127.0.0.1');
