// Former learning-report.yml reads the first visible sheet. No health sheet.
const iso=t=>new Date(t).toISOString().slice(0,10);
export function dates(time){
  return {today:iso(time+32400000),yesterday:iso(time-54000000)};
}
// One-time private setting: YYYY-MM-DD:count. Compare calendar dates, not run times.
export function drillDays(time,base){
  const match=/^(\d{4}-\d{2}-\d{2}):([1-9]\d{0,7})$/.exec(base??'');
  if(!match)return null;
  const start=Date.parse(match[1]);
  if(!Number.isFinite(start)||iso(start)!==match[1])return null;
  const days=(Date.parse(dates(time).today)-start)/86400000;
  return days<0?null:Number(match[2])+days;
}
function day(value){
  if(typeof value==='number' && value>=36526 && value<73051)
    return iso((Math.floor(value)-25569)*86400000);
  const m=/^(20\d\d)[年/-](\d\d?)[月/-](\d\d?)日?$/.exec(String(value).trim());
  return m && m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
}
function count(v){
  const text=String(v??'').trim();
  if(!/^(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:回|日|件)?$/.test(text))return null;
  return Number(text.replace(/[,日回件]/g,''));
}
export function readRows(rows,time){
  const [head,...data]=rows;
  const {today,yesterday}=dates(time);
  const labelled=head && ['日付','連続','累計'].every((name,i)=>String(head[[0,1,6][i]]).trim()===name);
  if(!labelled){
    // Original A2:S used positional columns. Require distinct matching records.
    const days=new Set();
    for(const r of data){
      const d=day(r[0]) || (/^(?:0?[1-9]|1[0-2])\/(?:0?[1-9]|[12]\d|3[01])$/.test(String(r[0]).trim())?String(r[0]):null);
      const streak=count(r[1]),completed=count(r[3]),total=count(r[6]);
      if(d && streak!==null && completed!==null && total!==null && total>=completed)days.add(d);
    }
    if(days.size<3)throw Error('SCHEMA');
  }
  const find=d=>{
    const hits=data.filter(r=>day(r[0])===d);
    return hits.length===1?hits[0]:null;
  };
  const row=find(yesterday),prior=find(iso(time-54000000-86400000));
  const total=count(row?.[6]),before=count(prior?.[6]);
  // D is a completion snapshot. A daily count requires two consecutive totals.
  const lessons=total!==null && before!==null && total>=before?total-before:null;
  return {today,yesterday,streak:null,total,lessons};
}
export async function fromSheets(env,time){
  const {google}=await import('googleapis');
  const {client_email,private_key}=JSON.parse(env.GOOGLE_CREDENTIALS_JSON);
  if(!client_email||!private_key||!/^[A-Za-z0-9_-]+$/.test(env.SHEET_ID||''))throw Error('CONFIG');
  const auth=new google.auth.JWT({email:client_email,key:private_key,scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']});
  const sheets=google.sheets({version:'v4',auth});
  const {data}=await sheets.spreadsheets.values.get({spreadsheetId:env.SHEET_ID,range:'A1:G',
    valueRenderOption:'UNFORMATTED_VALUE',dateTimeRenderOption:'SERIAL_NUMBER'},{timeout:15000});
  return readRows(data.values,time);
}
