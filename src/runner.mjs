import { AssertionError } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { syntheticScenarios } from '../examples/synthetic/catalog.mjs';

const ID = /^[a-z0-9][a-z0-9-]{0,79}$/u;
const TICKET = /^[A-Z][A-Z0-9]{0,19}-[1-9][0-9]{0,11}$/u;
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
const PR_URL = /^https:\/\/[a-zA-Z0-9][a-zA-Z0-9.-]*(?::[0-9]{1,5})?\/[a-zA-Z0-9_./-]+$/u;
const CORE = ['schemaVersion', 'mode', 'engine', 'target', 'selection'];
const TICKET_FIELDS = ['ticket', 'pr', 'revisions', 'browserMode', 'evidence'];
const COUNT_KEYS = { PASS: 'passed', FAIL: 'failed', BLOCKED: 'blocked', NOT_RUN: 'omitted' };

export class InvalidPlan extends Error {}

function check(condition, message) {
  if (!condition) throw new InvalidPlan(message);
}

const matches = (value, regex) =>
  typeof value === 'string' && !/[\r\n]/u.test(value) && regex.test(value);

function fields(value, keys, label) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), `${label}: objeto requerido.`);
  check(keys.every((key) => Object.hasOwn(value, key)), `${label}: faltan campos requeridos.`);
  check(Object.keys(value).every((key) => keys.includes(key)), `${label}: campos no admitidos.`);
}

export function validatePlan(plan, catalog = syntheticScenarios) {
  const ticketMode = plan?.mode === 'ticket';
  fields(plan, ticketMode ? [...CORE, ...TICKET_FIELDS] : CORE, 'Plan');
  check(plan.schemaVersion === 1, 'Versión de plan no admitida.');
  check(ticketMode || plan.mode === 'synthetic', 'Modo no admitido.');
  check(matches(plan.target, ID) && matches(plan.engine, ID), 'Destino o motor inválido.');

  if (ticketMode) {
    check(plan.engine !== 'synthetic', 'Un ticket no puede ejecutarse como prueba sintética.');
    check(matches(plan.ticket, TICKET), 'Ticket inválido.');
    fields(plan.pr, ['url', 'baseSha', 'headSha'], 'PR');
    check(matches(plan.pr.url, PR_URL), 'PR remoto HTTPS requerido, sin credenciales ni parámetros.');
    check(matches(plan.pr.baseSha, SHA) && matches(plan.pr.headSha, SHA), 'PR: SHA completos requeridos.');
    check(plan.pr.baseSha !== plan.pr.headSha, 'PR: base y head deben ser distintos.');
    fields(plan.revisions, ['suiteSha', 'runnerSha'], 'Revisiones');
    check(matches(plan.revisions.suiteSha, SHA) && matches(plan.revisions.runnerSha, SHA), 'Suite y runner: SHA completos requeridos.');
    check(['headless', 'visible'].includes(plan.browserMode), 'Modo de navegador inválido.');
    check(['images', 'images-and-video'].includes(plan.evidence), 'Preferencia de evidencia inválida.');
  } else {
    check(plan.engine === 'synthetic' && plan.target === 'local-fixture', 'Modo sintético: motor o destino no admitido.');
  }

  check(Array.isArray(plan.selection) && plan.selection.length > 0 && plan.selection.length <= 2000, 'Selección vacía o inválida.');
  const seen = new Set();
  let selected = 0;
  for (const [i, entry] of plan.selection.entries()) {
    fields(entry, ['id', 'decision', 'reason'], `Selección #${i + 1}`);
    check(matches(entry.id, ID), `Selección #${i + 1}: ID inválido.`);
    check(!seen.has(entry.id), `Selección #${i + 1}: ID duplicado.`);
    check(['run', 'omit'].includes(entry.decision), `Selección #${i + 1}: decisión inválida.`);
    check(
      typeof entry.reason === 'string' && /\S/u.test(entry.reason) && [...entry.reason].length <= 300,
      `Selección #${i + 1}: motivo requerido (hasta 300 caracteres).`,
    );
    if (!ticketMode) {
      check(Object.hasOwn(catalog, entry.id) && typeof catalog[entry.id] === 'function', `Selección #${i + 1}: ID fuera del catálogo.`);
    }
    seen.add(entry.id);
    if (entry.decision === 'run') selected += 1;
  }
  check(selected > 0, 'Se requiere al menos un escenario explícito para ejecutar.');
  return { selected, omitted: plan.selection.length - selected };
}

export async function runPlan(plan, catalog = syntheticScenarios) {
  validatePlan(plan, catalog);
  const planSha256 = createHash('sha256').update(JSON.stringify(plan)).digest('hex');
  const { mode, engine, target } = plan;
  const selection = plan.selection.map(({ id, decision }) => ({ id, decision }));
  const scenarios = [];
  for (const { id, decision } of selection) {
    if (decision === 'omit') {
      scenarios.push({ id, status: 'NOT_RUN', code: 'OMITTED_BY_PLAN' });
    } else if (mode === 'ticket') {
      // La forma del PR no prueba existencia, alcance ni autorización.
      // Este bootstrap no ofrece un conector de PR o un ejecutor de destinos reales.
      scenarios.push({ id, status: 'BLOCKED', code: 'TICKET_EXECUTION_UNAVAILABLE' });
    } else {
      try {
        await catalog[id]();
        scenarios.push({ id, status: 'PASS', code: 'ASSERTIONS_PASSED' });
      } catch (error) {
        const assertion = error instanceof AssertionError;
        scenarios.push({
          id,
          status: assertion ? 'FAIL' : 'BLOCKED',
          code: assertion ? 'ASSERTION_FAILED' : 'ENGINE_ERROR',
        });
      }
    }
  }

  const counts = { passed: 0, failed: 0, blocked: 0, omitted: 0 };
  for (const { status } of scenarios) counts[COUNT_KEYS[status]] += 1;
  const status = counts.failed ? 'FAIL' : counts.blocked ? 'BLOCKED' : 'PASS';
  return { schemaVersion: 1, mode, engine, target, planSha256, status, counts, scenarios };
}
