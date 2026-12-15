import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync('kancolle-safety.user.js','utf8');
for(const readyState of ['complete','interactive','loading']){
 const nodes={'.chip':{},'.body':{},'.panel':{classList:{toggle(){}}}};
 const root={set innerHTML(v){},querySelector:s=>nodes[s],querySelectorAll:()=>[],addEventListener(){}};
 const docListeners={},winListeners={};
 const doc={readyState,documentElement:{appendChild(){}},body:{appendChild(){}},createElement:()=>({style:{},attachShadow:()=>root}),addEventListener:(k,f)=>docListeners[k]=f,querySelectorAll:()=>[]};
 const window={addEventListener:(k,f)=>winListeners[k]=f};
 vm.runInNewContext(source,{window,document:doc,localStorage:{getItem:()=>null},URL,console,setTimeout:()=>0,clearTimeout(){}});
 if(readyState==='loading')docListeners.DOMContentLoaded();
 assert.ok(nodes['.body'].innerHTML.includes('第4艦隊'),readyState+': totals must render on first startup');
 winListeners.message({origin:'https://example.kancolle-server.com',data:{__KCS_SAFE25_API__:{path:'/kcsapi/api_port/port',data:{api_ship:[{api_id:1,api_lv:10,api_nowhp:20,api_maxhp:20,api_slot:[],api_taiku:[10],api_karyoku:[20],api_taisen:[30],api_sakuteki:[40]}],api_deck_port:[{api_id:1,api_ship:[1]}]}}}});
 assert.ok(nodes['.chip'].textContent.includes('待機'));
 assert.ok(nodes['.body'].innerHTML.includes('<td>10</td>'));
 const emit=(path,data)=>winListeners.message({origin:'https://example.kancolle-server.com',data:{__KCS_SAFE25_API__:{path:'/kcsapi/'+path,data}}});
 const condTable=()=>nodes['.body'].innerHTML.match(/<table aria-label="艦隊別Cond">.*?<\/table>/)?.[0]||'';
 assert.match(condTable(),/第2艦隊.*未取得/);
 emit('api_start2/getData',{api_mst_ship:[{api_id:10,api_name:'艦<甲>'},{api_id:20,api_name:'艦乙'},{api_id:30,api_name:'艦丙'}]});
 emit('api_port/port',{api_ship:[
  {api_id:1,api_ship_id:10,api_cond:77},
  {api_id:2,api_ship_id:20,api_cond:0},
  {api_id:3,api_ship_id:30},
 ],api_deck_port:[
  {api_id:1,api_ship:[1,-1]},
  {api_id:2,api_ship:[-1]},
  {api_id:3,api_ship:[3]},
  {api_id:4,api_ship:[2]},
 ]});
 assert.match(nodes['.body'].innerHTML,/記録停止/);
 assert.match(condTable(),/第1艦隊.*艦&lt;甲&gt; <strong>✨77<\/strong>/);
 assert.match(condTable(),/第2艦隊.*編成なし/);
 assert.match(condTable(),/第3艦隊.*艦丙 <strong>\?<\/strong>/);
 assert.match(condTable(),/第4艦隊.*艦乙 <strong>🔴0<\/strong>/);
 emit('api_get_member/ship_deck',{api_ship_data:[{api_id:2,api_cond:49}]});
 assert.match(condTable(),/第4艦隊.*艦乙 <strong>49<\/strong>/);
 assert.doesNotMatch(condTable(),/🔴0/);

}
console.log('PASS: actual startup and port-message rendering in complete/interactive/loading documents');
