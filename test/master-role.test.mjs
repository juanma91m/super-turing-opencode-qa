import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

test('Master-QA: criterio portable independiente del perfil sintético y de la delegación',()=>{
  const role=readFileSync(new URL('../adapters/opencode/agents/master-qa.md',import.meta.url),'utf8');
  const parts=role.split(/^<!-- \/?master-qa:core-v1 -->$/mu);
  assert.equal(parts.length,3);
  const [header,core,profile]=parts;
  assert.match(header,/effect: deny/u);
  assert.match(core,/mismo caso e intento/u);
  assert.match(core,/política de aceptación del consumidor/u);
  assert.match(core,/hecho exigido del formato preferido/u);
  assert.match(core,/condiciones que el contrato exige expresamente/u);
  assert.doesNotMatch(core,/Surefire|@DisplayName|Cypress|ciRead|qaReadiness|RTA/u);
  assert.doesNotMatch(core,/permissions:|planner-qa|exec-qa|sintético|https?:\/\/|`/u);
  assert.match(profile,/Sin integración habilitada/u);
});
