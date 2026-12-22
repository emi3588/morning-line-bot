import {evaluateSleepScoreSignal,evaluateSleepDurationSignal,evaluateBedtimeSignal,
  evaluateStepsSignal} from '../health-dashboard-ci/src/signals.mjs';

const ink='#342738', health='#D6EBFF', learning='#FFF4E6', highlight='#FFC078';
const missing='未取得';
const box=(layout,contents,props={})=>({type:'box',layout,contents,...props});
const text=(text,size='sm',props={})=>({type:'text',text,size,color:ink,wrap:true,...props});
const valid=(n,max=99999999)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const clock=t=>typeof t==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);
const dots={green:'🟢',red:'🔴',yellow:'🟡'};
function line(label,value,signal){
  const dot=signal?dots[signal]+' ':'';
  return box('horizontal',[text(label,'sm',{flex:5}),text(dot+(value??missing),'sm',
    {flex:5,align:'end',weight:'bold',color:value==null?'#655866':ink})],
    {spacing:'xs',paddingAll:'4px',alignItems:'center'});
}
export function card(data){
  const {today,yesterday,sleepScore:s,sleepDuration:h,bedtime:b,steps,streak,lessons,total}=data;
  const duration=clock(h)&&h!=='00:00';
  const head=(title,bg)=>box('vertical',[text(title,'md',{weight:'bold'})],{backgroundColor:bg,cornerRadius:'8px',paddingAll:'8px'});
  const rows=[
    head('健康',health),
    line('睡眠スコア',valid(s,100)?s+'点':null,valid(s,100)&&evaluateSleepScoreSignal(s)),
    line('実睡眠時間',duration?Number(h.slice(0,2))+'時間'+h.slice(3)+'分':null,duration&&evaluateSleepDurationSignal(h)),
    line('就寝時刻',clock(b)?b:null,clock(b)&&evaluateBedtimeSignal(b)),
    line('歩数（前日）',valid(steps)?steps.toLocaleString('ja-JP')+'歩':null,valid(steps)&&evaluateStepsSignal(steps)),
    head('学習',learning),
    line('ドリル連続日数',valid(streak)?streak+'日':null),
    line('前日のレッスン数',valid(lessons)?lessons.toLocaleString('ja-JP')+'回':null),
    line('累計レッスン数',valid(total)?total.toLocaleString('ja-JP')+'回':null)
  ];
  return {type:'flex',altText:'今日の健康信号',contents:{type:'bubble',size:'mega',
    header:box('vertical',[text('今日の健康信号','xl',{weight:'bold',align:'center'}),
      text(today.replaceAll('-','/'),'sm',{align:'center'})],{paddingAll:'14px',backgroundColor:highlight}),
    body:box('vertical',rows,{paddingAll:'12px',spacing:'sm',backgroundColor:'#FFFFFF'}),
    footer:box('vertical',[text('睡眠は起床日、歩数と学習は'+yesterday.slice(5).replace('-','/')+'分','xs',{align:'center'})],
      {paddingAll:'10px',backgroundColor:learning})}};
}
