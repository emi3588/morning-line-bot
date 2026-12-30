import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {card} from './card.mjs';
import {dates} from './sheet.mjs';
import {morningRecord} from './morning.mjs';
function lineClient(token) {
  return async (path,body,key) => {
    if (!token) throw Error('CHANNEL');
    const res=await fetch('https://api.line.me/v2/bot/message/'+path,{
      redirect:'error', method:body?'POST':'GET',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(key?{'X-Line-Retry-Key':key}:{})},
      body:body?JSON.stringify(body):undefined
    });
    if (key && res.status===409 && res.headers.has('x-line-accepted-request-id')) return 'already-accepted';
    if (res.status!==200) throw Error('LINE_'+res.status);
    return body?'accepted':res.json();
  };
}
function retryKey(day,to) {
  // Stable for this recipient/day, including delayed runs and manual retries.
  const hex=createHash('sha256').update('signal:'+day+':'+to).digest('hex');
  return [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-');
}

import {completeAll,completeHealth,holdForScore,lacksScore,notice,SCORE_STEP,SCORE_WAIT} from './supplement.mjs';
import {updateSlot} from './worker.mjs';
export async function deliver(env,now=Date.now(),load=morningRecord,line=lineClient(env.LINE_CHANNEL_ACCESS_TOKEN_HEALTH),state=notice,pause=ms=>new Promise(done=>setTimeout(done,ms))){
  const mode=env.MODE, to=env.LINE_TO_ID_HEALTH;
  if(!['check','test','daily','verify'].includes(mode)||!/^U[a-f0-9]{32}$/.test(to||'')||
    !env.LINE_CHANNEL_ACCESS_TOKEN_HEALTH)throw Error('CONFIG');
  if(mode==='verify'){
    const age=now-Date.parse(env.SCHEDULED_AT);
    if(!Number.isFinite(age)||age<0||age>600000||env.ALLOWED_MODE!=='verify:'+env.SCHEDULED_AT)
      throw Error('NOT_ENABLED');
  }else if(mode!=='check'&&env.ALLOWED_MODE!==mode)throw Error('NOT_ENABLED');
  const started=Date.now();
  let update=false,at;
  if(mode==='daily'){
    at=Date.parse(env.SCHEDULED_AT);
    update=updateSlot(new Date(at));
    const regular=new Date(at).getUTCHours()===22&&[0,5].includes(new Date(at).getUTCMinutes());
    const beforeNoon=new Date(now+32400000).getUTCHours()<12;
    if(!Number.isFinite(at)||at>now+5000||now-at>1800000||(!regular&&!update))throw Error('TIME');
    if(update&&(!beforeNoon||!await state(env,'read',dates(now).today)))return;
  }

  const current=async()=>{
    let record;
    try{record=await load(env,now)}
    catch(error){
      if(mode!=='daily')throw error;
      record={streak:null,lessons:null,total:null};
    }
    return {...record,...dates(now)};
  };
  if(mode==='check'){
    const failures=[];
    let data=dates(now);
    try{data=await current()}catch{failures.push('DRILL')}
    if(env.DRILL_SUMMARY_URL)await state(env,'read',data.today);
    try{
      const q=await line('quota'),u=await line('quota/consumption');
      if(q.type!=='limited'||q.value!==200||!Number.isInteger(u.totalUsage)||u.totalUsage<0||u.totalUsage>=190)
        failures.push('LIMIT');
    }catch{failures.push('CHANNEL')}
    try{await line('validate/push',{messages:[card(data)]})}catch{failures.push('FORMAT')}
    if(failures.length)throw Error('CHECK '+failures.join(' '));
    return;
  }
  const quota=await line('quota'), used=await line('quota/consumption');
  if(quota.type!=='limited'||quota.value!==200||!Number.isInteger(used.totalUsage)||
    used.totalUsage<0||used.totalUsage>=190)throw Error('QUOTA');
  let data=mode==='test' ? {...dates(now),sleepScore:92,sleepDuration:'06:35',
    bedtime:'23:15',steps:null,streak:8,lessons:3,total:1200} : await current();
  if(update){
    for(let waited=0;waited<SCORE_WAIT&&Date.now()-started<SCORE_WAIT&&lacksScore(data);waited+=SCORE_STEP){
      await pause(SCORE_STEP);
      const next=await current();
      // A failed read must not take away what is already there.
      if(completeHealth(next))data=next;
    }
  }
  // Three items without the score: once a day, and only if no card has shown them yet.
  // An unreadable note counts as shown; the score still brings all four later.
  const three=update&&lacksScore(data);
  if(update&&!completeHealth(data))return;
  if(three&&(holdForScore(at)||await state(env,'base_read',data.today).catch(()=>true)))return;
  if(mode==='verify'&&[data.streak,data.lessons,data.total].some(n=>!Number.isSafeInteger(n)))
    throw Error('CONFIG');
  if(mode==='verify'&&!completeHealth(data))throw Error('HEALTH');
  const message=card(data);
  if(mode==='verify'){
    message.contents.header.contents[0].contents[0].text='確認｜今日の健康信号';
    message.altText='確認｜今日の健康信号';
  }
  if(update){
    message.contents.header.contents[0].contents[0].text='補足｜今日の健康信号';
    message.altText='補足｜今日の健康信号';
  }
  if(mode==='test'){
    message.contents.header.contents[0].contents[0].text='テスト｜架空データ・表示確認用';
    message.altText='テスト｜今日の健康信号（架空データ）';
  }
  const messages=[message];
  await line('validate/push',{messages});
  if(mode==='check')return;
  if(update&&new Date(now+(Date.now()-started)+32400000).getUTCHours()>=12)return;
  if(mode==='verify'){
    const finalTime=now+Date.now()-started;
    if(finalTime-Date.parse(env.SCHEDULED_AT)>600000||dates(finalTime).today!==data.today)
      throw Error('TIME');
  }
  const scope=three?'three':(update||mode==='verify')?'supplement':mode==='test'?'test:classic-seven':'daily';
  const morning=mode==='daily'&&!update;
  const missing=!completeAll(data),had=completeHealth(data)?'yes':'no';
  const base=async action=>{
    try{await state(env,'base_'+action,data.today)}
    catch{if(env.DRILL_SUMMARY_URL)console.warn('NOTICE_BASE_FAILED')}
  };
  let prior;
  if(morning){
    // Never suppress the regular drill card on a database outage.
    try{prior=await state(env,missing?'stage_missing':'stage_full',data.today)}
    catch{if(env.DRILL_SUMMARY_URL)console.warn('NOTICE_STAGE_FAILED')}
    await base('stage_'+had);
  }
  const status=await line('push',{to,messages},retryKey(scope+':'+data.today,to));
  if(three){
    // The latch stays open for the score. A failed note repeats the same retry key.
    await base('yes');
    return;
  }
  if(update||mode==='verify'){
    if(status==='accepted'||status==='already-accepted')await state(env,'done',data.today);
    if(mode==='verify')return status;
    return; // Never publish readiness in workflow logs.
  }
  if(morning&&status==='accepted'){
    await state(env,missing?'wait':'full',data.today);
    await base(had);
  }
  if(morning&&status==='already-accepted'){
    // A retry's payload may differ. Never infer the original from a new snapshot.
    if(prior!==true){
      if(prior===false)await state(env,'full',data.today);
      throw Error('NOTICE_UNKNOWN');
    }
    await state(env,'recover',data.today);
  }
  return status;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  deliver({MODE:process.env.MODE,ALLOWED_MODE:process.env.ALLOWED_MODE,SCHEDULED_AT:process.env.SCHEDULED_AT,
    LINE_CHANNEL_ACCESS_TOKEN_HEALTH:process.env.LINE_CHANNEL_ACCESS_TOKEN_HEALTH,
    LINE_TO_ID_HEALTH:process.env.LINE_TO_ID_HEALTH,
    GOOGLE_CREDENTIALS_JSON:process.env.GOOGLE_CREDENTIALS_JSON,SHEET_ID:process.env.SHEET_ID,
    DRILL_SUMMARY_URL:process.env.DRILL_SUMMARY_URL}).then(status=>{if(status==='accepted'||status==='already-accepted')console.log('LINE '+status)}).catch(e=>{
    console.error(/^(CONFIG|NOTICE(?:_UNKNOWN|_READ|_WRITE)?|CHECK(?: (?:DRILL|LIMIT|CHANNEL|FORMAT)){1,3})$/.test(e.message)?e.message:'Connection or validation failed');process.exitCode=1;
  });
}
