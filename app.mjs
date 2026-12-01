import { summarize, operationalSignals, recurringHypothesis } from './opening.mjs';

const form = document.querySelector('#checklist');
const brandInput = document.querySelector('#brand');
const operator = document.querySelector('#operator');
const items = document.querySelector('#items');
const dashboard = document.querySelector('#dashboard');
const feedback = document.querySelector('#feedback');

let brands;
let demo;
try {
  const response = await fetch('./config.json');
  if (!response.ok) throw new Error('HTTP ' + response.status);
  brands = (await response.json()).brands;
  demo = response.headers.get('X-Config-Source') === 'example';
} catch {
  feedback.textContent = 'Configuração indisponível. Recarregue a página.';
  form.querySelector('button').disabled = true;
  throw new Error('config.json indisponível');
}

if (demo) {
  document.querySelector('#tag').textContent = 'Griffe Food · Demonstração';
  document.querySelector('#operator-label').textContent = 'Responsável fictício';
  document.querySelector('#footnote').textContent = 'Dados fictícios. Os registros ficam neste navegador.';
}
// Armazenamento separado para não misturar registros de demonstração com os da configuração real.
const key = demo ? 'griffe-opening-demo-v1' : 'griffe-opening-v1';
const zone = 'America/Sao_Paulo';
const dayFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: zone });
const timeFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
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
    const lines = [summarize(current)];
    if (current) {
      lines.push(current.operator + ' · ' + current.time);
      if (current.pending.length) lines.push('Pendências: ' + current.pending.map(item => item.label).join(', '));
    }
    lines.push(...operationalSignals(current, minute, brand.deadline, prior));
    const hypothesis = recurringHypothesis(prior, brand.deadline);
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
brandInput.addEventListener('change', renderItems);
form.addEventListener('submit', event => {
  event.preventDefault();
  const name = operator.value.trim();
  if (!name) {
    feedback.textContent = demo ? 'Informe um responsável fictício.' : 'Informe o responsável.';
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
  renderItems();
  renderDashboard();
});
renderItems();
renderDashboard();
setInterval(renderDashboard, 60000);
