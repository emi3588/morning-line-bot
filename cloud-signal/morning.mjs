import {neon} from '@neondatabase/serverless';
import {fromSheets} from './sheet.mjs';
import {parseHealth,combineSources} from './health.mjs';

// Drill numbers: the owner's sheet. Health: the Apple Watch view. Either may fail alone.
export async function morningRecord(env,time){
  if(!env.DRILL_SUMMARY_URL)throw Error('CONFIG');
  const health=async()=>{
    const sql=neon(env.DRILL_SUMMARY_URL,{fetchOptions:{signal:AbortSignal.timeout(15000),redirect:'error'}});
    const [rows]=await sql.transaction([sql`SELECT wake_day, step_day, score, duration, bedtime, steps FROM morning_card.health`],{readOnly:true});
    return parseHealth(rows,time);
  };
  return combineSources(env.MODE,fromSheets(env,time),health());
}
