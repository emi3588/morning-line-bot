import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deliver} from './delivery.mjs';
import {updateSlot} from './worker.mjs';
import {readFileSync} from 'node:fs';
const base=Date.parse('2026-01-01T22:00:00Z');
const all={sleepScore:80,bedtime:'23:04',sleepDuration:'06:35',steps:0};
function setup(){
  const seen=new Set(),accepted=[];
  let pending=false,lost=false;
  const state=async(_,op)=>{
    if(op==='wait')pending=true;
    if(op==='done')pending=false;
    return pending;
  };
  const line=async(path,body,key)=>{
    if(path!=='push')return {type:'limited',value:200,totalUsage:0};
    if(seen.has(key))return 'already-accepted';
    seen.add(key);accepted.push(body.messages[0]);
    if(lost)throw Error('timeout');
    return 'accepted';
  };
  const run=(min,fields={},delay=0)=>deliver({
    MODE:'daily',ALLOWED_MODE:'daily',DRILL_BASE:'2025-12-31:1',
    SCHEDULED_AT:new Date(base+min*60000).toISOString(),
    LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'
  },base+(min+delay)*60000,async()=>({lessons:1,total:2,...fields}),line,state);
  return {run,accepted,lose:()=>{lost=true},pending:()=>pending};
}
test('朝に全項目があれば補足なし。送信記録なしでも送らない',async()=>{
  const x=setup();
  await x.run(30,all);
  assert.equal(x.accepted.length,0);
  await x.run(0,all);await x.run(5);await x.run(60,all);
  assert.equal(x.accepted.length,1);
});
test('朝の欠測後に4項目がそろえば1通だけ補足。0歩は有効',async()=>{
  const x=setup();
  await x.run(0);await x.run(5,all);await x.run(30,{...all,steps:null});
  assert.equal(x.accepted.length,1);
  await x.run(60,all);await x.run(90,all);
  assert.equal(x.accepted.length,2);
  assert.match(x.accepted[1].altText,/補足/);
  assert.equal(x.pending(),false);
});
test('補足の応答喪失と正午境界',async()=>{
  const x=setup();
  await x.run(5);await x.run(295,all,5);
  assert.equal(x.accepted.length,1);
  await assert.rejects(x.run(300,all),/TIME/);
  x.lose();await assert.rejects(x.run(270,all),/timeout/);
  await x.run(295,all);assert.equal(x.accepted.length,2);assert.equal(x.pending(),false);
});
test('定時起動は朝の2枠と午前の確認枠だけ',()=>{
  assert.deepEqual(Array.from({length:1440},(_,i)=>i).filter(i=>updateSlot(new Date(base+i*60000))),
    [30,60,90,120,150,180,210,240,270,295]);
  const triggers=JSON.parse(readFileSync(new URL('wrangler.jsonc',import.meta.url))).env.morning.triggers;
  assert.deepEqual(triggers.crons,['0,30 0-2,22-23 * * *','5 22 * * *','55 2 * * *']);
});
