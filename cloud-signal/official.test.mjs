import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSummary} from './official.mjs';
import {deliver} from './delivery.mjs';
const now=Date.parse('2026-01-01T22:00:00Z');
const good={day:'2026-01-01',lessons:0,total:3456};
test('JST前日のゼロは有効。欠落・重複・古い日付や異常値は不採用',()=>{
  assert.deepEqual(parseSummary([good],now),{lessons:0,total:3456});
  for(const rows of [[],[good,good],...[{day:'2026-01-02'},{total:null},{lessons:-1},{lessons:3457}]
    .map(o=>[{...good,...o}])])assert.throws(()=>parseSummary(rows,now));
});
test('公式集計をそのまま表示。再実行で加算せず、通信失敗でも連続は維持',async()=>{
  const env={MODE:'daily',ALLOWED_MODE:'daily',SCHEDULED_AT:new Date(now).toISOString(),
    LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy',DRILL_BASE:'2025-12-31:1'};
  const sent=[];
  const line=async(path,body,key)=>{
    if(path==='push')sent.push({text:JSON.stringify(body),key});
    return {type:'limited',value:200,totalUsage:0};
  };
  const load=async()=>parseSummary([good],now);
  await deliver(env,now,load,line);await deliver(env,now+300000,load,line);
  assert.deepEqual(sent[0],sent[1]);
  assert.match(sent[0].text,/3,456回/);assert.match(sent[0].text,/"0回"/);
  await deliver(env,now,async()=>{throw Error('offline')},line);
  assert.match(sent[2].text,/3日🔥/);assert.equal(sent[2].text.match(/未取得/g).length,6);
});
test('実記録の確認は10分限定、同日の定期配信と重複しない',async()=>{
  const at=new Date(now).toISOString();
  const env={MODE:'verify',SCHEDULED_AT:at,ALLOWED_MODE:'verify:'+at,DRILL_BASE:'2025-12-31:1',
    LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'};
  const sent=[];
  const line=async(path,body,key)=>{
    if(path==='push')sent.push({key,body});
    return {type:'limited',value:200,totalUsage:0};
  };
  const load=async()=>parseSummary([good],now);
  await assert.rejects(deliver({...env,ALLOWED_MODE:'daily'},now,load,line));
  await assert.rejects(deliver(env,now+600001,load,line));
  await assert.rejects(deliver(env,now,async()=>({}),line));
  assert.equal(sent.length,0);
  await deliver(env,now,load,line);
  await deliver({...env,MODE:'daily',ALLOWED_MODE:'daily'},now,load,line);
  assert.deepEqual(sent[0],sent[1]);
  assert.match(JSON.stringify(sent[0].body),/3,456回/);
});
