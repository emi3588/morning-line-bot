import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {dates} from './sheet.mjs';
import {deliver} from './delivery.mjs';
import {card} from './card.mjs';
const now=Date.parse('2026-01-01T22:00:00Z');
const record={...dates(now),streak:3,lessons:4,total:1234};
test('非公開・7項目・未取得',()=>{
  assert.equal(worker.fetch,undefined);
  const s=JSON.stringify(card(dates(now)));
  assert.equal(s.match(/未取得/g).length,7);assert.doesNotMatch(s,/https|image/);
});
test('送信前検査・テストは個人データなし・無料枠・再試行',async()=>{
  const sent=[];let used=0;
  const send=(mode,allowed=mode,delta=0)=>deliver({MODE:mode,ALLOWED_MODE:allowed,
    SCHEDULED_AT:new Date(now+delta).toISOString(),LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),
    LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'},now+delta,async()=>record,async(path,b,key)=>{
    if(path==='quota')return {type:'limited',value:200};
    if(path==='quota/consumption')return {totalUsage:used};
    if(path==='push')sent.push({text:JSON.stringify(b),key});
  });
  await send('check');assert.equal(sent.length,0);
  await assert.rejects(send('daily','off'));
  await send('test');assert.doesNotMatch(sent[0].text,/1,234/);
  await send('daily');await send('daily','daily',300000);
  assert.match(sent[1].text,/1,234回/);
  assert.match(sent[1].text,/3日🔥/);
  assert.equal(sent[1].key,sent[2].key);assert.notEqual(sent[1].key,sent[0].key);
  assert.notEqual(sent[0].key,'5e4f9aac-cea0-491b-82f2-e021681a7291'); // previous design, dummy recipient
  assert.equal(sent[1].key,'2343df4f-2e7c-499d-8bad-2c061ab2b36f');
  await send('test');assert.equal(sent[0].key,sent[3].key);
  assert.match(sent[0].text,/健康度（全体）/);assert.match(sent[0].text,/架空データ/);
  used=190;await assert.rejects(send('daily'),/QUOTA/);
});
test('Workerは起動時刻以外の個人情報を渡さない',async()=>{
  const realFetch=globalThis.fetch, realNow=Date.now;let calls=0;
  try{
    Date.now=()=>now;
    globalThis.fetch=async(url,req)=>{
      assert.equal(new URL(url).hostname,'api.github.com');
      assert.deepEqual(JSON.parse(req.body),{ref:'main',inputs:{mode:'daily',at:new Date(now).toISOString()}});
      calls++;return {ok:true};
    };
    const e={MODE:'daily',FREE_CONFIRMED:'yes',DISPATCH_TOKEN:'github_'+'pat_dummy'};
    await worker.scheduled({scheduledTime:now},{...e,MODE:'off'});
    await worker.scheduled({scheduledTime:now},e);
    assert.equal(calls,1);
  }finally{globalThis.fetch=realFetch;Date.now=realNow}
});
test('朝の再試行、臨時枠の年・分の制限、非公開の失敗分類',async t=>{
  const slot='2026-01-02T01:22:00.000Z';
  const env={MODE:'daily',FREE_CONFIRMED:'yes',DISPATCH_TOKEN:'github_'+'pat_fake',VERIFY_AT:slot};
  const modes=[];
  let status=204;
  t.mock.method(globalThis,'fetch',async(_,req)=>{
    const {inputs}=JSON.parse(req.body);
    modes.push(inputs.mode);
    if(inputs.mode==='verify')assert.equal(inputs.at,slot);
    return status===204?new Response(null,{status}):Response.json({message:'Bad credentials'},{status});
  });
  let scheduledTime=now;
  t.mock.method(Date,'now',()=>scheduledTime);
  const run=ms=>worker.scheduled({scheduledTime:scheduledTime=ms},env);
  for(const offset of [0,5,6])await run(now+offset*60000);
  await run(Date.parse(slot)+12000);
  await run(Date.parse(slot)+60000);
  await run(Date.parse(slot.replace('2026','2027')));
  assert.deepEqual(modes,['daily','daily','verify']);
  status=401;
  await assert.rejects(run(now),/DISPATCH_401_AUTH/);
});
test('互換日を維持し転送先に認証情報を渡さない',async t=>{
  t.mock.method(Date,'now',()=>now);
  const calls=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.redirect,'manual');
    return Response.redirect('https://example.invalid/');
  });
  await assert.rejects(worker.scheduled({scheduledTime:now},{MODE:'daily',FREE_CONFIRMED:'yes',DISPATCH_TOKEN:'github_'+'pat_dummy'}),/DISPATCH_REDIRECT/);
  assert.equal(calls.mock.callCount(),1);
});
