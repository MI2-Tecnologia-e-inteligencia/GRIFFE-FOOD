import { createHash } from 'node:crypto';

const id = x => typeof x === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(x);
const text = (x, max) => typeof x === 'string' && x === x.trim() && x.length > 0 && x.length <= max;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const roles = new Set(['admin', 'manager', 'viewer', 'operator']);
const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const quoted = x => "'" + String(x).replaceAll("'", "''") + "'";

/** The empty template is intentional: never install fictional operational data. */
export function validateSetup(data) {
  const errors = [];
  if (!object(data)) return ['configuração: objeto obrigatório'];
  if (!Number.isSafeInteger(data.version) || data.version < 1) errors.push('version: inteiro positivo obrigatório');
  if (!Array.isArray(data.brands) || data.brands.length > 100) errors.push('brands: lista de até 100 marcas');
  if (!Array.isArray(data.users) || data.users.length > 200) errors.push('users: lista de até 200 usuários');
  const brandIds = new Set(), subjects = new Set();
  for (const [i, b] of (Array.isArray(data.brands) ? data.brands : []).entries()) {
    const at = `brands[${i}]`;
    if (!object(b)) { errors.push(at + ': objeto obrigatório'); continue; }
    if (!id(b.id) || brandIds.has(b.id)) errors.push(at + '.id: ID estável, válido e único obrigatório');
    brandIds.add(b.id);
    if (!text(b.name, 120)) errors.push(at + '.name: nome obrigatório, até 120 caracteres');
    if (typeof b.active !== 'boolean') errors.push(at + '.active: booleano obrigatório');
    if (!Array.isArray(b.items) || b.items.length > 200 || (b.active && !b.items.length)) errors.push(at + '.items: marca ativa exige 1 a 200 itens');
    // Existing brands schema requires at least one item, including inactive records.
    if (Array.isArray(b.items) && !b.items.length) errors.push(at + '.items: cadastre os itens antes de importar a marca');
    const itemIds = new Set();
    for (const [j, item] of (Array.isArray(b.items) ? b.items : []).entries()) {
      if (!object(item) || !id(item.id) || itemIds.has(item.id) || !text(item.label, 200) || typeof item.critical !== 'boolean')
        errors.push(`${at}.items[${j}]: id único, label e critical obrigatórios`);
      itemIds.add(item?.id);
    }
    if (!Array.isArray(b.schedule) || b.schedule.length > 7) errors.push(at + '.schedule: lista de até sete dias; [] enquanto desconhecida');
    const weekdays = new Set();
    for (const [j, s] of (Array.isArray(b.schedule) ? b.schedule : []).entries()) {
      if (!object(s) || !Number.isInteger(s.weekday) || s.weekday < 0 || s.weekday > 6 || weekdays.has(s.weekday) ||
          !Number.isInteger(s.deadlineMinute) || s.deadlineMinute < 0 || s.deadlineMinute > 1439)
        errors.push(`${at}.schedule[${j}]: weekday único 0..6 e deadlineMinute 0..1439`);
      weekdays.add(s?.weekday);
    }
  }
  for (const [i, u] of (Array.isArray(data.users) ? data.users : []).entries()) {
    const at = `users[${i}]`;
    if (!object(u)) { errors.push(at + ': objeto obrigatório'); continue; }
    if (!text(u.subject, 256) || subjects.has(u.subject)) errors.push(at + '.subject: subject verificado do Access, único e obrigatório');
    subjects.add(u.subject);
    if (!text(u.displayName, 120) || !roles.has(u.role) || typeof u.active !== 'boolean') errors.push(at + ': displayName, role e active obrigatórios');
    if (!Array.isArray(u.brandIds) || new Set(u.brandIds).size !== u.brandIds.length || u.brandIds.some(x => !brandIds.has(x)))
      errors.push(at + '.brandIds: lista única de IDs presentes em brands');
    if (u.active && u.role === 'operator' && !u.brandIds?.length) errors.push(at + ': operador ativo exige pelo menos uma marca');
  }
  return errors;
}

/** Offline SQL preparation only. No network, deployment or database mutation. */
export function buildSetupSql(data) {
  const errors = validateSetup(data);
  if (errors.length) throw new Error(errors.join('\n'));
  const sql = ['-- GRiFFE FOOD ONLY. Review before applying to the dedicated D1.'];
  for (const b of data.brands) {
    const items = b.items.map(({id, label, critical}) => ({id, label, critical}));
    const schedule = b.schedule.map(({weekday, deadlineMinute}) => ({weekday, deadlineMinute}));
    const configHash = hash({id:b.id, name:b.name, active:b.active, items, schedule});
    sql.push(`INSERT INTO brands(id,name,items,active,config_version,config_hash) VALUES(${quoted(b.id)},${quoted(b.name)},${quoted(JSON.stringify(items))},${Number(b.active)},${data.version},${quoted(configHash)}) ON CONFLICT(id) DO UPDATE SET name=excluded.name,items=excluded.items,active=excluded.active,config_version=excluded.config_version,config_hash=excluded.config_hash;`);
    sql.push(`DELETE FROM opening_schedule WHERE brand_id=${quoted(b.id)};`);
    for (const s of schedule) sql.push(`INSERT INTO opening_schedule VALUES(${quoted(b.id)},${s.weekday},${s.deadlineMinute});`);
  }
  for (const u of data.users) {
    sql.push(`INSERT INTO access_users(subject,display_name,role,active) VALUES(${quoted(u.subject)},${quoted(u.displayName)},${quoted(u.role)},${Number(u.active)}) ON CONFLICT(subject) DO UPDATE SET display_name=excluded.display_name,role=excluded.role,active=excluded.active;`);
    sql.push(`DELETE FROM user_brand_access WHERE subject=${quoted(u.subject)};`);
    for (const brandId of u.brandIds) sql.push(`INSERT INTO user_brand_access VALUES(${quoted(u.subject)},${quoted(brandId)});`);
  }
  return sql.join('\n') + '\n';
}
