import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize, operationalSignals, recurringHypothesis } from './opening.mjs';

test('retém a abertura somente se há pendência crítica', () => {
  assert.equal(summarize({pending: [{critical: true}]}), 'Abertura retida');
  assert.equal(summarize({pending: [{critical: false}]}), 'Concluída com pendência');
});
test('sinaliza atraso e estima risco apenas com histórico mínimo', () => {
  const history = [610, 610, 620, 590, 580].map(minute => ({minute, pending: []}));
  assert.equal(operationalSignals(null, 585, 600, history.slice(0, 4)).length, 0);
  assert.match(operationalSignals(null, 585, 600, history)[0], /3 de 5/);
  assert.deepEqual(operationalSignals(null, 600, 600, history), ['Checklist atrasado.']);
});
test('emite hipótese com evidência comparativa e suprime empates', () => {
  const item = {label: 'Tela'};
  const history = [610, 620, 630, 580, 590].map(minute => ({minute, pending: minute >= 600 ? [item] : []}));
  assert.match(recurringHypothesis(history, 600), /3\/3.*0\/2/);
  assert.equal(recurringHypothesis(history.slice(0, 4), 600), null);
  history[0].pending.push({label: 'Impressora'});
  history[1].pending.push({label: 'Impressora'});
  history[2].pending.push({label: 'Impressora'});
  assert.equal(recurringHypothesis(history, 600), null);
});
