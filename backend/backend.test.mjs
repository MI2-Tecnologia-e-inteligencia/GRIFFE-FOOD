import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } from 'jose';
import worker, {createWorker} from './worker.mjs';
import { authenticate } from './auth.mjs';
import { operationAllowed } from './security-policy.mjs';
import { validateSetup, buildSetupSql } from './configuration.mjs';
import { runOpeningCycle, openingAlerts } from './agent.mjs';

function database(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  for (const file of readdirSync(new URL('./migrations/',import.meta.url)).sort())
    sql.exec(readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8'));
  const db = {prepare(query) {
    const stmt=sql.prepare(query);let args=[];
    return {bind(...values){args=values;return this},async first(){return stmt.get(...args)??null},
      async all(){return {results:stmt.all(...args)}},async run(){return stmt.run(...args)}};
  },async batch(statements){
    sql.exec('BEGIN');
    try {const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}
    catch(error){sql.exec('ROLLBACK');throw error}
  }};
  return {sql,db};
}
const setup = () => ({version:1,brands:[{id:'example',name:'Marca fictícia',active:true,
  items:[{id:'equipment',label:'Equipamento',critical:true},{id:'packing',label:'Embalagem',critical:false}],
  schedule:[{weekday:3,deadlineMinute:600}]}],users:[
  {subject:'synthetic-operator',displayName:'Operador fictício',role:'operator',active:true,brandIds:['example']},
  {subject:'synthetic-manager',displayName:'Gestor fictício',role:'manager',active:true,brandIds:[]}
]});
const secret='synthetic-test-only-credential-32-characters';
const environment=db=>({DB:db,SERVICE_API_ENABLED:'true',CHECKLIST_API_TOKEN:secret,
  SERVICE_ALLOWED_ACTIONS:JSON.stringify(['brands:read','opening:read','opening:write','alerts:read','setup:read'])});
const request=(path,{method='GET',body,key,headers={}}={})=>new Request('https://example.invalid'+path,{method,
  headers:{Authorization:'Bearer '+secret,...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{}),...headers},
  ...(body?{body:JSON.stringify(body)}:{})});
const payload=()=>({brandId:'example',configVersion:1,answers:{equipment:'ok',packing:'pending'}});

test('migrations install an isolated empty backend, never fictional operational rows',t=>{
  const {sql}=database(t);
  for(const table of ['brands','access_users','opening_checks','audit_events'])
    assert.equal(sql.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
  assert.equal(sql.prepare("SELECT value FROM backend_metadata WHERE key='territory'").get().value,'GRIFFE_FOOD');
  assert.deepEqual(validateSetup({version:1,brands:[],users:[]}),[]);
});

test('config validates stable IDs, duplicate items, schedules, roles and brand scopes',()=>{
  assert.deepEqual(validateSetup(setup()),[]);
  for(const mutate of [
    x=>x.brands[0].items.push({...x.brands[0].items[0]}),
    x=>x.brands[0].schedule.push({...x.brands[0].schedule[0]}),
    x=>x.users[0].brandIds.push('unknown'),x=>x.users[0].role='invented',
    x=>x.brands[0].items=[],x=>x.brands[0].id='unsafe/id',x=>x.version=0,
    x=>x.brands[0].schedule[0].deadlineMinute=null,
  ]) {const data=setup();mutate(data);assert.ok(validateSetup(data).length)}
});

test('setup import is repeatable, escapes names and requires a new version for changes',t=>{
  const {sql}=database(t);const data=setup();data.brands[0].name="Marca d'Exemplo";
  sql.exec(buildSetupSql(data));sql.exec(buildSetupSql(data));
  assert.equal(sql.prepare('SELECT count(*) AS n FROM brands').get().n,1);
  assert.equal(sql.prepare('SELECT name FROM brands').get().name,"Marca d'Exemplo");
  data.brands[0].items[0].label='Alteração';
  assert.throws(()=>sql.exec(buildSetupSql(data)),/CONFIG_VERSION_MUST_INCREASE/);
  data.version=2;sql.exec(buildSetupSql(data));
  assert.equal(sql.prepare('SELECT config_version FROM brands').get().config_version,2);
  data.version=1;assert.throws(()=>sql.exec(buildSetupSql(data)),/CONFIG_VERSION_MUST_INCREASE/);
});

test('health checks schema identity and API denies unconfigured authentication',async t=>{
  const {sql,db}=database(t);
  assert.equal((await worker.fetch(request('/health'),{DB:db})).status,200);
  assert.equal((await worker.fetch(request('/api/brands'),{DB:db})).status,401);
  const status=await worker.fetch(request('/api/setup'),environment(db));
  assert.equal((await status.json()).status,'WAITING_CONFIGURATION');
  sql.prepare("UPDATE backend_metadata SET value='OTHER_TERRITORY' WHERE key='territory'").run();
  assert.equal((await worker.fetch(request('/health'),{DB:db})).status,503);
});

test('service token is opt-in and cannot grant itself actions from headers/body',async t=>{
  const {db}=database(t);
  assert.equal((await worker.fetch(request('/api/brands'),{DB:db,CHECKLIST_API_TOKEN:secret})).status,401);
  assert.equal((await worker.fetch(request('/api/brands'),{...environment(db),SERVICE_ALLOWED_ACTIONS:'[]'})).status,403);
  assert.equal((await worker.fetch(request('/api/brands',{headers:{Authorization:'Bearer wrong'}}),environment(db))).status,401);
});

test('signed Access JWT validates issuer/audience/signature and maps to active DB user',async t=>{
  const {sql,db}=database(t);sql.exec(buildSetupSql(setup()));
  const {privateKey,publicKey}=await generateKeyPair('RS256');
  const jwk=await exportJWK(publicKey);jwk.kid='test';
  const keySet=createLocalJWKSet({keys:[jwk]});
  const env={DB:db,ACCESS_TEAM_DOMAIN:'https://synthetic.cloudflareaccess.com',ACCESS_AUD:'test-audience'};
  const token=async({aud='test-audience',iss=env.ACCESS_TEAM_DOMAIN,sub='synthetic-operator',expiry='2m'}={})=>
    new SignJWT({}).setProtectedHeader({alg:'RS256',kid:'test'}).setSubject(sub).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(expiry).sign(privateKey);
  const identify=async options=>authenticate(new Request('https://example.invalid',{headers:{'Cf-Access-Jwt-Assertion':await token(options)}}),env,{keySet});
  const actor=await identify();
  assert.equal(actor.subject,'synthetic-operator');assert.deepEqual(actor.brandIds,['example']);
  for(const options of [{aud:'wrong'},{iss:'https://other.cloudflareaccess.com'},{sub:'unknown'},{expiry:'-1m'}])
    assert.equal(await identify(options),null);
  sql.prepare("UPDATE access_users SET active=0 WHERE subject='synthetic-operator'").run();
  assert.equal(await identify(),null);
});

test('roles restrict writes and group reads; an external policy veto still prevails',async()=>{
  const actor={subject:'test',role:'operator',brandIds:['example']};
  assert.equal(await operationAllowed({REQUEST_ACTOR:actor},'opening:write','example'),true);
  assert.equal(await operationAllowed({REQUEST_ACTOR:actor},'opening:write','other'),false);
  assert.equal(await operationAllowed({REQUEST_ACTOR:actor},'opening:read'),false);
  assert.equal(await operationAllowed({REQUEST_ACTOR:{...actor,role:'viewer'}},'opening:write','example'),false);
  assert.equal(await operationAllowed({REQUEST_ACTOR:{...actor,role:'manager'},SECURITY_POLICY:{fetch:async()=>Response.json({allowed:false})}},'opening:read'),false);
  assert.equal(await operationAllowed({REQUEST_ACTOR:{...actor,role:'manager'}},'model:use'),false);
});

test('signed operators see only assigned brands; viewer cannot write and deactivation takes effect',async t=>{
  const {sql,db}=database(t);const data=setup();
  data.brands.push({...data.brands[0],id:'other',name:'Outra marca fictícia'});
  data.users.push({subject:'synthetic-viewer',displayName:'Consulta fictícia',role:'viewer',active:true,brandIds:[]});
  sql.exec(buildSetupSql(data));
  const {privateKey,publicKey}=await generateKeyPair('RS256');
  const jwk=await exportJWK(publicKey);jwk.kid='integration';
  const keySet=createLocalJWKSet({keys:[jwk]});
  const env={DB:db,ACCESS_TEAM_DOMAIN:'https://synthetic.cloudflareaccess.com',ACCESS_AUD:'integration'};
  const app=createWorker({identify:(req,e)=>authenticate(req,e,{keySet})});
  const call=async(subject,path,options={})=>{
    const token=await new SignJWT({}).setProtectedHeader({alg:'RS256',kid:'integration'}).setSubject(subject)
      .setIssuer(env.ACCESS_TEAM_DOMAIN).setAudience(env.ACCESS_AUD).setIssuedAt().setExpirationTime('2m').sign(privateKey);
    return app.fetch(request(path,{...options,headers:{'Cf-Access-Jwt-Assertion':token}}),env);
  };
  const brands=await call('synthetic-operator','/api/brands');
  assert.deepEqual((await brands.json()).brands.map(b=>b.id),['example']);
  assert.equal((await call('synthetic-operator','/api/opening')).status,403);
  assert.equal((await call('synthetic-operator','/api/opening?brand=other')).status,403);
  const allowed=await call('synthetic-operator','/api/opening?brand=example');
  assert.deepEqual((await allowed.json()).brands.map(b=>b.id),['example']);
  assert.equal((await call('synthetic-viewer','/api/opening',{method:'POST',body:payload(),key:'synthetic-key-viewer'})).status,403);
  const write=await call('synthetic-operator','/api/opening',{method:'POST',body:payload(),key:'synthetic-key-operator'});
  assert.equal(write.status,201);
  assert.equal(sql.prepare('SELECT operator FROM opening_checks').get().operator,'Operador fictício');
  const group=await call('synthetic-manager','/api/opening');
  assert.equal((await group.json()).brands.length,2);
  sql.prepare("UPDATE access_users SET active=0 WHERE subject='synthetic-operator'").run();
  assert.equal((await call('synthetic-operator','/api/brands')).status,401);
});

test('checklist stores all answers, actor, server date, version and audit atomically',async t=>{
  const {sql,db}=database(t);sql.exec(buildSetupSql(setup()));
  const response=await worker.fetch(request('/api/opening',{method:'POST',body:{...payload(),operator:'spoofed'},key:'synthetic-key-0001'}),environment(db));
  assert.equal(response.status,201);
  const row=sql.prepare('SELECT * FROM opening_checks').get();
  assert.equal(row.operator,'Integração de serviço');assert.equal(row.subject_id,'service:checklist');
  assert.equal(JSON.parse(row.answers).length,2);assert.equal(row.config_version,1);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM audit_events').get().n,1);
  const dashboard=await worker.fetch(request('/api/opening'),environment(db));
  assert.equal((await dashboard.json()).brands[0].status,'Concluída com pendência');
});

test('idempotent retry produces one check/audit; changed payload conflicts',async t=>{
  const {sql,db}=database(t);sql.exec(buildSetupSql(setup()));const env=environment(db);
  const send=body=>worker.fetch(request('/api/opening',{method:'POST',body,key:'synthetic-key-0002'}),env);
  const first=await send(payload()),second=await send(payload());
  assert.equal(first.status,201);assert.equal(second.status,200);assert.equal((await second.json()).replayed,true);
  const changed=payload();changed.answers.equipment='pending';assert.equal((await send(changed)).status,409);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM opening_checks').get().n,1);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM audit_events').get().n,1);
});

test('unknown brand, stale config, incomplete answers, absent key and cross-origin writes are rejected',async t=>{
  const {sql,db}=database(t);sql.exec(buildSetupSql(setup()));const env=environment(db);
  for(const [body,key,expected] of [[{...payload(),brandId:'unknown'},'synthetic-key-0003',404],
    [{...payload(),configVersion:2},'synthetic-key-0003',409],
    [{...payload(),answers:{equipment:'ok'}},'synthetic-key-0003',400],[payload(),null,400]])
    assert.equal((await worker.fetch(request('/api/opening',{method:'POST',body,key}),env)).status,expected);
  assert.equal((await worker.fetch(request('/api/opening',{method:'POST',body:payload(),key:'synthetic-key-0003',headers:{Origin:'https://other.invalid'}}),env)).status,403);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM opening_checks').get().n,0);
});

test('a failed audit rolls back the check; no partial success or silent record loss',async t=>{
  const {sql,db}=database(t);sql.exec(buildSetupSql(setup()));
  sql.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test'); END");
  const r=await worker.fetch(request('/api/opening',{method:'POST',body:payload(),key:'synthetic-key-0004'}),environment(db));
  assert.equal(r.status,500);assert.equal(sql.prepare('SELECT count(*) AS n FROM opening_checks').get().n,0);
});

test('alert cycle resolves missing/critical alerts while preserving the historical occurrence',async t=>{
  const {sql,db}=database(t);sql.exec(buildSetupSql(setup()));const now=new Date('2026-12-02T14:00:00Z');
  await runOpeningCycle(db,now);assert.deepEqual((await openingAlerts(db,now)).alerts.map(a=>a.kind),['missing']);
  sql.prepare('INSERT INTO opening_checks(id,brand_id,business_date,submitted_at,operator,answers) VALUES(?,?,?,?,?,?)')
    .run('test','example','2026-12-02',now.toISOString(),'Fictício',JSON.stringify([{id:'equipment',critical:true,answer:'ok'}]));
  await runOpeningCycle(db,new Date(now.getTime()+900000));
  assert.equal((await openingAlerts(db,now)).alerts.length,0);
  assert.ok(sql.prepare('SELECT resolved_at FROM opening_alerts').get().resolved_at);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM opening_alerts').get().n,1);
});
