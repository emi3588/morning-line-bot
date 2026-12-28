import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deliver} from './delivery.mjs';
import {updateSlot} from './worker.mjs';
import {readFileSync} from 'node:fs';
const base=Date.parse('2026-01-01T22:00:00Z');
const all={sleepScore:80,bedtime:'23:04',sleepDuration:'06:35',steps:0};
function setup(){
  const seen=new Set(),accepted=[];
  const days=new Map();
  let lost=false,failCommit=false,rejectPush=false;
  const state=async(_,op,day)=>{
    let row=days.get(day);
    if(op.startsWith('stage_')){
      if(!row)days.set(day,{missing:op==='stage_missing',pending:false});
      return !!row;
    }
    if(op==='read')return !!row?.pending;
    if(failCommit){failCommit=false;throw Error('NOTICE_WRITE')}
    if(op==='done')days.set(day,{pending:false});
    else if(row?.missing!==undefined){
      days.set(day,{pending:op==='recover'?row.missing:op==='wait'});
    }
    return !!days.get(day)?.pending;
  };
  const line=async(path,body,key)=>{
    if(path!=='push')return {type:'limited',value:200,totalUsage:0};
    if(seen.has(key))return 'already-accepted';
    seen.add(key);accepted.push(body.messages[0]);
    if(rejectPush){rejectPush=false;seen.delete(key);accepted.pop();throw Error('rejected')}
    if(lost){lost=false;throw Error('timeout')}
    return 'accepted';
  };
  const run=(min,fields={},delay=0)=>deliver({
    MODE:'daily',ALLOWED_MODE:'daily',DRILL_BASE:'2025-12-31:1',
    SCHEDULED_AT:new Date(base+min*60000).toISOString(),
    LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'
  },base+(min+delay)*60000,async()=>({lessons:1,total:2,...fields}),line,state);
  return {run,accepted,lose:()=>{lost=true},fail:()=>{failCommit=true},
    reject:()=>{rejectPush=true},pending:(day='2026-01-02')=>!!days.get(day)?.pending};
}
test('朝に全項目があれば補足なし。送信記録なしでも送らない',async()=>{
  const x=setup();
  await x.run(30,all);
  assert.equal(x.accepted.length,0);
  await x.run(0,all);await x.run(5);await x.run(60,all);
  assert.equal(x.accepted.length,1);
});
test('朝の欠測後に自動3項目がそろえば1通だけ補足。0歩は有効',async()=>{
  const x=setup();
  await x.run(0);await x.run(5,all);await x.run(30,{...all,steps:null});
  assert.equal(x.accepted.length,1);
  await x.run(60,all);await x.run(90,all);
  assert.equal(x.accepted.length,2);
  assert.match(x.accepted[1].altText,/補足/);
  assert.equal(x.pending(),false);
});
test('睡眠スコアの未取得は配信を止めず、後から入っても重ねて送らない',async()=>{
  const none={...all,sleepScore:null};
  const x=setup();
  await x.run(0,none);await x.run(5,none);await x.run(30,all);
  assert.equal(x.accepted.length,1);assert.equal(x.pending(),false);
  assert.match(JSON.stringify(x.accepted[0]),/睡眠スコア.*未取得/);
  const y=setup();
  await y.run(0,{...none,steps:null});await y.run(5);await y.run(30,none);await y.run(60,all);
  assert.equal(y.accepted.length,2);assert.match(y.accepted[1].altText,/補足/);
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

test('朝便受付後の応答喪失・確定失敗は再取得時に揃っていても初回の不足を復旧',async()=>{
  for(const fault of ['lose','fail']){
    const x=setup();
    x[fault]();
    await assert.rejects(x.run(0),/timeout|NOTICE_WRITE/);
    assert.equal(x.pending(),false);
    assert.equal(await x.run(5,all),'already-accepted');
    assert.equal(x.pending(),true);
    await x.run(30,all);
    await x.run(5,{},26);
    await x.run(60,all);
    assert.equal(x.pending(),false);
    assert.equal(x.accepted.length,2);
  }
});
test('受付前の失敗は補足を起動せず、再試行で新規受付された内容を使う',async()=>{
  const x=setup();
  x.reject();await assert.rejects(x.run(0),/rejected/);
  assert.equal(x.pending(),false);
  await x.run(5,all);await x.run(30,all);
  assert.equal(x.accepted.length,1);
  const y=setup();
  y.lose();await assert.rejects(y.run(0,all),/timeout/);
  await y.run(5);await y.run(30,all);
  assert.equal(y.accepted.length,1);
});
test('日本時間の翌日には待機も完了も引き継がず、当日の再試行だけ復旧',async()=>{
  for(const done of [false,true]){
    const x=setup();
    await x.run(0);
    if(done)await x.run(30,all);
    await assert.rejects(x.run(5,{},1440),/TIME/);
    await x.run(1470,all);
    assert.equal(x.accepted.length,done?2:1);
    x.lose();await assert.rejects(x.run(1440),/timeout/);
    await x.run(1445);await x.run(1470,all);await x.run(1500,all);
    assert.equal(x.accepted.length,done?4:3);
    assert.equal(x.pending('2026-01-03'),false);
  }
});

test('予約の書込だけを1回の取引に限定し、読取と障害時のログを分離',async()=>{
  const {neonConfig}=await import('@neondatabase/serverless');
  const {notice}=await import('./supplement.mjs');
  const original=neonConfig.fetchFunction;
  const env={DRILL_SUMMARY_URL:'postgresql://example:dummy@db.invalid/test'};
  const day='2026-01-02',sent=[];
  try{
    neonConfig.fetchFunction=async(_,opts)=>{
      const request=JSON.parse(opts.body);
      sent.push(request);
      const result={fields:[{name:'pending',dataTypeID:16}],rows:[['f']]};
      return Response.json(request.queries?{results:[{fields:[],rows:[]},result]}:result);
    };
    assert.equal(await notice(env,'read',day),false);
    assert.match(sent[0].query,/notice\('read'\)/);
    for(const op of ['stage_missing','stage_full','wait','full','recover','done']){
      await notice(env,op,day);
      const queries=sent.at(-1).queries;
      assert.equal(queries.length,2);
      assert.equal(queries[0].query,'SET TRANSACTION READ WRITE');
      assert.match(queries[1].query,/morning_card\.notice_delivery/);
      assert.deepEqual(queries[1].params,[op,day]);
    }
    neonConfig.fetchFunction=async()=>{throw Error('private diagnostic')};
    await assert.rejects(notice(env,'wait',day),{message:'NOTICE_WRITE'});
    await assert.rejects(notice(env,'read',day),{message:'NOTICE_READ'});
  }finally{neonConfig.fetchFunction=original}
});
