import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { InvalidPlan, runPlan, validatePlan } from '../src/runner.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const example = 'examples/synthetic/plan.json';
const examplePlan = () => JSON.parse(readFileSync(join(root, example), 'utf8'));
const cli = (...args) => spawnSync(process.execPath, ['bin/qa.mjs', ...args], { cwd: root, encoding: 'utf8' });

const ticketPlan = () => ({
  schemaVersion: 1,
  mode: 'ticket',
  engine: 'browser-fixture',
  target: 'demo-fixture',
  ticket: 'DEMO-1',
  pr: { url: 'https://example.invalid/sample/app/pull/1', baseSha: '1'.repeat(40), headSha: '2'.repeat(40) },
  revisions: { suiteSha: '3'.repeat(40), runnerSha: '4'.repeat(40) },
  browserMode: 'headless',
  evidence: 'images',
  selection: examplePlan().selection,
});

test('CLI: una persona o CI recibe el resultado estable del mismo plan', () => {
  const plan = cli('plan', example, '--json');
  assert.equal(plan.status, 0);
  assert.deepEqual(JSON.parse(plan.stdout), { schemaVersion: 1, valid: true, executable: true, selected: 1, omitted: 1 });
  const first = cli('run', example, '--json');
  const second = cli('run', example, '--json');
  assert.equal(first.status, 0);
  assert.equal(first.stderr, '');
  assert.equal(first.stdout, second.stdout);
  const result = JSON.parse(first.stdout);
  assert.equal(result.status, 'PASS');
  assert.match(result.planSha256, /^[0-9a-f]{64}$/u);
  assert.deepEqual(result.counts, { passed: 1, failed: 0, blocked: 0, omitted: 1 });
  assert.deepEqual(result.scenarios, [
    { id: 'registro-visible', status: 'PASS', code: 'ASSERTIONS_PASSED' },
    { id: 'registro-inexistente', status: 'NOT_RUN', code: 'OMITTED_BY_PLAN' },
  ]);
  assert.match(cli('run', example).stdout, /^PASS \(synthetic\)/u);
});

test('se ejecutan sólo los IDs seleccionados y en el orden del plan', async () => {
  const observed = [];
  const catalog = {
    'registro-visible': async () => { observed.push('registro-visible'); },
    'registro-inexistente': () => { observed.push('registro-inexistente'); },
    'otro-registro': () => { observed.push('otro-registro'); },
  };
  const plan = examplePlan();
  plan.selection.unshift({ id: 'otro-registro', decision: 'run', reason: 'Primer control.' });
  await runPlan(plan, catalog);
  assert.deepEqual(observed, ['otro-registro', 'registro-visible']);
});

test('selección vacía, implícita, duplicada, desconocida o sin motivo nunca da PASS', async () => {
  const changes = [
    (p) => { p.selection = []; },
    (p) => { p.selection.forEach((entry) => { entry.decision = 'omit'; }); },
    (p) => { p.selection.push({ ...p.selection[0] }); },
    (p) => { p.selection[0].id = 'no-catalogado'; },
    (p) => { p.selection[1].id = 'no-catalogado'; },
    (p) => { p.selection[0].reason = '   '; },
  ];
  for (const change of changes) {
    const plan = examplePlan();
    change(plan);
    await assert.rejects(runPlan(plan), InvalidPlan);
  }
});

test('los motivos quedan en el manifiesto y cambian su digest', async () => {
  const plan = examplePlan();
  const first = await runPlan(plan);
  plan.selection[1].reason = 'Nuevo motivo de omisión';
  const second = await runPlan(plan);
  assert.notEqual(first.planSha256, second.planSha256);
  assert.doesNotMatch(JSON.stringify(second), /Nuevo motivo/u);
});

test('una aserción fallida y un error de motor no se confunden ni exponen errores crudos', async () => {
  const plan = examplePlan();
  plan.selection[1].decision = 'run';
  const result = await runPlan(plan, {
    'registro-visible': () => assert.fail('Ejemplo de detalle interno no publicable'),
    'registro-inexistente': async () => { throw new Error('Otro detalle interno no publicable'); },
  });
  assert.equal(result.status, 'FAIL');
  assert.deepEqual(result.counts, { passed: 0, failed: 1, blocked: 1, omitted: 0 });
  assert.deepEqual(result.scenarios.map(({ code }) => code), ['ASSERTION_FAILED', 'ENGINE_ERROR']);
  assert.doesNotMatch(JSON.stringify(result), /no publicable/u);
});

test('un ticket exige PR remoto y SHA distintos, y nunca usa un motor sintético', () => {
  const changes = [
    (p) => { delete p.pr; },
    (p) => { p.pr.url = 'file:///tmp/local-pr'; },
    (p) => { p.pr.url = 'https://secret@example.invalid/path'; },
    (p) => { p.pr.headSha = p.pr.baseSha; },
    (p) => { p.pr.headSha = 'acf123'; },
    (p) => { p.engine = 'synthetic'; },
  ];
  for (const change of changes) {
    const plan = ticketPlan();
    change(plan);
    assert.throws(() => validatePlan(plan), InvalidPlan);
  }
});

test('un plan de ticket válido no habilita acceso ni ejecuta el catálogo', async () => {
  let called = false;
  const result = await runPlan(ticketPlan(), { 'registro-visible': () => { called = true; } });
  assert.equal(called, false);
  assert.equal(result.status, 'BLOCKED');
  assert.deepEqual(result.scenarios.map(({ code }) => code), ['TICKET_EXECUTION_UNAVAILABLE', 'OMITTED_BY_PLAN']);
});

test('el destino sintético es fijo y el plan no admite comandos arbitrarios', () => {
  assert.throws(() => validatePlan({ ...examplePlan(), target: 'demo-fixture' }), InvalidPlan);
  assert.throws(() => validatePlan({ ...examplePlan(), command: 'no-es-un-comando-admitido' }), InvalidPlan);
});

test('CLI: un ticket válido se bloquea con exit 2 y un manifiesto inválido da exit 64', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-public-bootstrap-'));
  try {
    const path = join(dir, 'plan.json');
    writeFileSync(path, JSON.stringify(ticketPlan()));
    const planned = cli('plan', path, '--json');
    assert.equal(planned.status, 0);
    assert.equal(JSON.parse(planned.stdout).executable, false);
    const blocked = cli('run', path, '--json');
    assert.equal(blocked.status, 2);
    assert.equal(JSON.parse(blocked.stdout).status, 'BLOCKED');
    writeFileSync(path, '{mal formado con texto que no se debe volcar');
    const invalid = cli('run', path);
    assert.equal(invalid.status, 64);
    assert.doesNotMatch(invalid.stderr, /mal formado/u);
    assert.equal(invalid.stdout, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
