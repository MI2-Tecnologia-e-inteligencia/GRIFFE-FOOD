import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = {
  '/': ['index.html', 'text/html'],
  '/app.mjs': ['app.mjs', 'text/javascript'],
  '/opening.mjs': ['opening.mjs', 'text/javascript'],
};

createServer(async (req, res) => {
  const file = Object.hasOwn(files, req.url) && files[req.url];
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
}).listen(3000, '127.0.0.1', () => console.log('http://localhost:3000'));
