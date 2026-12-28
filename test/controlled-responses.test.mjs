import test from 'node:test';
import assert from 'node:assert/strict';
import { controlledResponses } from '../src/controlled-responses.mjs';

test('retiene en paralelo, distingue aborto de entrega y no infiere por orden',async()=>{
  const gate=controlledResponses(), a=new AbortController(), b=new AbortController();
  const prior=gate.request('prior',a.signal), next=gate.request('next',b.signal);
  a.abort();
  assert.deepEqual(gate.state('prior'),{aborted:true,settled:false});
  gate.release('next',2);
  assert.equal(await next,2);
  assert(!gate.state('prior').settled);
  gate.release('prior',1);
  assert.equal(await prior,1);
  assert.throws(()=>gate.release('prior',3));
  assert.throws(()=>gate.state('unknown'));
  assert.throws(()=>gate.request('other'));
  gate.close();
});
test('cada intento es independiente y el cierre cancela los pendientes',async()=>{
  const gate=controlledResponses(), signal=new AbortController().signal;
  const first=gate.request('part',signal);
  gate.fail('part',Error('transient'));
  await assert.rejects(first,/transient/);
  const second=gate.request('part',signal);
  assert.equal(gate.count('part'),2);
  assert.throws(()=>gate.release('part',1,3));
  gate.release('part',42,2);
  assert.equal(await second,42);
  const pending=gate.request('other',signal);
  gate.close();
  await assert.rejects(pending,/closed/);
  assert.throws(()=>gate.request('new',signal));
});
test('una señal abortada durante la espera se observa incluso después del rechazo',async()=>{
  const gate=controlledResponses(), controller=new AbortController();
  const request=gate.request('loading',controller.signal);
  gate.fail('loading',Error('transient'));
  await assert.rejects(request,/transient/);
  assert.deepEqual(gate.state('loading'),{aborted:false,settled:true});
  controller.abort();
  assert.deepEqual(gate.state('loading'),{aborted:true,settled:true});
  gate.close();
});
