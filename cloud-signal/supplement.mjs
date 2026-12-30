import {neon} from '@neondatabase/serverless';

// The three items of the first shortcut. The score comes from a second one, often later.
export function completeHealth(data){
  return Number.isInteger(data.steps)&&data.steps>=0&&data.steps<=200000&&
    [data.sleepDuration,data.bedtime].every(s=>typeof s==='string'&&/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(s))&&
    !/^0?0:00$/.test(data.sleepDuration);
}

export const lacksScore=data=>completeHealth(data)&&!Number.isInteger(data.sleepScore);
export const completeAll=data=>completeHealth(data)&&!lacksScore(data);
// The score is saved a minute or two after the three items. A supplement run waits
// this long for it (the job ends at three minutes). The 07:00 card never waits.
export const SCORE_WAIT=100000,SCORE_STEP=20000;
// Before 09:00 JST a supplement needs all four. From 09:00 on, the three items may go
// out first, unless an earlier card of the day already had them.
export const holdForScore=time=>new Date(time+32400000).getUTCHours()<9;

export async function notice(env,action,day){
  if(!env.DRILL_SUMMARY_URL)throw Error('CONFIG');
  const sql=neon(env.DRILL_SUMMARY_URL,{fetchOptions:{signal:AbortSignal.timeout(12000),redirect:'error'}});
  // Keep the reader's default read-only. Only the bounded notice function can write.
  let row;
  try{
    if(action==='read'){
      [row]=await sql`SELECT morning_card.notice('read') AS pending`;
    }else if(action.startsWith('base_')){
      const [,rows]=await sql.transaction([
        sql`SET TRANSACTION READ WRITE`,
        sql`SELECT morning_card.notice_base(${action.slice(5)}::text,${day}::date) AS pending`
      ]);
      [row]=rows;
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
