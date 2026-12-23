import {test} from 'node:test';
import assert from 'node:assert/strict';
import {card} from './card.mjs';
const date={today:'2026-01-02',yesterday:'2026-01-01'};
function check([sleepScore,sleepDuration,bedtime,steps],colors){
  const data={...date,sleepScore,sleepDuration,bedtime,steps,lessons:0,streak:8,total:98};
  const rows=card(data).contents.body.contents;
  const cells=rows.slice(2,4).flatMap(r=>r.contents);
  const rgb={g:'#10B981',y:'#FBBF24',r:'#EF4444',x:'#949EAC'};
  assert.deepEqual(cells.map(c=>c.contents[1].backgroundColor),[...colors].map(k=>rgb[k]));
  assert.equal(rows[0].contents[1].backgroundColor,rgb[[...'rygx'].find(k=>colors.includes(k))]);
  assert.deepEqual(rows[5].contents.map(c=>c.contents[1].text),['8日🔥','0回','98回']);
  for(const [i,c] of cells.entries())assert.equal(c.contents[2].text==='未取得',colors[i]==='x');
  assert.ok(Buffer.byteLength(JSON.stringify(card(data).contents))<30000);
}
test('緑黄赤の判定境界と深夜',()=>{
  check([90,'07:00','22:00',8000],'gggg');
  check([89,'06:59','22:01',7999],'yyyy');
  check([71,'06:00','23:00',5000],'yyyy');
  check([70,'05:59','23:01',4999],'rrrr');
  check([0,'0:30','00:00',0],'rrgr');
});
test('未取得は灰色、他項目と学習数値は維持',()=>{
  check([],'xxxx');check([101,'00:00','24:10',-1],'xxxx');
  check([91,'6:30','23:40',null],'gyrx');
});
test('部分取得は件数を示し、取得分の黄を優先',()=>{
  check([95,'06:30',null,null],'gyxx');
  const {header,body}=card({...date,steps:8500}).contents;
  assert.equal(header.contents[0].contents[2].text,'2026年1月2日（金）');
  assert.match(body.contents[0].contents[2].text,/1\/4/);
  assert.equal(body.contents[0].contents[1].backgroundColor,'#10B981');
});
