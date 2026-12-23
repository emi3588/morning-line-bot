import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {readRows,dates,drillDays} from './sheet.mjs';
import {deliver} from './delivery.mjs';
import {card} from './card.mjs';
const now=Date.parse('2026-01-01T22:00:00Z');
const head=['日付','連続','完了コース数','完了レッスン','週間','月間','累計'];
const row=[46023,'31日',1,99,0,0,'1,234回'];
const before=['2025/12/31',30,1,99,0,0,1230];
test('基準値とJST日付だけで加算する',()=>{
  const base='2024-02-28:10';
  const at=Date.parse('2024-02-28T15:00:00Z');
  assert.equal(drillDays(at-1,base),10);
  assert.equal(drillDays(at,base),11);
  assert.equal(drillDays(at+86400000,base),12);
  assert.equal(drillDays(now,'2025-12-31:1'),3);
  for(const v of [undefined,'2026-02-30:1','2026-01-03:1','2026-01-01:0'])assert.equal(drillDays(now,v),null);
});
const read=(...r)=>readRows([head,...r],now);
test('旧配信の列、年越し、累計差分',()=>{
  assert.deepEqual(read(row,before),{...dates(now),streak:null,lessons:4,total:1234});
  assert.equal(read(row).lessons,null);
  assert.equal(read(row,[...before.slice(0,6),1235]).lessons,null);
  assert.equal(read(row,row).total,null);
  assert.equal(read(['1/1',22]).streak,null);
  assert.throws(()=>readRows([['別表']],now));
});
test('非公開・7項目・未取得',()=>{
  assert.equal(worker.fetch,undefined);
  const s=JSON.stringify(card(read()));
  assert.equal(s.match(/未取得/g).length,7);assert.doesNotMatch(s,/https|image/);
});
test('送信前検査・テストは個人データなし・無料枠・再試行',async()=>{
  const sent=[];let used=0;
  const send=(mode,allowed=mode,delta=0)=>deliver({DRILL_BASE:'2025-12-31:1',MODE:mode,ALLOWED_MODE:allowed,
    SCHEDULED_AT:new Date(now+delta).toISOString(),LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),
    LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'},now+delta,async()=>read(row,before),async(path,b,key)=>{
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
    const e={MODE:'daily',FREE_CONFIRMED:'yes',DISPATCH_TOKEN:'dummy'};
    await worker.scheduled({scheduledTime:now},{...e,MODE:'off'});
    await worker.scheduled({scheduledTime:now},e);
    assert.equal(calls,1);
  }finally{globalThis.fetch=realFetch;Date.now=realNow}
});
