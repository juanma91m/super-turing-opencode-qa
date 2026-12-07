#!/usr/bin/env node
import { lstat, readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { InvalidPlan, runPlan, validatePlan } from '../src/runner.mjs';

const USAGE = 'Uso: node bin/qa.mjs {plan|run} <plan.json> [--json]';
const EXIT = { PASS: 0, FAIL: 1, BLOCKED: 2 };
const MAX_BYTES = 1024 * 1024;

async function readPlan(path) {
  try {
    const name = basename(path);
    if (!name.endsWith('.json') || name.startsWith('.')) throw new Error();
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_BYTES) throw new Error();
    const contents = await readFile(path);
    if (contents.length > MAX_BYTES) throw new Error();
    return JSON.parse(contents.toString('utf8'));
  } catch {
    throw new InvalidPlan('No se pudo leer un plan JSON regular de hasta 1 MiB.');
  }
}

async function main(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.log(USAGE);
    return 0;
  }
  const [command, path, flag] = args;
  if (!['plan', 'run'].includes(command) || !path || path.startsWith('-') ||
      args.length > 3 || (flag !== undefined && flag !== '--json')) {
    console.error(USAGE);
    return 64;
  }
  try {
    const plan = await readPlan(path);
    if (command === 'plan') {
      const { selected, omitted } = validatePlan(plan);
      const executable = plan.mode === 'synthetic';
      console.log(flag
        ? JSON.stringify({ schemaVersion: 1, valid: true, executable, selected, omitted })
        : `PLAN VÁLIDO · ${selected} seleccionados · ${omitted} omitidos · ${executable ? 'sintético' : 'sólo estructura; ejecución no habilitada'}`);
      return 0;
    }
    const result = await runPlan(plan);
    const { counts: { passed, failed, blocked, omitted }, mode, status } = result;
    console.log(flag
      ? JSON.stringify(result)
      : `${status} (${mode}) · ${passed} pasaron · ${failed} fallaron · ${blocked} bloqueados · ${omitted} omitidos`);
    if (!flag) {
      for (const { id, status: state, code } of result.scenarios) {
        if (state === 'FAIL' || state === 'BLOCKED') console.log(`- ${id}: ${code}`);
      }
    }
    return EXIT[status];
  } catch (error) {
    if (!(error instanceof InvalidPlan)) {
      console.error('Error interno del runner; no se verificó el plan.');
      return 2;
    }
    console.error(`PLAN INVÁLIDO · ${error.message}`);
    return 64;
  }
}

process.exitCode = await main(process.argv.slice(2));
