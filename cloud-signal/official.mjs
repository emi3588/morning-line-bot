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
  const sql=neon(env.DRILL_SUMMARY_URL,{fetchOptions:{signal:AbortSignal.timeout(15000),redirect:'error'}});
  const [rows]=await sql.transaction([
    sql`SELECT day, lessons, total FROM morning_card.summary`
  ],{readOnly:true});
  return parseSummary(rows,time);
}
