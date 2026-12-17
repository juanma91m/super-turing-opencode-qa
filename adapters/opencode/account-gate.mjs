// Optional owner-side adapter. Importing it installs no tools or permissions.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const identifier = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(value);
const labels = { register: 'Guardar o reemplazar', login: 'Usar una vez', forget: 'Eliminar', step: 'Paso de navegador' };
const results = {
  register: ['stored'], login: ['submitted', 'missing'], forget: ['removed'],
  step: ['done', 'closed'],
};

export function checkedSteps(steps) {
  assert(Array.isArray(steps) && steps.length > 0 && steps.length <= 32, 'Explicit QA steps required');
  const used = new Set(['snapshot', 'close']);
  return steps.map(({ ...step }) => {
    const { name, action, target, value } = step;
    const takesValue = ['fill', 'select', 'press'].includes(action);
    assert(identifier(name) && !used.has(name) && ['click', 'wait', 'fill', 'select', 'press'].includes(action) &&
      typeof target === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(target) &&
      Object.keys(step).sort().join(',') === (takesValue ? 'action,name,target,value' : 'action,name,target'),
    'Invalid QA step');
    if (takesValue) assert(typeof value === 'string' && /^[a-zA-Z0-9 _.-]{1,80}$/.test(value), 'Synthetic values only');
    if (action === 'press') assert(['Enter','Escape','Tab','ArrowDown','ArrowUp','Space'].includes(value));
    used.add(name);
    return Object.freeze(step);
  });
}

function validOrigin(origin) {
  const url = typeof origin === 'string' && URL.parse(origin);
  if (!url || url.origin !== origin || url.port === '0') return false;
  const host = url.hostname;
  if (url.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(host);
  if (url.protocol !== 'https:') return false;
  return host === '[::1]' || (host.length <= 253 && host.split('.').every(
    part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)));
}

export async function registerAccounts(ctx, { root, project, agent, operations, catalog, runApproved, stepsByAlias = new Map(), close }) {
  // All bindings come from the trusted owner, never from a plan, page or tool argument.
  assert(isAbsolute(root) && realpathSync(root) === root && statSync(root).isDirectory());
  assert(ctx.location.directory === root && identifier(project) && identifier(agent) && typeof runApproved === 'function');
  assert(Array.isArray(operations) && operations.length > 0 && operations.every(op =>
    typeof op === 'string' && Object.hasOwn(labels, op)) && new Set(operations).size === operations.length);
  const enabled = [...operations];
  const interactive = enabled.includes('step');
  assert(interactive ? enabled.includes('login') && stepsByAlias.size && typeof close === 'function' : !stepsByAlias.size);
  assert(Array.isArray(catalog) && catalog.length > 0);
  const accounts = new Map();
  for (const entry of catalog) {
    assert(Object.keys(entry).sort().join(',') === 'alias,environment,origin');
    const { environment, origin, alias } = entry;
    assert([environment, alias].every(identifier) && !accounts.has(alias), 'Invalid or ambiguous QA alias');
    assert(validOrigin(origin), 'Only canonical test origins are accepted');
    accounts.set(alias, Object.freeze({ project, environment, origin, alias }));
  }

  const cases = new Map();
  for (const [alias, steps] of stepsByAlias) {
    assert(accounts.has(alias));
    cases.set(alias, checkedSteps(steps));
  }
  let pending, busy = false;
  await ctx.permission.hook('evaluate', event => {
    if (!pending || event.action !== pending.action || event.agent !== agent || event.sessionID !== pending.sessionID ||
        event.resources?.length !== 1 || event.resources[0] !== pending.resource) return;
    if (!['allow', 'ask'].includes(event.effect)) return; // never promote a deny
    event.effect = 'ask';
    event.message = pending.message;
    pending.checked = true;
  });

  async function execute(op, input, context) {
    if (busy || !input || !accounts.has(input.alias)) return 'blocked';
    const keys = Object.keys(input).sort().join(',');
    const steps = cases.get(input.alias);
    const mode = input.mode ?? 'headless';
    const step = input.step;
    const item = steps?.find(s => s.name === step);
    if (op === 'step') {
      if (keys !== 'alias,step' || !steps || (!item && !['snapshot','close'].includes(step))) return 'blocked';
    } else if (keys !== 'alias' && !(op === 'login' && steps && keys === 'alias,mode' &&
               ['headless','visible'].includes(input.mode))) return 'blocked';
    const account = accounts.get(input.alias);
    const { sessionID, signal } = context;
    const current = async () => {
      if (context.agent !== agent || typeof sessionID !== 'string' || !/^ses_[A-Za-z0-9]+$/.test(sessionID)) return false;
      const session = await ctx.session.get({ sessionID });
      return !signal?.aborted && session?.id === sessionID && session.agent === agent &&
        !session.parentID && !session.parentSessionID && !session.time?.archived && !session.archivedAt && !session.archived &&
        (session.location?.directory ?? session.directory) === root && ctx.location.directory === root &&
        realpathSync(root) === root;
    };
    busy = true;
    try {
      if (!await current()) { if (sessionID) close?.(sessionID); return 'blocked'; }
      const detail = op === 'step' ? (item ? `${step}: ${item.action} ${item.target}` : step)
        : op === 'login' ? `${mode}${steps ? ' · sesión interactiva' : ''}` : '';
      const message = `${labels[op]} ${detail} · QA ${account.project}/${account.environment} · ${account.alias} · ${account.origin}`;
      const action = `qa-account-${op}`;
      const request = { action, sessionID, message, resource: `${message} · ${randomUUID()}`, checked: false };
      pending = request;
      try {
        await ctx.permission.assert({ action, sessionID, agent, resources: [request.resource], save: [] });
      } catch {
        if (signal?.aborted) close?.(sessionID);
        return 'blocked';
      } finally { pending = undefined; }
      if (!request.checked || !await current()) { close?.(sessionID); return 'blocked'; }
      const status = await runApproved(op, account, { sessionID, signal, mode, step, steps });
      if (!await current()) { close?.(sessionID); return 'unconfirmed'; }
      if (op === 'step' && step === 'snapshot' && Array.isArray(status) &&
          status.length <= steps.length && status.every(name => steps.some(s => s.name === name))) {
        return 'visible: ' + status.join(', ');
      }
      return results[op].includes(status) || ['blocked', 'cancelled'].includes(status) ? status : 'unconfirmed';
    } catch {
      close?.(sessionID);
      return 'unconfirmed';
    } finally { busy = false; }
  }

  await ctx.tool.transform(editor => {
    for (const op of enabled) editor.add({
      name: `qa-account-${op}`, options: { codemode: false },
      description: `${labels[op]} QA sólo por pedido explícito. Nunca usuarios, claves ni URLs.` +
        (op === 'step' ? ' Usá snapshot para listar pasos visibles, su nombre para ejecutarlos y close para cerrar.' : '') +
        (op === 'login' && interactive ? ' Headless por defecto. Visible sólo por pedido explícito. Continuá en qa-account-step.' : ''),
      input: { type: 'object', additionalProperties: false, required: op === 'step' ? ['alias','step'] : ['alias'], properties: {
        alias: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,47}$' },
        ...(op === 'step' ? { step: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,47}$' } } : {}),
        ...(op === 'login' && interactive ? { mode: { type: 'string', enum: ['headless','visible'] } } : {}),
      } },
      execute: async (input, context) => ({ content: await execute(op, input, context) }),
    });
  });
  return close;
}
