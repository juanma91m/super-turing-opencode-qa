import assert from 'node:assert/strict';
import {test} from 'node:test';
import {register,action} from './plugin/local_qa_access.mjs';

test('registrar y reutilizar alias, autorización por destino, control de contexto',async()=>{
  const project=process.cwd(), location={directory:project};
  const resources=[], calls=[];
  let evaluate, tool, granted=false;
  const ctx={
    options:{project,homeOnly:true},location,
    session:{get:async({sessionID:id})=>({id,agent:'master-dev',location,parentID:id==='ses_child'?'ses_main':undefined})},
    permission:{hook:async(_,fn)=>{evaluate=fn;},async assert(input){
      const event={...input,effect:granted?'allow':'deny'};
      evaluate(event);
      assert.equal(event.effect,granted?'ask':'deny');
      assert.equal(input.action,action);
      assert.deepEqual(input.save,[]);
      resources.push(input.resources[0]);
      if(!granted)throw new Error('denegado');
    }},
    tool:{transform:async fn=>fn({add:value=>{tool=value;}})},
  };
  const cleanup=await register(ctx,()=>({
    stop(){},
    async request(op,args){
      calls.push([op,args]);return {open:op==='login'||op==='snapshot',text:'fixture'};
    },
  }));
  const execute=(op,args,sessionID='ses_main',agent='master-dev')=>tool.execute({op,...args},{sessionID,agent});
  const alias='fixtures', url='http://localhost:13057/auth/signin', user='qa.fixture';
  try{
    await assert.rejects(execute('register',{alias,user,password:'no-argument'}),/no válida/);
    await assert.rejects(execute('login',{alias,url,mode:'invalid'}),/Modo de QA no válido/);
    await assert.rejects(execute('snapshot',{mode:'visible'}),/no válida/);
    await assert.rejects(execute('login',{alias,url:'http://example.org/auth'}),/HTTPS/);
    await assert.rejects(execute('login',{alias,url},'ses_child'),/chat activo/);
    await assert.rejects(execute('login',{alias,url},'ses_main','planner'),/master-dev directo/);
    await assert.rejects(execute('login',{alias,url}),/denegado/);
    assert.deepEqual(calls,[]);
    granted=true;
    await execute('register',{alias,user});
    await execute('login',{alias,url});
    await assert.rejects(execute('snapshot',{},'ses_second'),/otro chat/);
    await execute('snapshot',{});
    await execute('close',{});
    await execute('login',{alias,url:'https://qa.example.org/sign-in',mode:'visible'});
    await execute('close',{});
    await execute('forget',{alias});
    assert.deepEqual(calls,[['register',{alias,user}],['login',{alias,url,mode:'headless'}],['snapshot',{}],
      ['login',{alias,url:'https://qa.example.org/sign-in',mode:'visible'}],['forget',{alias}]]);
    assert(resources.some(r=>r.includes(url))&&resources.some(r=>r.includes('https://qa.example.org/sign-in')));
    assert(resources.some(r=>r.includes('(visible)')));
    assert.equal(new Set(resources).size,resources.length);
  }finally{cleanup();}
});
