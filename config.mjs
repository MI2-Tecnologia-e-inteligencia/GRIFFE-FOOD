import { readFile } from 'node:fs/promises';

export const EXAMPLE_CONFIG = new URL('./config/brands.example.json', import.meta.url);

const filled = value => typeof value === 'string' && value.trim() !== '';

// Retorna a lista de erros (um por campo inválido). Lista vazia = configuração válida.
export function validateConfig(data) {
  const errors = [];
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return ['(raiz): deve ser um objeto { "brands": [...] }'];
  }
  if (!Array.isArray(data.brands) || data.brands.length === 0) {
    return ['brands: deve ser uma lista não vazia'];
  }
  const ids = new Set();
  data.brands.forEach((brand, i) => {
    const at = `brands[${i}]`;
    if (brand === null || typeof brand !== 'object' || Array.isArray(brand)) {
      errors.push(`${at}: deve ser um objeto`);
      return;
    }
    if (!filled(brand.id)) errors.push(`${at}.id: deve ser texto não vazio`);
    else if (ids.has(brand.id)) errors.push(`${at}.id: "${brand.id}" duplicado`);
    else ids.add(brand.id);
    if (!filled(brand.name)) errors.push(`${at}.name: deve ser texto não vazio`);
    if (!Number.isInteger(brand.deadline) || brand.deadline < 0 || brand.deadline > 1439) {
      errors.push(`${at}.deadline: deve ser inteiro entre 0 e 1439 (minutos do dia)`);
    }
    if (!Array.isArray(brand.items) || brand.items.length === 0) {
      errors.push(`${at}.items: deve ser uma lista não vazia`);
      return;
    }
    brand.items.forEach((item, j) => {
      const itemAt = `${at}.items[${j}]`;
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        errors.push(`${itemAt}: deve ser um objeto`);
        return;
      }
      if (!filled(item.label)) errors.push(`${itemAt}.label: deve ser texto não vazio`);
      if (typeof item.critical !== 'boolean') errors.push(`${itemAt}.critical: deve ser true ou false`);
    });
  });
  return errors;
}

// Lê e valida um arquivo de configuração. Lança Error com um campo inválido por linha.
export async function loadConfig(path) {
  let data;
  try {
    data = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new Error(`não foi possível ler/interpretar ${path}: ${error.message}`);
  }
  const errors = validateConfig(data);
  if (errors.length) throw new Error(`configuração inválida em ${path}:\n- ${errors.join('\n- ')}`);
  return data;
}
