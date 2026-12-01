import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXAMPLE_CONFIG, loadConfig, validateConfig } from './config.mjs';

const valid = () => ({
  brands: [
    { id: 'x', name: 'Marca X', deadline: 600, items: [{ label: 'Item 1', critical: true }] },
    { id: 'y', name: 'Marca Y', deadline: 0, items: [{ label: 'Item 2', critical: false }] },
  ],
});
const errorsFor = change => {
  const data = valid();
  change(data);
  return validateConfig(data);
};

test('aceita o exemplo e limites de deadline 0 e 1439', async () => {
  assert.equal((await loadConfig(EXAMPLE_CONFIG)).brands.length, 2);
  assert.deepEqual(validateConfig(valid()), []);
  assert.deepEqual(errorsFor(d => { d.brands[1].deadline = 1439; }), []);
});

test('rejeita id duplicado ou vazio', () => {
  assert.match(errorsFor(d => { d.brands[1].id = 'x'; })[0], /brands\[1\]\.id.*duplicado/);
  assert.match(errorsFor(d => { d.brands[0].id = '  '; })[0], /brands\[0\]\.id/);
});

test('rejeita name vazio', () => {
  assert.match(errorsFor(d => { d.brands[0].name = ''; })[0], /brands\[0\]\.name/);
});

test('rejeita deadline fora de 0 a 1439 ou não inteiro', () => {
  for (const deadline of [-1, 1440, 600.5, '600', null]) {
    assert.match(errorsFor(d => { d.brands[0].deadline = deadline; })[0], /brands\[0\]\.deadline/);
  }
});

test('rejeita item sem label, critical não booleano e lista de itens vazia', () => {
  assert.match(errorsFor(d => { delete d.brands[0].items[0].label; })[0], /brands\[0\]\.items\[0\]\.label/);
  assert.match(errorsFor(d => { d.brands[0].items[0].critical = 'true'; })[0], /items\[0\]\.critical/);
  assert.match(errorsFor(d => { d.brands[0].items = []; })[0], /brands\[0\]\.items/);
});

test('rejeita raiz inválida e lista de marcas vazia', () => {
  assert.equal(validateConfig([]).length, 1);
  assert.equal(validateConfig({ brands: [] }).length, 1);
});

test('loadConfig informa o campo inválido e rejeita JSON quebrado', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'griffe-config-'));
  try {
    const bad = valid();
    bad.brands[0].deadline = 2000;
    await writeFile(join(dir, 'bad.json'), JSON.stringify(bad));
    await assert.rejects(loadConfig(join(dir, 'bad.json')), /brands\[0\]\.deadline/);
    await writeFile(join(dir, 'broken.json'), '{ nope');
    await assert.rejects(loadConfig(join(dir, 'broken.json')), /interpretar/);
    await assert.rejects(loadConfig(join(dir, 'missing.json')), /interpretar/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
