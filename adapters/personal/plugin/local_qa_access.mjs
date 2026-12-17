import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const id = 'local.qa-credentials';
export const action = 'qa-browser';
const helper = fileURLToPath(new URL('./local_qa.py', import.meta.url));
const idle = 10 * 60 * 1000;
const aliasPattern = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const userPattern = /^[^\x00-\x1f\x7f]{1,128}$/u;
const refPattern = /^e\d{1,8}$/;
const local = new Set(['localhost','127.0.0.1','[::1]']);
const bounds = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max && !s.includes('\0');
const valid = (re, s) => typeof s === 'string' && re.exec(s)?.[0] === s;
const clickKeys = new Set(['Enter','Escape','Tab','Shift+Tab','Backspace','ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Space','Home','End']);

function within(root, directory) {
  return typeof directory === 'string' && (directory === root || directory.startsWith(root + path.sep)) &&
    fs.realpathSync(directory) === directory;
}

function validated(input) {
  const {op, user, alias, url, ref, text, value, key, mode = 'headless'} = input;
  const required = {
    register: ['alias','user'], forget:['alias'], login: ['alias','url'], snapshot: [], click: ['ref'], type: ['ref', 'text'],
    select_option: ['ref', 'value'], press_key: ['key'], wait_for: ['text'], close: [],
  };
  assert(Object.hasOwn(required,op) && required[op].every(k => Object.hasOwn(input,k)) &&
    Object.keys(input).every(k => k==='op'||required[op].includes(k)||(op==='login'&&k==='mode')),
    'Operación de QA local no válida.');
  if (['register','forget','login'].includes(op)) {
    assert(valid(aliasPattern,alias), 'Usá un alias de hasta 48 caracteres: minúsculas, números, guion o guion bajo.');
    if (op === 'register') {
      assert(valid(userPattern,user) && user.trim()===user, 'Usuario de prueba literal requerido.');
      return {alias,user};
    }
    if (op === 'forget') return {alias};
    assert(bounds(url,512) && !/[\x00-\x20\x7f\\?#]/.test(url), 'URL de login sin parámetros ni fragmentos.');
    const destination = new URL(url);
    assert(!destination.username && !destination.password &&
      (destination.protocol==='https:' || destination.protocol==='http:' && local.has(destination.hostname)),
      'El destino debe usar HTTPS o ser HTTP local en cualquier puerto.');
    assert(destination.href.length<=512, 'URL de ingreso demasiado extensa.');
    assert(mode==='headless'||mode==='visible', 'Modo de QA no válido.');
    return {alias,url:destination.href,mode};
  }
  if (op === 'press_key') { assert(clickKeys.has(key), 'Tecla no habilitada para QA.'); return {key}; }
  if (op === 'wait_for') { assert(bounds(text,250), 'Texto visible de espera requerido.'); return {text}; }
  if (['click','type','select_option'].includes(op)) {
    assert(valid(refPattern,ref), 'Usá la referencia exacta de un snapshot del navegador QA.');
    if (op === 'type') { assert(bounds(text,256)); return {target:ref,text}; }
    if (op === 'select_option') { assert(bounds(value,256)); return {target:ref,values:[value]}; }
    return {target:ref};
  }
  return {};
}

function startWorker() {
  for(const script of [helper,fileURLToPath(new URL('./keyring.py',import.meta.url))]){
    const file = fs.lstatSync(script);
    assert(fs.realpathSync(script) === script && file.isFile() && file.nlink === 1 &&
      file.uid === process.getuid() && !(file.mode & 0o022), 'Worker local no verificado.');
  }
  const child = spawn('/usr/bin/python3', ['-I','-B',helper], {
    stdio:['pipe','pipe','ignore'], detached:true,
    env:Object.fromEntries(['TMPDIR','DISPLAY','WAYLAND_DISPLAY','XDG_RUNTIME_DIR','XAUTHORITY','DBUS_SESSION_BUS_ADDRESS']
      .filter(k => process.env[k]).map(k => [k,process.env[k]])),
  });
  const lines = createInterface({input:child.stdout, terminal:false})[Symbol.asyncIterator]();
  child.on('error', () => {});
  child.stdin.on('error', () => {});
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    child.stdin.destroy();
    if (!child.pid) return;
    try { process.kill(-child.pid,'SIGTERM'); } catch {}
    const kill = setTimeout(() => { try { process.kill(-child.pid,'SIGKILL'); } catch {} },3500);
    kill.unref();
  };
  return {stop, async request(op,args,signal) {
    assert(!signal?.aborted, 'Operación cancelada.');
    const cancel = () => stop();
    const timer = setTimeout(cancel, ['login','register','forget'].includes(op) ? 175000 : 20000);
    signal?.addEventListener('abort',cancel,{once:true});
    try {
      child.stdin.write(JSON.stringify({op,args}) + '\n');
      const line = await lines.next();
      assert(!line.done && !signal?.aborted);
      const result = JSON.parse(line.value);
      assert(typeof result.open === 'boolean' && (result.text === null || bounds(result.text,24000)));
      return result;
    } catch {
      throw new Error('No se completó la operación de QA. Verificá que el llavero de tu escritorio esté disponible y desbloqueado.');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
    }
  }};
}

export async function register(ctx, launch = startWorker) {
  const {project,homeOnly} = ctx.options;
  const scoped = directory => within(project,directory) && (!homeOnly || directory===project);
  assert(scoped(ctx.location.directory), 'QA no se carga fuera de la ubicación autorizada.');
  let owner, worker, busy = false, expiry;
  const close = () => { clearTimeout(expiry); worker?.stop(); worker = owner = undefined; };
  const pending = new Map();
  await ctx.permission.hook('evaluate', event => {
    if (event.action !== action || !['allow','ask'].includes(event.effect) || event.resources?.length !== 1) return;
    const item = pending.get(event.resources[0]);
    if (item?.sessionID === event.sessionID) {
      item.checked = true;
      event.effect = 'ask';
      event.message = item.message;
    }
  });
  await ctx.tool.transform(editor => editor.add({
    name:action, options:{codemode:false},
    description:'Cuentas reutilizables de QA. Con op=register, alias y user guardás una cuenta de prueba en el llavero local; ' +
      'la contraseña se escribe una vez en una ventana oculta, nunca en el chat. Con op=login, alias y url de ingreso (sin parámetros), ' +
      'usás la cuenta guardada sin volver a pedir la contraseña. Tomá la URL del caso y su puerto real, incluso puertos dinámicos de localhost. ' +
      'Si el usuario pide ver la ejecución, pasá mode=visible en login: qa-browser abre su propia ventana aislada, ' +
      'usa el alias y hace el login ahí. No le pidas login manual ni abras otra ventana de Playwright; headless es el valor por defecto. ' +
      'El usuario confirma el destino exacto antes del ingreso. op=forget borra un alias. ' +
      'Luego usa snapshot y acciones con refs en ese mismo navegador hasta completar el caso; verificá usuario/cuenta y resultado. ' +
      'No cambies al Playwright general durante el caso. Al terminar usá close. Sólo master-dev directo.',
    input:{type:'object',additionalProperties:false,required:['op'],properties:{
      op:{type:'string',enum:['register','forget','login','snapshot','click','type','select_option','press_key','wait_for','close']},
      alias:{type:'string'},user:{type:'string'},url:{type:'string'},ref:{type:'string'},text:{type:'string'},value:{type:'string'},key:{type:'string'},
      mode:{type:'string',enum:['headless','visible'],description:'Sólo en login. visible abre una ventana de QA; headless es el modo predeterminado.'},
    }},
    async execute(input,context) {
      const {agent,sessionID,signal} = context;
      const {op} = input;
      const args = validated(input);
      async function verify() {
        assert(agent === 'master-dev' && /^ses_[A-Za-z0-9]+$/.test(sessionID ?? '') && !signal?.aborted,
          'Se requiere master-dev directo.');
        const session = await ctx.session.get({sessionID});
        assert(session?.id === sessionID && session.agent === agent && !session.parentID && !session.parentSessionID &&
          !session.time?.archived && !session.archivedAt && !session.archived &&
          scoped(ctx.location.directory) && scoped(session.location?.directory ?? session.directory),
          'Se requiere un chat activo en la ubicación autorizada.');
      }
      await verify();
      assert(!busy, 'Ya hay una operación de QA local en curso.');
      assert(!owner || owner === sessionID, 'El navegador QA está reservado a otro chat.');
      const starts = ['register','forget','login'].includes(op);
      assert(!starts || !worker, 'Ya hay un navegador QA en este chat. Cerralo antes de operar otra cuenta.');
      busy = true;
      clearTimeout(expiry);
      try {
        if (op === 'close') { close(); return {content:'Navegador de QA local cerrado.'}; }
        if (starts) {
          const label = op==='login' ? `Ingresar como «${args.alias}» en ${args.url} (${args.mode})` :
            op==='register' ? `Guardar o actualizar «${args.alias}» • usuario ${args.user}` : `Eliminar «${args.alias}» del llavero`;
          const resource = `QA: ${label} • ${randomUUID()}`;
          const item = {sessionID,checked:false,message:`Confirmá esta operación con una cuenta de prueba: ${label}`};
          pending.set(resource,item);
          try {
            await ctx.permission.assert({sessionID,agent,action,resources:[resource],save:[]});
            assert(item.checked, 'No se verificó la autorización; no se abrió el navegador.');
          } finally { pending.delete(resource); }
          await verify();
          worker = launch();
          owner = sessionID;
        }
        assert(worker, 'No hay navegador de QA en este chat. Empezá por login.');
        const result = await worker.request(op,args,signal);
        await verify();
        if (!result.open) close();
        return {content:result.text ?? 'La pantalla salió del origen aprobado o de la sesión de prueba. Navegador cerrado.'};
      } catch (error) {
        close();
        throw error;
      } finally {
        busy = false;
        if (worker) { expiry = setTimeout(close,idle); expiry.unref(); }
      }
    },
  }));
  return close;
}
