// Optional owner-side adapter. Importing it installs no tools or permissions.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const identifier = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(value);
const labels = { register: 'Guardar o reemplazar', login: 'Usar una vez', forget: 'Eliminar' };
const results = {
  register: ['stored'], login: ['submitted', 'missing'], forget: ['removed'],
};

function validOrigin(origin) {
  const url = typeof origin === 'string' && URL.parse(origin);
  if (!url || url.origin !== origin || url.port === '0') return false;
  const host = url.hostname;
  if (url.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(host);
  if (url.protocol !== 'https:') return false;
  return host === '[::1]' || (host.length <= 253 && host.split('.').every(
    part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)));
}

export async function registerAccounts(ctx, { root, project, agent, operations, catalog, runApproved }) {
  // All bindings come from the trusted owner, never from a plan, page or tool argument.
  assert(isAbsolute(root) && realpathSync(root) === root && statSync(root).isDirectory());
  assert(ctx.location.directory === root && identifier(project) && identifier(agent) && typeof runApproved === 'function');
  assert(Array.isArray(operations) && operations.length > 0 && operations.every(op =>
    typeof op === 'string' && Object.hasOwn(labels, op)) && new Set(operations).size === operations.length);
  const enabled = [...operations];
  assert(Array.isArray(catalog) && catalog.length > 0);
  const accounts = new Map();
  for (const entry of catalog) {
    assert(Object.keys(entry).sort().join(',') === 'alias,environment,origin');
    const { environment, origin, alias } = entry;
    assert([environment, alias].every(identifier) && !accounts.has(alias), 'Invalid or ambiguous QA alias');
    assert(validOrigin(origin), 'Only canonical test origins are accepted');
    accounts.set(alias, Object.freeze({ project, environment, origin, alias }));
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
    if (busy || !input || Object.keys(input).join(',') !== 'alias' || !accounts.has(input.alias)) return 'blocked';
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
      if (!await current()) return 'blocked';
      const message = `${labels[op]} · QA ${account.project}/${account.environment} · ${account.alias} · ${account.origin}`;
      const action = `qa-account-${op}`;
      const request = { action, sessionID, message, resource: `${message} · ${randomUUID()}`, checked: false };
      pending = request;
      try {
        await ctx.permission.assert({ action, sessionID, agent, resources: [request.resource], save: [] });
      } catch {
        return 'blocked';
      } finally { pending = undefined; }
      if (!request.checked || !await current()) return 'blocked';
      const status = await runApproved(op, account, { sessionID, signal });
      if (!await current()) return 'unconfirmed';
      return results[op].includes(status) || ['blocked', 'cancelled'].includes(status) ? status : 'unconfirmed';
    } catch {
      return 'unconfirmed';
    } finally { busy = false; }
  }

  await ctx.tool.transform(editor => {
    for (const op of enabled) editor.add({
      name: `qa-account-${op}`, options: { codemode: false },
      description: `${labels[op]} una cuenta QA sólo por pedido explícito. Sólo alias, nunca usuarios, claves ni URLs.`,
      input: { type: 'object', additionalProperties: false, required: ['alias'], properties: {
        alias: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,47}$' },
      } },
      execute: async (input, context) => ({ content: await execute(op, input, context) }),
    });
  });
}
