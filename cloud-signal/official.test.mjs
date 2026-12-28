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
test('本人の確認は健康3項目と学習3項目がそろった時だけ10分限定、朝便と別で補足と共通の再送防止',async()=>{
  const at=new Date(now).toISOString();
  const env={MODE:'verify',SCHEDULED_AT:at,ALLOWED_MODE:'verify:'+at,DRILL_BASE:'2025-12-31:1',
    LINE_TO_ID_HEALTH:'U'+'0'.repeat(32),LINE_CHANNEL_ACCESS_TOKEN_HEALTH:'dummy'};
  const sent=[];
  const line=async(path,body,key)=>{
    if(path==='push')sent.push({key,body});
    return {type:'limited',value:200,totalUsage:0};
  };
  const full={...parseSummary([good],now),sleepScore:80,bedtime:'23:00',sleepDuration:'07:00',steps:0};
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
