import {rules} from './signal-rules.mjs';

const ink='#17283F', sky='#EFF8FE', blue='#007BB9', muted='#495F78';
const missing='未取得';
const box=(layout,contents,props={})=>({type:'box',layout,contents,...props});
const text=(text,size='sm',props={})=>({type:'text',text,size,color:ink,wrap:true,...props});
const valid=(n,max=99999999)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const minutes=t=>{
  if(typeof t!=='string'||! /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(t))return null;
  const [h,m]=t.split(':').map(Number);
  return 60*h+m;
};
const lights={green:'#10B981',yellow:'#FBBF24',red:'#EF4444',gray:'#949EAC'};
const panel={backgroundColor:'#FFFFFF',cornerRadius:'12px',borderWidth:'1px',borderColor:'#DFEAF2',
  paddingAll:'10px',alignItems:'center',spacing:'sm'};
const center=(value,size,props={})=>text(value,size,{align:'center',weight:'bold',...props});
const lamp=(state,size)=>box('vertical',[],{width:size+'px',height:size+'px',
  cornerRadius:size/2+'px',backgroundColor:lights[state]});
function tile(label,value,state){
  return box('vertical',[
    center(label,'xs'),
    ...(state?[lamp(state,36)]:[]),
    center(value??missing,state?'lg':'md',{color:value==null?muted:ink})
  ],{...panel,flex:1,paddingAll:state?'10px':'6px',justifyContent:'center'});
}
function dateLabel(iso){
  const [y,m,d]=iso.split('-').map(Number);
  return y+'年'+m+'月'+d+'日（'+'日月火水木金土'[new Date(Date.UTC(y,m-1,d)).getUTCDay()]+'）';
}
export function card(data){
  const {today,yesterday,sleepScore:s,sleepDuration:h,bedtime:b,steps,streak,lessons,total}=data;
  const metrics=[
    ['睡眠スコア','score',valid(s,100)?s:null,String(s)],
    ['実睡眠時間','duration',minutes(h)||null,h],
    ['就寝時刻','bedtime',minutes(b),b],
    ['歩数（前日）','steps',valid(steps)?steps:null,String(steps)]
  ];
  const states=metrics.map(([,key,n])=>n==null?'gray':rules[key].findLast(([min])=>n>=min)[1]);
  const overall=['red','yellow','green','gray'].find(color=>states.includes(color));
  const count=states.filter(color=>color!=='gray').length;
  const note=count===0?'判定データなし':(count<4?count+'/4項目で判定　':'')+'※1項目でも赤なら全体は赤';
  const cells=metrics.map(([label,,n,value],i)=>tile(label,n==null?null:value,states[i]));
  const row=contents=>box('horizontal',contents,{spacing:'sm'});
  const study=(label,n,unit)=>tile(label,valid(n)?n.toLocaleString('ja-JP')+unit:null);
  const section=title=>text(title,'xs',{weight:'bold',color:muted,margin:'md'});
  return {type:'flex',altText:'今日の健康信号',contents:{type:'bubble',size:'mega',
    header:box('vertical',[box('vertical',[
      center('HEALTH CHECK','xxs',{color:muted}),
      center('今日の健康信号','xl',{color:blue}),
      center(dateLabel(today),'sm',{color:blue})
    ],{...panel,borderColor:'#C9E9FC'})],{paddingAll:'12px',paddingBottom:'0px',backgroundColor:sky}),
    body:box('vertical',[
      box('vertical',[center('💊 健康度（全体）','sm',{color:'#006DA4'}),lamp(overall,72),
        center(note,'xxs',{color:muted,weight:'regular'})],{...panel,borderColor:({red:'#FAD5D5',green:'#BCEBDA',yellow:'#FBE6AC',gray:'#DCE2EA'})[overall]}),
      section('健康4項目の内訳'),row(cells.slice(0,2)),row(cells.slice(2)),
      section('学習3項目'),row([study('ドリル\n連続日数',streak,'日🔥'),
        study('前日の\nレッスン数',lessons,'回'),study('累計\nレッスン数',total,'回')]),
      center('睡眠・連続は当日、歩数・レッスンは'+yesterday.slice(5).replace('-','/')+'分','xxs',{color:muted,weight:'regular'})
    ],{paddingAll:'12px',spacing:'sm',backgroundColor:sky})}};
}
