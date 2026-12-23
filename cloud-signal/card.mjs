import {rules} from './signal-rules.mjs';

const ink='#342738', health='#D6EBFF', learning='#FFF4E6', highlight='#FFC078';
const missing='未取得';
const box=(layout,contents,props={})=>({type:'box',layout,contents,...props});
const text=(text,size='sm',props={})=>({type:'text',text,size,color:ink,wrap:true,...props});
const valid=(n,max=99999999)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const minutes=t=>{
  if(typeof t!=='string'||! /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(t))return null;
  const [h,m]=t.split(':').map(Number);
  return 60*h+m;
};
const lights={
  green:['#14995E','#ECFAF2','#B2E8CB'],
  yellow:['#F4B800','#FFF8DC','#F6DD80'],
  red:['#E4404F','#FFF0F1','#F7BDC4'],
  gray:['#9098A3','#F3F4F6','#D6DAE0']
};
function tile(label,key,n,value){
  const state=n==null?'gray':rules[key].findLast(([min])=>n>=min)[1];
  const [lamp,bg,border]=lights[state];
  const dot=box('vertical',[],{width:'22px',height:'22px',cornerRadius:'11px',backgroundColor:lamp,flex:0});
  return box('vertical',[
    box('horizontal',[dot,text(label,'sm',{weight:'bold',flex:1})],{alignItems:'center',spacing:'sm'}),
    text(n==null?missing:value,'lg',{align:'center',weight:'bold',color:n==null?'#535C68':ink,margin:'sm'})
  ],{flex:1,cornerRadius:'12px',backgroundColor:bg,borderWidth:'1px',borderColor:border,paddingAll:'10px'});
}
function line(label,value){
  return box('horizontal',[text(label,'sm',{flex:5}),text(value??missing,'sm',
    {flex:5,align:'end',weight:'bold',color:value==null?'#655866':ink})],
    {spacing:'xs',paddingAll:'4px',alignItems:'center'});
}
export function card(data){
  const {today,yesterday,sleepScore:s,sleepDuration:h,bedtime:b,steps,streak,lessons,total}=data;
  const duration=minutes(h);
  const head=(title,bg)=>box('vertical',[text(title,'md',{weight:'bold'})],{backgroundColor:bg,cornerRadius:'8px',paddingAll:'8px'});
  const rows=[
    head('健康',health),
    box('horizontal',[
      tile('睡眠スコア','score',valid(s,100)?s:null,s+'点'),
      tile('実睡眠時間','duration',duration||null,duration?Math.floor(duration/60)+'時間'+String(duration%60).padStart(2,'0')+'分':null)
    ],{spacing:'sm'}),
    box('horizontal',[
      tile('就寝時刻','bedtime',minutes(b),b),
      tile('歩数（前日）','steps',valid(steps)?steps:null,valid(steps)?steps.toLocaleString('ja-JP')+'歩':null)
    ],{spacing:'sm'}),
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
