import {test} from 'node:test';
import assert from 'node:assert/strict';
import {card} from './card.mjs';
const date={today:'2026-01-02',yesterday:'2026-01-01'};
function check([sleepScore,sleepDuration,bedtime,steps],colors){
  const data={...date,sleepScore,sleepDuration,bedtime,steps,lessons:0,streak:8,total:98};
  const rows=card(data).contents.body.contents;
  const cells=rows.slice(1,3).flatMap(r=>r.contents);
  const rgb={g:'#14995E',y:'#F4B800',r:'#E4404F',x:'#9098A3'};
  assert.deepEqual(cells.map(c=>c.contents[0].contents[0].backgroundColor),[...colors].map(k=>rgb[k]));
  assert.deepEqual(rows.slice(4).map(r=>r.contents[1].text),['8日','0回','98回']);
  for(const [i,c] of cells.entries())assert.equal(c.contents[1].text==='未取得',colors[i]==='x');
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
