import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { buildSetupSql } from '../backend/configuration.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('Uso: node scripts/prepare-backend-config.mjs config.json .local/setup.sql');
  process.exitCode = 1;
} else {
  try {
    const sql = buildSetupSql(JSON.parse(await readFile(input, 'utf8')));
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, sql, { mode: 0o600 });
    console.log('Configuração validada; SQL preparado. Nenhum banco foi alterado.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
