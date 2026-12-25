import {neon} from '@neondatabase/serverless';

export function completeHealth(data){
  return Number.isInteger(data.sleepScore)&&data.sleepScore>=0&&data.sleepScore<=100&&
    Number.isInteger(data.steps)&&data.steps>=0&&data.steps<=200000&&
    [data.sleepDuration,data.bedtime].every(s=>typeof s==='string'&&/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(s))&&
    !/^0?0:00$/.test(data.sleepDuration);
}

export async function notice(env,action){
  if(!env.DRILL_SUMMARY_URL)throw Error('CONFIG');
  const sql=neon(env.DRILL_SUMMARY_URL,{fetchOptions:{signal:AbortSignal.timeout(12000),redirect:'error'}});
  const [row]=await sql`SELECT morning_card.notice(${action}::text) AS pending`;
  if(typeof row?.pending!=='boolean')throw Error('NOTICE');
  return row.pending;
}
