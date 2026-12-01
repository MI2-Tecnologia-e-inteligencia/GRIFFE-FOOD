import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { EXAMPLE_CONFIG, loadConfig } from './config.mjs';

const files = {
  '/': ['index.html', 'text/html'],
  '/app.mjs': ['app.mjs', 'text/javascript'],
  '/opening.mjs': ['opening.mjs', 'text/javascript'],
};

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
// BRANDS_CONFIG definido (mesmo vazio) nunca cai para o exemplo: inválido = servidor não sobe.
const external = process.env.BRANDS_CONFIG !== undefined;

let config;
try {
  config = await loadConfig(external ? resolve(process.env.BRANDS_CONFIG) : EXAMPLE_CONFIG);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const configBody = JSON.stringify(config);
const source = external ? 'external' : 'example';

createServer(async (req, res) => {
  const path = req.url.split(/[?#]/)[0];
  if (path === '/config.json') {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Config-Source': source,
    }).end(configBody);
    return;
  }
  const file = Object.hasOwn(files, path) && files[path];
  if (!file) {
    res.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL(file[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' }).end(body);
  } catch {
    res.writeHead(500).end();
  }
}).listen(port, host, function () {
  console.log(`http://localhost:${this.address().port} (configuração: ${external ? 'externa' : 'exemplo fictício'})`);
});
