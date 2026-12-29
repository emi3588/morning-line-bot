import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createVerify} from 'node:crypto';
import {readRows,fromSheets,DAILY} from './sheet.mjs';
import {combineSources} from './health.mjs';
import {deliver} from './delivery.mjs';
// 架空の値だけを使う。
const now=Date.parse('2026-01-01T22:00:00Z'); // 1/2 07:00 JST、対象は1/1
const head=['','連続','コース','レッスン','週間','月間','累計',DAILY,'理解','曖昧'];
const r=(date,streak,total,lessons)=>[date,streak,1,99,0,0,total,lessons,8888,''];
const read=(...rows)=>readRows([head,...rows],now);
const none={streak:null,lessons:null,total:null};
const good=r(46023,31,1234,7), older=r(46022,30,1227,3);
test('前日の行の3項目だけを読む。桁区切り・単位・全角・文字の日付も可',()=>{
  assert.deepEqual(read(older,good),{streak:31,lessons:7,total:1234});
  assert.deepEqual(read(r('2026/1/1','31日','1,234回','7回')),{streak:31,lessons:7,total:1234});
  assert.deepEqual(read(r('2026/01/01','３１','１，２３４','０')),{streak:31,lessons:0,total:1234});
  assert.deepEqual(read(older,r('01/01',31,1234,7),r('1/2',32,1240,6)),{streak:31,lessons:7,total:1234});
});
test('未入力・古い行・重複・入力ミスは未取得にし、古い数値を出さない',()=>{
  assert.deepEqual(read(older),none);
  assert.deepEqual(read(older,r(46023,'','','')),none);
  assert.deepEqual(read(older,r(46023,31,'','')),{streak:31,lessons:null,total:null});
  assert.deepEqual(read(good,good),none);
  assert.deepEqual(read(older,r(46023,31,5,7)),{streak:31,lessons:null,total:null});
  assert.deepEqual(read(older,r(46023,0,1234,7)),{streak:null,lessons:null,total:1234});
  for(const bad of ['abc',-1,1.5,'#REF!','12345678901'])assert.equal(read(older,r(46023,bad,1234,7)).streak,null);
  // 年のない日付: 去年の同じ日の行は採用しない
  assert.deepEqual(read(r('1/1',20,900,2),r('12/30',29,1224,4)),none);
  assert.deepEqual(read(r('1/1',20,900,2)),{streak:20,lessons:2,total:900});
  assert.throws(()=>readRows([head],now));assert.throws(()=>readRows(undefined,now));
});
test('1日分の列がなければ、レッスン列や累計の差で代用しない',()=>{
  assert.deepEqual(readRows([head.map(h=>h===DAILY?'':h),older,good],now),{streak:31,lessons:null,total:1234});
  assert.equal(readRows([[...head,DAILY],good],now).lessons,null);
});
const env={MODE:'daily',ALLOWED_MODE:'daily',SCHEDULED_AT:new Date(now).toISOString(),
  LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'};
const health={sleepScore:null,sleepDuration:'07:00',bedtime:'23:00',steps:7000};
async function card(study,at=now){
  let sent;
  await deliver({...env,SCHEDULED_AT:new Date(at).toISOString()},at,()=>combineSources('daily',study(),Promise.resolve(health)),
    async(path,body,key)=>{if(path==='push')sent={text:JSON.stringify(body),key};return {type:'limited',value:200,totalUsage:0}},async()=>true);
  return sent;
}
test('カードに3項目がそのまま出る。シートが読めない・未入力でも健康は届く',async()=>{
  const a=await card(async()=>read(older,good));
  for(const s of ['31日🔥','7回','1,234回'])assert.match(a.text,new RegExp('"'+s+'"'));
  const b=await card(async()=>read(older)), c=await card(async()=>{throw Error('offline')});
  assert.equal(b.text,c.text);assert.equal(a.key,b.key);
  assert.equal(b.text.match(/未取得/g).length,4); // 学習3項目＋睡眠スコア
  assert.doesNotMatch(b.text,/日🔥|1,227|"3回"/);
  assert.match(b.text,/07:00/);assert.match(b.text,/23:00/);
});
test('Googleへは読み取り専用で接続し、転送を拒否、失敗時に内容を漏らさない',async t=>{
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const cfg={SHEET_ID:'sheet-example',GOOGLE_CREDENTIALS_JSON:JSON.stringify({client_email:'bot@example.invalid',
    private_key:privateKey.export({type:'pkcs8',format:'pem'})})};
  let fail=false,title=head;
  t.mock.method(globalThis,'fetch',async(url,o)=>{
    assert.equal(o.redirect,'error');
    if(url==='https://oauth2.googleapis.com/token'){
      const [h,p,s]=o.body.get('assertion').split('.');
      assert.ok(createVerify('RSA-SHA256').update(h+'.'+p).verify(publicKey,s,'base64url'));
      assert.match(JSON.parse(Buffer.from(p,'base64url')).scope,/spreadsheets\.readonly$/);
      return Response.json({access_token:'example'});
    }
    assert.match(url,/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/sheet-example\/values\/A1:Z\?/);
    assert.equal(o.headers.Authorization,'Bearer example');
    return fail?new Response('private detail',{status:403}):Response.json({values:[title,older,good]});
  });
  assert.deepEqual(await fromSheets(cfg,now),{streak:31,lessons:7,total:1234});
  await fromSheets({...cfg,MODE:'check'},now);
  title=head.map(h=>h===DAILY?'':h);
  await assert.rejects(fromSheets({...cfg,MODE:'check'},now),/SHEET/);
  assert.equal((await fromSheets({...cfg,MODE:'daily'},now)).total,1234);
  fail=true;await assert.rejects(fromSheets(cfg,now),e=>e.message==='SHEET');
  await assert.rejects(fromSheets({},now),/CONFIG/);
});
test('本人の確認は健康3項目と学習3項目がそろった時だけ10分限定、朝便と別で補足と共通の再送防止',async()=>{
  const at=new Date(now).toISOString();
  const env={MODE:'verify',SCHEDULED_AT:at,ALLOWED_MODE:'verify:'+at,
    LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'};
  const sent=[];
  const line=async(path,body,key)=>{
    if(path==='push')sent.push({key,body});
    return {type:'limited',value:200,totalUsage:0};
  };
  const full={streak:3,lessons:0,total:3456,sleepScore:80,bedtime:'23:00',sleepDuration:'07:00',steps:0};
  const load=async()=>full;
  const state=async()=>true;
  for(const field of Object.keys(full).filter(k=>k!=='sleepScore')){
    await assert.rejects(deliver(env,now,async()=>({...full,[field]:null}),line,state));
  }
  await assert.rejects(deliver(env,now,load,async()=>({type:'limited',value:200,totalUsage:190}),state));
  await assert.rejects(deliver({...env,ALLOWED_MODE:'daily'},now,load,line));
  await assert.rejects(deliver(env,now+600001,load,line));
  await assert.rejects(deliver(env,now,async()=>({}),line));
  assert.equal(sent.length,0);
  await deliver(env,now,load,line,state);
  await deliver({...env,MODE:'daily',ALLOWED_MODE:'daily'},now,load,line);
  assert.notEqual(sent[0].key,sent[1].key);
  const pm=now+8*3600000;
  const stamp=new Date(pm).toISOString();
  await deliver({...env,SCHEDULED_AT:stamp,ALLOWED_MODE:'verify:'+stamp},pm,load,line,state);
  assert.equal(sent[0].key,sent[2].key);
  const late=now+1800000;
  await deliver({...env,MODE:'daily',ALLOWED_MODE:'daily',SCHEDULED_AT:new Date(late).toISOString()},late,load,line,state);
  assert.equal(sent[0].key,sent[3].key);
  assert.match(sent[0].body.messages[0].altText,/確認/);
  assert.match(JSON.stringify(sent[0].body),/3,456回/);
  // The hand-typed score is optional: its tile stays, marked as not taken.
  await deliver(env,now,async()=>({...full,sleepScore:null}),line,state);
  const text=JSON.stringify(sent[4].body);
  assert.match(text,/睡眠スコア/);assert.match(text,/未取得/);assert.match(text,/3\/4項目で判定/);assert.match(text,/07:00/);
});
