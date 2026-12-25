import {neon} from '@neondatabase/serverless';
import {dates} from './sheet.mjs';

export function parseSummary(rows,time){
  const [row]=rows;
  const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999;
  if(rows.length!==1||row?.day!==dates(time).yesterday||
     !valid(row.lessons)||!valid(row.total)||row.total<row.lessons)throw Error('SUMMARY');
  return {lessons:row.lessons,total:row.total};
}

export async function officialSummary(env,time){
  if(!env.DRILL_SUMMARY_URL)throw Error('CONFIG');
  const {parseHealth,combineSources}=await import('./health.mjs');
  const read=async(query,parse)=>{
    const sql=neon(env.DRILL_SUMMARY_URL,{fetchOptions:{signal:AbortSignal.timeout(15000),redirect:'error'}});
    const [rows]=await sql.transaction([query(sql)],{readOnly:true});
    return parse(rows,time);
  };
  return combineSources(env.MODE,
    read(sql=>sql`SELECT day, lessons, total FROM morning_card.summary`,parseSummary),
    read(sql=>sql`SELECT wake_day, step_day, score, duration, bedtime, steps FROM morning_card.health`,parseHealth));
}
