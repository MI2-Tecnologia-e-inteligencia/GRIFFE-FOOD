import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  }).on('error', reject);
});

// Sobe o servidor como processo filho; resolve com { port, stop } quando ele imprime a URL.
async function start(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('.', import.meta.url),
    env: { ...process.env, BRANDS_CONFIG: undefined, PORT: String(port), ...env },
  });
  let out = '';
  await new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => { out += chunk; if (out.includes('http://')) resolve(); });
    child.on('exit', code => reject(new Error('servidor encerrou com ' + code)));
  });
  return { port, out, stop: () => child.kill() };
}
const get = (port, path) => fetch(`http://127.0.0.1:${port}${path}`);

test('serve rotas, ignora query string e respeita PORT', async () => {
  const server = await start({ BRANDS_CONFIG: undefined });
  try {
    assert.match(server.out, new RegExp(`:${server.port}\\b`));
    for (const path of ['/', '/?a=1', '/?utm_source=qr', '/app.mjs', '/opening.mjs', '/config.json']) {
      assert.equal((await get(server.port, path)).status, 200, path);
    }
    assert.equal((await get(server.port, '/nao-existe')).status, 404);
    assert.equal((await get(server.port, '/config.json/x')).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${server.port}/config.json`, { method: 'POST' })).status, 405);
  } finally {
    server.stop();
  }
});

test('/config.json devolve o exemplo quando BRANDS_CONFIG não está definido', async () => {
  const server = await start();
  try {
    const response = await get(server.port, '/config.json');
    assert.equal(response.headers.get('x-config-source'), 'example');
    assert.deepEqual((await response.json()).brands.map(brand => brand.id), ['a', 'b']);
  } finally {
    server.stop();
  }
});

test('BRANDS_CONFIG válido é servido; inválido impede o servidor de subir', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'griffe-server-'));
  try {
    const good = join(dir, 'good.json');
    await writeFile(good, JSON.stringify({ brands: [
      { id: 'teste', name: 'Marca Teste', deadline: 540, items: [{ label: 'Item de teste', critical: true }] },
    ] }));
    const server = await start({ BRANDS_CONFIG: good });
    try {
      const response = await get(server.port, '/config.json');
      assert.equal(response.headers.get('x-config-source'), 'external');
      assert.equal((await response.json()).brands[0].name, 'Marca Teste');
    } finally {
      server.stop();
    }

    const bad = join(dir, 'bad.json');
    await writeFile(bad, JSON.stringify({ brands: [
      { id: 'teste', name: 'Marca Teste', deadline: 5000, items: [{ label: 'Item', critical: true }] },
    ] }));
    await assert.rejects(start({ BRANDS_CONFIG: bad }), /encerrou com 1/);
    const child = spawn(process.execPath, ['server.mjs'], {
      cwd: new URL('.', import.meta.url), env: { ...process.env, BRANDS_CONFIG: bad, PORT: '0' },
    });
    let err = '';
    child.stderr.on('data', chunk => { err += chunk; });
    await new Promise(resolve => child.on('exit', resolve));
    assert.match(err, /brands\[0\]\.deadline/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
