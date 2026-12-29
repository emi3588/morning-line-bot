import {createSign} from 'node:crypto';

// The owner types the three drill numbers into the first tab of the existing learning sheet,
// on the row dated the day that was studied. Same positions as the former learning report:
// A = date, B = streak, G = total. The daily count has its own column (H), found by its heading:
// D ("レッスン") is a running figure, never a daily one.
export const DAILY='1日分のレッスン数';
const iso=t=>new Date(t).toISOString().slice(0,10);
export function dates(time){
  return {today:iso(time+32400000),yesterday:iso(time-54000000)};
}
function day(value){
  if(typeof value==='number' && value>=36526 && value<73051)
    return iso((Math.floor(value)-25569)*86400000);
  const m=/^(20\d\d)[年/-](\d\d?)[月/-](\d\d?)日?$/.exec(String(value??'').trim());
  return m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):null;
}
function monthDay(value){
  const m=/^(\d\d?)[/月](\d\d?)日?$/.exec(String(value??'').trim());
  return m?m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'):null;
}
export function count(v){
  const text=String(v??'').normalize('NFKC').trim();
  if(!/^(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:回|日|件)?$/.test(text))return null;
  return Number(text.replace(/[,日回件]/g,''));
}
const heading=v=>String(v??'').replace(/\s/g,'');

// An empty or unreadable cell stays null ("未取得"). Never fall back to another day's row.
export function readRows(rows,time){
  if(!Array.isArray(rows)||!rows.length)throw Error('SHEET');
  const [head,...data]=rows;
  const {today,yesterday}=dates(time);
  const named=head.flatMap((h,i)=>heading(h)===DAILY?[i]:[]);
  const daily=named.length===1?named[0]:null;
  const cells=r=>({streak:count(r[1]),lessons:daily===null?null:count(r[daily]),total:count(r[6])});
  const filled=data.filter(r=>{
    const c=cells(r);
    return (day(r[0])||monthDay(r[0]))&&[c.streak,c.lessons,c.total].some(n=>n!==null);
  });
  if(!filled.length)throw Error('SHEET');
  const isDay=(r,d)=>day(r[0])===d||monthDay(r[0])===d.slice(5);
  const hits=filled.filter(r=>isDay(r,yesterday));
  const none={streak:null,lessons:null,total:null};
  if(hits.length!==1)return none;
  // "12/28" carries no year, so last year's row would match too. Trust it only as the newest entry.
  if(!day(hits[0][0])&&filled.filter(r=>!isDay(r,today)).at(-1)!==hits[0])return none;
  const c=cells(hits[0]);
  if(c.total!==null&&c.lessons!==null&&c.total<c.lessons)c.total=c.lessons=null;
  if(c.streak===0&&c.lessons>0)c.streak=c.lessons=null;
  return c;
}

async function json(url,options){
  const res=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('SHEET');
  return res.json();
}
export async function fromSheets(env,time){
  const {client_email,private_key}=JSON.parse(env.GOOGLE_CREDENTIALS_JSON||'{}');
  if(!client_email||!private_key||!/^[A-Za-z0-9_-]+$/.test(env.SHEET_ID||''))throw Error('CONFIG');
  const aud='https://oauth2.googleapis.com/token';
  const iat=Math.floor(Date.now()/1000);
  const part=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned=part({alg:'RS256',typ:'JWT'})+'.'+part({iss:client_email,aud,iat,exp:iat+600,
    scope:'https://www.googleapis.com/auth/spreadsheets.readonly'});
  const assertion=unsigned+'.'+createSign('RSA-SHA256').update(unsigned).sign(private_key,'base64url');
  const {access_token}=await json(aud,{method:'POST',
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
  const {values}=await json('https://sheets.googleapis.com/v4/spreadsheets/'+env.SHEET_ID+
    '/values/A1:Z?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER',
    {headers:{Authorization:'Bearer '+access_token}});
  // The pre-delivery check must prove this is the right sheet, daily column included.
  if(env.MODE==='check'&&values?.[0]?.filter(h=>heading(h)===DAILY).length!==1)throw Error('SHEET');
  return readRows(values,time);
}
