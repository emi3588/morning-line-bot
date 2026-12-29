import {dates} from './sheet.mjs';

const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function parseHealth(rows,time){
  const {today,yesterday}=dates(time);
  if(rows.length!==1||rows[0]?.wake_day!==today||rows[0].step_day!==yesterday)
    throw Error('HEALTH_DATE');
  const {score,duration,bedtime,steps}=rows[0];
  const integer=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max?n:null;
  const hhmm=s=>typeof s==='string'&&clock.test(s)?s:null;
  return {sleepScore:integer(score,100),sleepDuration:duration==='00:00'?null:hhmm(duration),
    bedtime:hhmm(bedtime),steps:integer(steps,200000)};
}

// A missing field is normal. A failed query must be visible without logging personal data.
export async function combineSources(mode,study,health){
  const [a,b]=await Promise.allSettled([study,health]);
  if(a.status==='rejected'||b.status==='rejected'){
    if(mode!=='daily')throw Error(b.status==='rejected'?'HEALTH':'DRILL');
    if(a.status==='rejected')console.warn('DRILL_READ_FAILED');
    if(b.status==='rejected')console.warn('HEALTH_READ_FAILED');
  }
  return {...(a.value??{streak:null,total:null,lessons:null}),...b.value};
}
