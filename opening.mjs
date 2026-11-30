export function summarize(record) {
  if (!record) return 'Aguardando checagem';
  if (record.pending.some(item => item.critical)) return 'Abertura retida';
  return record.pending.length ? 'Concluída com pendência' : 'Concluída';
}

export function operationalSignals(record, minute, deadline, history) {
  const signals = [];
  if (summarize(record) === 'Abertura retida') signals.push('Há item crítico pendente.');
  if (!record && minute >= deadline) signals.push('Checklist atrasado.');
  if (record || history.length < 5) return signals;
  const late = history.filter(entry => entry.minute >= deadline);
  if (minute < deadline && deadline - minute <= 30 && late.length / history.length >= 0.6) {
    signals.push('Risco de atraso: ' + late.length + ' de ' + history.length + ' checagens anteriores foram registradas no horário limite ou depois.');
  }
  return signals;
}

export function recurringHypothesis(history, deadline) {
  const late = history.filter(entry => entry.minute >= deadline);
  const onTime = history.filter(entry => entry.minute < deadline);
  if (late.length < 3 || onTime.length < 2) return null;
  const counts = new Map();
  for (const entry of late) {
    for (const label of new Set(entry.pending.map(item => item.label))) {
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  const candidates = [...counts].filter(([label, count]) =>
    count >= 3 && count / late.length >= 0.6 &&
    onTime.every(entry => !entry.pending.some(item => item.label === label))
  ).sort((a, b) => b[1] - a[1]);
  if (!candidates.length || candidates[0][1] === candidates[1]?.[1]) return null;
  const [label, count] = candidates[0];
  return 'Hipótese a investigar: ' + label + ' apareceu em ' + count + '/' + late.length +
    ' checagens no limite ou atrasadas e em 0/' + onTime.length + ' das pontuais.';
}
