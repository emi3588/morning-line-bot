import {neon} from '@neondatabase/serverless';

// The three automatic items. The sleep score is typed in by hand, so a missing
// score never holds back or repeats a delivery; the card shows it as not taken.
export function completeHealth(data){
  return Number.isInteger(data.steps)&&data.steps>=0&&data.steps<=200000&&
    [data.sleepDuration,data.bedtime].every(s=>typeof s==='string'&&/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(s))&&
    !/^0?0:00$/.test(data.sleepDuration);
}

export async function notice(env,action,day){
  if(!env.DRILL_SUMMARY_URL)throw Error('CONFIG');
  const sql=neon(env.DRILL_SUMMARY_URL,{fetchOptions:{signal:AbortSignal.timeout(12000),redirect:'error'}});
  // Keep the reader's default read-only. Only the bounded notice function can write.
  let row;
  try{
    if(action==='read'){
      [row]=await sql`SELECT morning_card.notice('read') AS pending`;
    }else{
      const [,rows]=await sql.transaction([
        sql`SET TRANSACTION READ WRITE`,
        sql`SELECT morning_card.notice_delivery(${action}::text,${day}::date) AS pending`
      ]);
      [row]=rows;
    }
  }catch{throw Error(action==='read'?'NOTICE_READ':'NOTICE_WRITE')}
  if(typeof row?.pending!=='boolean')throw Error('NOTICE');
  return row.pending;
}
