import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHealth,combineSources} from './health.mjs';
import {dates} from './sheet.mjs';
import {deliver} from './delivery.mjs';
const t=Date.parse('2026-01-01T22:00:00Z');
const row={wake_day:'2026-01-02',step_day:'2026-01-01',score:81,duration:'07:18',bedtime:'23:43',steps:9876};
const study={total:1234,lessons:7};
const read=(patch={})=>parseHealth([{...row,...patch}],t);
test('本人用の当日起床と前日歩数を既存のカードへ渡す',async()=>{
  const sent=[];
  await deliver({MODE:'daily',ALLOWED_MODE:'daily',SCHEDULED_AT:new Date(t).toISOString(),
    DRILL_BASE:dates(t).yesterday+':1',LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy',LINE_TO_ID_HEALTH:'U'+'0'.repeat(32)},t,
    ()=>combineSources('daily',study,read()),async(path,body)=>{
      if(path==='push')sent.push(JSON.stringify(body));
      return {type:'limited',value:200,totalUsage:0};
    });
  assert.equal(sent.length,1);
  for(const s of ['81','07:18','23:43','9876','1,234回','7回'])assert.ok(sent[0].includes('"'+s+'"'));
  assert.ok(!sent[0].includes('未取得'));
});
test('日付ずれや複数行を拒否し、欠損をゼロ扱いしない',()=>{
  assert.throws(()=>read({wake_day:'2026-01-01'}));
  assert.throws(()=>read({step_day:'2026-01-02'}));
  assert.throws(()=>parseHealth([row,row],t));
  assert.deepEqual(read({score:101,bedtime:'24:12',duration:'00:00',steps:null}),
    {sleepScore:null,bedtime:null,sleepDuration:null,steps:null});
  assert.equal(read({steps:0}).steps,0);
  assert.equal(read({score:null}).bedtime,'23:43');
});
test('どちらかの取得が失敗しても他方を残し、診断では失敗を検出',async()=>{
  const fail=()=>Promise.reject(Error('offline'));
  assert.deepEqual(await combineSources('daily',study,fail()),study);
  assert.equal((await combineSources('daily',fail(),read())).sleepScore,81);
  await assert.rejects(combineSources('check',study,fail()),/HEALTH/);
});
test('4ペインの歩数保存範囲と一致する',()=>{
  assert.equal(read({steps:200000}).steps,200000);
  for(const steps of [-1,200001,1.5,'0',null])assert.equal(read({steps}).steps,null);
});
