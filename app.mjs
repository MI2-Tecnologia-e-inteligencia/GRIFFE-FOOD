import { summarize, operationalSignals, recurringHypothesis } from './opening.mjs';

const sampleTemplates = [
  { id: 'a', name: 'Marca A', deadline: 600, items: [
    { label: 'Equipamentos prontos', critical: true },
    { label: 'Embalagens conferidas', critical: false },
  ] },
  { id: 'b', name: 'Marca B', deadline: 660, items: [
    { label: 'Tela de pedidos operante', critical: true },
    { label: 'Área de preparo limpa', critical: true },
  ] },
];

const demoBrands = [
  { ...sampleTemplates[0], id: 'ldp', name: 'LDP', deadline: null },
  { ...sampleTemplates[1], id: 'gpb', name: 'GPB', deadline: null },
  { ...sampleTemplates[0], id: 'dell-iris', name: 'DELL’IRIS', deadline: null },
  { ...sampleTemplates[0], id: 'mk-salgados', name: 'MK SALGADOS', parent: 'multikitchen', deadline: null },
  { ...sampleTemplates[0], id: 'escondidao', name: 'ESCONDIDÃO', parent: 'multikitchen', deadline: null },
  { ...sampleTemplates[0], id: 'senhora-brasileira', name: 'SENHORA BRASILEIRA', parent: 'multikitchen', deadline: null },
  { ...sampleTemplates[0], id: 'royal-parma', name: 'ROYAL PARMA', setup: true, deadline: null },
];

const brandKey = 'griffe-opening-brands-v1';
function configuredBrands() {
  try {
    const saved = JSON.parse(localStorage.getItem(brandKey) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}
const customBrands = configuredBrands();
const brands = [...demoBrands, ...customBrands.filter(brand => !demoBrands.some(demo =>
  demo.name.localeCompare(brand.name, 'pt-BR', { sensitivity: 'base' }) === 0))];

const form = document.querySelector('#checklist');
const brandInput = document.querySelector('#brand');
const operator = document.querySelector('#operator');
const items = document.querySelector('#items');
const dashboard = document.querySelector('#dashboard');
const feedback = document.querySelector('#feedback');
const key = 'griffe-opening-demo-v1';
const zone = 'America/Sao_Paulo';
const dayFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: zone });
const timeFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const todayKey = () => dayFormat.format(new Date());
const weekdayFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: zone });
function localNoon(key) {
  const [day, month, year] = key.split('/').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 15));
}
function plusDays(date, count) {
  return new Date(date.getTime() + count * 86400000);
}
function startOfWeek(key) {
  const date = localNoon(key);
  return plusDays(date, -((date.getUTCDay() + 6) % 7));
}
let weekStart = startOfWeek(todayKey());
let selectedDay = todayKey();
const selectedBrand = () => brands.find(brand => brand.id === brandInput.value);
const minuteOf = time => {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
};
let records = [];
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (Array.isArray(saved)) records = saved;
} catch {
  feedback.textContent = 'Histórico local indisponível.';
}

function renderItems() {
  items.replaceChildren();
  selectedBrand().items.forEach((item, index) => {
    const label = document.createElement('label');
    label.textContent = item.label + (item.critical ? ' (crítico)' : '');
    const select = document.createElement('select');
    select.name = 'item-' + index;
    select.required = true;
    select.add(new Option('Selecione', ''));
    select.add(new Option('Conferido', 'ok'));
    select.add(new Option('Com pendência', 'pending'));
    label.append(select);
    items.append(label);
  });
}

function renderDashboard() {
  const now = new Date();
  const day = dayFormat.format(now);
  const minute = minuteOf(timeFormat.format(now));
  dashboard.replaceChildren();
  for (const brand of brands) {
    const all = records.filter(record => record.brand === brand.id);
    const today = all.filter(record => record.day === day);
    const current = today.at(-1);
    const prior = [...new Map(all.filter(record => record.day !== day).map(record => [record.day, record])).values()].slice(-14);
    const card = document.createElement('article');
    const heading = document.createElement('strong');
    heading.textContent = brand.name;
    card.append(heading);
    if (brand.setup && !current) { card.append(' · Implantação'); dashboard.append(card); continue; }
    const lines = [summarize(current)];
    if (current) {
      lines.push(current.operator + ' · ' + current.time);
      if (current.pending.length) lines.push('Pendências: ' + current.pending.map(item => item.label).join(', '));
    }
    if (brand.deadline !== null) {
      lines.push(...operationalSignals(current, minute, brand.deadline, prior));
    }
    if (brand.deadline === null && current?.pending.some(item => item.critical)) lines.push('Há item crítico pendente.');
    const hypothesis = brand.deadline === null ? null : recurringHypothesis(prior, brand.deadline);
    if (hypothesis) lines.push(hypothesis);
    for (const line of lines) {
      const paragraph = document.createElement('p');
      paragraph.textContent = line;
      card.append(paragraph);
    }
    dashboard.append(card);
  }
}

for (const brand of brands) brandInput.add(new Option(brand.name, brand.id));
function renderSelection() {
  const editable = selectedDay === todayKey();
  document.querySelector('#check-title').textContent = editable ? 'Registrar checagem' : 'Consultar checagem';
  const record = records.findLast(entry => entry.brand === brandInput.value && entry.day === selectedDay);
  document.querySelector('#check-details').textContent = selectedDay + (record
    ? ' · ' + record.operator + ' · ' + record.time + (record.pending.length ? ' · Pendências: ' + record.pending.map(item => item.label).join(', ') : '')
    : ' · Sem registro');
  operator.disabled = !editable;
  form.querySelector('button').disabled = !editable;
  renderItems();
  for (const input of items.querySelectorAll('select')) input.disabled = !editable;
}

function renderWeek() {
  const table = document.querySelector('#week-table');
  const days = Array.from({ length: 7 }, (_, index) => plusDays(weekStart, index));
  const keys = days.map(day => dayFormat.format(day));
  document.querySelector('#week-range').textContent = keys[0] + ' a ' + keys[6];
  table.replaceChildren();
  const header = table.createTHead().insertRow();
  for (const label of ['Marca', ...days.map(day => weekdayFormat.format(day))]) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    header.append(cell);
  }
  const body = table.createTBody();
  for (const brand of brands) {
    if (brand.id === 'mk-salgados') {
      const heading = body.insertRow().insertCell();
      heading.colSpan = 8;
      heading.textContent = 'MULTIKITCHEN';
      heading.style.textAlign = 'left';
    }
    const row = body.insertRow();
    if (brand.parent) row.dataset.subbrand = brand.parent;
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = brand.name + (brand.setup ? ' · Implantação' : '');
    row.append(name);
    const latest = new Map(records.filter(entry => entry.brand === brand.id).map(entry => [entry.day, entry]));
    const checked = keys.filter(key => latest.has(key)).length;
    const bar = document.createElement('progress');
    bar.max = 7;
    bar.value = checked;
    bar.setAttribute('aria-label', brand.name + ': ' + checked + ' de 7 dias registrados');
    const count = document.createElement('small');
    count.textContent = checked + '/7 dias registrados';
    name.append(bar, count);
    for (const key of keys) {
      const entry = latest.get(key);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'day';
      button.dataset.status = !entry ? 'empty' : entry.pending.some(item => item.critical) ? 'blocked' : entry.pending.length ? 'pending' : 'done';
      button.textContent = {empty:'Sem registro', blocked:'Retida', pending:'Pendência', done:'Concluída'}[button.dataset.status];
      button.setAttribute('aria-label', brand.name + ', ' + key + ': ' + button.textContent);
      button.setAttribute('aria-pressed', String(brand.id === brandInput.value && key === selectedDay));
      button.addEventListener('click', () => {
        table.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        brandInput.value = brand.id;
        selectedDay = key;
        feedback.textContent = '';
        renderSelection();
      });
      row.insertCell().append(button);
    }
  }
}

document.querySelector('#previous').onclick = () => { weekStart = plusDays(weekStart, -7); renderWeek(); };
document.querySelector('#next').onclick = () => { weekStart = plusDays(weekStart, 7); renderWeek(); };
document.querySelector('#current').onclick = () => {
  selectedDay = todayKey();
  weekStart = startOfWeek(selectedDay);
  renderSelection();
  renderWeek();
};
brandInput.addEventListener('change', () => { renderSelection(); renderWeek(); });
document.querySelector('#brand-form').addEventListener('submit', event => {
  event.preventDefault();
  const input = document.querySelector('#brand-name');
  const message = document.querySelector('#brand-feedback');
  const name = input.value.trim();
  if (!name || brands.some(brand => brand.name.localeCompare(name, 'pt-BR', { sensitivity: 'base' }) === 0)) {
    message.textContent = 'Informe um nome de marca ainda não cadastrado.';
    return;
  }
  const brand = { id: crypto.randomUUID(), name, deadline: null, items: demoBrands[0].items };
  try {
    localStorage.setItem(brandKey, JSON.stringify([...customBrands, brand]));
  } catch {
    message.textContent = 'Não foi possível salvar a marca neste navegador.';
    return;
  }
  customBrands.push(brand);
  brands.push(brand);
  brandInput.add(new Option(name, brand.id));
  brandInput.value = brand.id;
  selectedDay = todayKey();
  weekStart = startOfWeek(selectedDay);
  input.value = '';
  message.textContent = 'Marca adicionada com checklist de exemplo.';
  renderSelection();
  renderWeek();
  renderDashboard();
});
form.addEventListener('submit', event => {
  event.preventDefault();
  if (selectedDay !== todayKey()) { renderSelection(); return; }
  const name = operator.value.trim();
  if (!name) {
    feedback.textContent = 'Informe um responsável fictício.';
    return;
  }
  const brand = selectedBrand();
  const fields = new FormData(form);
  const now = new Date();
  const time = timeFormat.format(now);
  const next = [...records, {
    brand: brand.id, day: dayFormat.format(now), time, minute: minuteOf(time), operator: name,
    pending: brand.items.filter((_, index) => fields.get('item-' + index) === 'pending'),
  }];
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    feedback.textContent = 'Não foi possível salvar a checagem neste navegador.';
    return;
  }
  records = next;
  feedback.textContent = 'Checagem registrada.';
  renderSelection();
  renderWeek();
  renderDashboard();
});
renderSelection();
renderWeek();
renderDashboard();
setInterval(renderDashboard, 60000);

const assistant = document.querySelector('#assistant');
document.querySelector('#assistant-launch').addEventListener('click', () => assistant.showModal());
for (const suggestion of assistant.querySelectorAll('[data-days]')) {
  suggestion.addEventListener('click', () => {
    const today = localNoon(todayKey());
    const days = Array.from({ length: Number(suggestion.dataset.days) }, (_, index) =>
      dayFormat.format(plusDays(today, -index - 1)));
    const consulted = brands.filter(brand => !brand.setup);
    const missing = consulted.filter(brand =>
      days.every(day => !records.some(record => record.brand === brand.id && record.day === day)));
    const names = missing.map(brand => brand.name).join(', ');
    document.querySelector('#assistant-answer').textContent = names
      ? 'Sem registro em ' + days.join(' e ') + ': ' + names + '. Ausência de registro não indica atraso sem uma escala confirmada.'
      : 'Nenhuma marca consultada ficou sem registro em todos os dias: ' + days.join(' e ') + '.';
  });
}
