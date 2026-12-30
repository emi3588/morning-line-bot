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
  const shown=new Map();
  let noBase=false;
  let lost=false,failCommit=false,rejectPush=false;
  const state=async(_,op,day)=>{
    let row=days.get(day);
    if(op.startsWith('base_')){
      if(noBase)throw Error('NOTICE_WRITE');
      const a=op.slice(5);
      if(a.startsWith('stage_')){if(!shown.has(day))shown.set(day,a==='stage_yes')}
      else if(a!=='read')shown.set(day,a==='yes');
      return shown.get(day)??true;
    }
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
  const waits=[];
  // fields: the record, or a function of the reads so far (0 = the first one)
  const run=(min,fields={},delay=0)=>{let reads=0;return deliver({
    MODE:'daily',ALLOWED_MODE:'daily',
    SCHEDULED_AT:new Date(base+min*60000).toISOString(),
    LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'
  },base+(min+delay)*60000,async()=>({streak:1,lessons:1,total:2,...(typeof fields==='function'?fields(reads++):fields)}),line,state,async ms=>{waits.push(ms)})};
  return {run,accepted,waits,lose:()=>{lost=true},fail:()=>{failCommit=true},
    reject:()=>{rejectPush=true},noBase:()=>{noBase=true},pending:(day='2026-01-02')=>!!days.get(day)?.pending};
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
const none={...all,sleepScore:null},lastCard=x=>JSON.stringify(x.accepted.at(-1));
const slots=[30,60,90,120,150,180,210,240,270,295];
test('7時に3項目だけなら待たずに送り、後から届いたスコアを4項目の補足で1通だけ送る',async()=>{
  for(const at of [30,120,150,295]){
    const x=setup();
    await x.run(0,none);await x.run(5,none);
    assert.equal(x.accepted.length,1);assert.equal(x.waits.length,0);
    assert.match(lastCard(x),/睡眠スコア.*未取得/);
    for(const m of slots)await x.run(m,m<at?none:all);
    assert.equal(x.accepted.length,2);assert.match(x.accepted[1].altText,/補足/);
    assert.doesNotMatch(lastCard(x),/未取得/);assert.equal(x.pending(),false);
  }
});
test('スコアが最後まで届かない日は、7時と同じ3項目を送り直さない',async()=>{
  const x=setup();
  await x.run(0,none);await x.run(5,none);
  for(const m of slots)await x.run(m,none);
  assert.equal(x.accepted.length,1);
});
test('7時に何もない日: 9時まで4項目を待ち、9時以降は3項目を先に1通、スコアは後から1通',async()=>{
  const x=setup();
  await x.run(0);await x.run(5);
  for(const m of [30,60,90])await x.run(m,none);
  assert.equal(x.accepted.length,1);assert.equal(x.pending(),true);
  for(const m of [120,150,180])await x.run(m,none);
  assert.equal(x.accepted.length,2);assert.match(lastCard(x),/睡眠スコア.*未取得/);
  for(const m of [210,240,295])await x.run(m,all);
  assert.equal(x.accepted.length,3);assert.doesNotMatch(lastCard(x),/未取得/);
  const y=setup();
  await y.run(0);await y.run(5);await y.run(60,all);await y.run(120,all);
  assert.equal(y.accepted.length,2);
});
test('補足の実行中にスコアが届けば、4項目を1通にまとめる',async()=>{
  for(const later of [1,3,5]){
    const x=setup();
    await x.run(0);await x.run(5);await x.run(150,n=>n<later?none:all);await x.run(180,all);
    assert.equal(x.accepted.length,2);assert.equal(x.waits.length,later);
    assert.doesNotMatch(lastCard(x),/未取得/);
  }
});
test('3項目の表示記録が使えなくても、朝の便とスコアの補足は届き、重複しない',async()=>{
  for(const first of [{},none]){
    const x=setup();x.noBase();
    await x.run(0,first);await x.run(5,first);
    for(const m of [120,150])await x.run(m,none);
    assert.equal(x.accepted.length,1);
    for(const m of [180,210])await x.run(m,all);
    assert.equal(x.accepted.length,2);
  }
});
test('3項目の補足で応答を失っても、同じ内容を2通送らず、スコアも届く',async()=>{
  const x=setup();
  await x.run(0);await x.run(5);
  x.lose();await assert.rejects(x.run(120,none),/timeout/);
  await x.run(150,none);await x.run(180,none);
  assert.equal(x.accepted.length,2);
  await x.run(210,all);await x.run(240,all);
  assert.equal(x.accepted.length,3);
});
test('朝の応答を失い、再試行の時に項目が増えていても、最初の内容で判断する',async()=>{
  const x=setup();
  x.lose();await assert.rejects(x.run(0),/timeout/);
  await x.run(5,none);await x.run(120,none);
  assert.equal(x.accepted.length,2);assert.match(lastCard(x),/6:35/);
  await x.run(150,all);assert.equal(x.accepted.length,3);
  const y=setup();
  y.lose();await assert.rejects(y.run(0,none),/timeout/);
  await y.run(5,all);await y.run(30,all);await y.run(60,all);
  assert.equal(y.accepted.length,2);
});
test('読み取りが遅くても、待ち時間は実時間で上限を超えて延びない',async()=>{
  const x=setup(),real=Date.now;
  let shift=0;
  await x.run(0);
  Date.now=()=>real()+shift;
  try{await x.run(150,n=>{if(n)shift+=35000;return none})}
  finally{Date.now=real}
  assert.equal(x.accepted.length,2);assert.equal(x.waits.length,3);
});
test('待っている間の読み取り失敗で、そろっている3項目を失わない',async()=>{
  const x=setup();
  await x.run(0);await x.run(5);
  await x.run(120,n=>{if(n)throw Error('offline');return none});
  assert.equal(x.accepted.length,2);assert.match(JSON.stringify(x.accepted[1]),/6:35/);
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
    for(const op of ['base_stage_yes','base_stage_no','base_yes','base_no','base_read']){
      await notice(env,op,day);
      const queries=sent.at(-1).queries;
      assert.match(queries[1].query,/morning_card\.notice_base/);
      assert.deepEqual(queries[1].params,[op.slice(5),day]);
    }
    neonConfig.fetchFunction=async()=>{throw Error('private diagnostic')};
    await assert.rejects(notice(env,'wait',day),{message:'NOTICE_WRITE'});
    await assert.rejects(notice(env,'read',day),{message:'NOTICE_READ'});
  }finally{neonConfig.fetchFunction=original}
});
