// ==UserScript==
// @name         艦これ Safari Safety v2.5
// @namespace    https://github.com/ugakky/kancolle-SAFARI
// @version      2.7.1
// @description  受動API表示・大破警告・ダメコン判定・画面端ブロッカー・艦これDB書き出し・ローカルスクショ
// @match        *://*.dmm.com/*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        none
// ==/UserScript==

(() => {
'use strict';
const VERSION='2.7.1';
const API_MSG='__KCS_SAFE25_API__', SHOT_REQ='__KCS_SAFE25_SCREENSHOT_REQ__', SHOT_RES='__KCS_SAFE25_SCREENSHOT_RES__';
const CFG_KEY='__KCS_SAFE25_CONFIG__';
const DEFAULT_CFG={guardRight:0.58,guardTop:0.08,guardBottom:0.96,unlockTripleTap:true};
const clamp=(v,a,b)=>Math.min(b,Math.max(a,Number(v)));
function loadCfg(){try{return {...DEFAULT_CFG,...JSON.parse(localStorage.getItem(CFG_KEY)||'{}')};}catch(_){return {...DEFAULT_CFG};}}
const C=loadCfg();
function saveCfg(){try{localStorage.setItem(CFG_KEY,JSON.stringify(C));}catch(_){}}
const S={master:{raw:{},ships:new Map(),slots:new Map()},ships:new Map(),slots:new Map(),decks:new Map(),memberRaw:new Map(),latestRaw:new Map(),capturedAt:new Map(),quests:new Map(),questPages:new Set(),questMeta:{},airBases:new Map(),airExpanded:new Map(),combined:0,sortieDeck:1,fleet1:[],fleet2:[],hpAfter:new Map(),dcUncertain:new Set(),sortie:null,completedSorties:[],apiCount:0,lastApi:'',bridge:false,uncertain:false,uncertainReason:'',choice:false,guard:null,guardActive:false,taps:[],ui:null,tab:'fleet',screenshotPending:new Map(),material:[],useitems:[],basic:{},ndocks:[],kdocks:[],missions:{},mapinfo:[]};
// CSV captures only changed fleet snapshots, never raw API responses.
const R={active:false,full:false,rows:[],last:new Map(),limited:false};
const MAX_CSV_ROWS=4000;
const FLEET_IDS=[1,2,3,4];
const SHIP_KEYS=['api_id','api_ship_id','api_lv','api_nowhp','api_maxhp','api_cond','api_fuel','api_bull','api_slot','api_slot_ex','api_onslot','api_taiku','api_taisen','api_sakuteki','api_karyoku'];
const pick=(obj,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
function trimState(){
 S.master.raw={};for(const [id,x] of S.master.ships)S.master.ships.set(id,pick(x,['api_name','api_fuel_max','api_bull_max']));
 for(const [id,x] of S.master.slots)S.master.slots.set(id,pick(x,['api_name','api_type','api_tyku']));
 for(const [id,x] of S.ships)S.ships.set(id,pick(x,SHIP_KEYS));
 for(const [id,x] of S.slots)S.slots.set(id,pick(x,['api_id','api_slotitem_id','api_alv','api_level']));
 for(const [id,x] of S.decks)S.decks.set(id,pick(x,['api_id','api_ship']));
 for(const m of [S.memberRaw,S.latestRaw,S.capturedAt,S.quests,S.questPages,S.airBases,S.airExpanded])m.clear();
 for(const k of ['material','useitems','ndocks','kdocks','mapinfo','completedSorties'])S[k]=[];
 S.basic={};S.questMeta={};S.missions={};
 if(S.sortie){delete S.sortie.nodes;delete S.sortie.events;}
}
function captureFleetRows(at=new Date().toISOString()){
 if(!R.active||R.limited)return;
 for(const id of FLEET_IDS){
  const t=fleetTotals(id);if(!t)continue;
  const values=[t.air,t.api_sakuteki,t.api_taiku,t.api_taisen];
  const signature=JSON.stringify(values);
  if(R.last.get(id)===signature)continue;
  if(R.rows.length>=MAX_CSV_ROWS){R.limited=true;break;}
  R.last.set(id,signature);R.rows.push([at,id,...values]);
 }
}
function startRecording(full=false){
 if(R.active)return;
 if(R.rows.length&&!window.confirm('未保存のCSVを破棄して新しく記録しますか？'))return;
 R.active=true;R.full=Boolean(full);R.rows=[];R.last.clear();R.limited=false;
 captureFleetRows();render();
}
function stopRecording(){
 if(!R.active)return;
 const full=R.full;R.active=false;R.full=false;R.last.clear();
 if(full)trimState();
 render();
}
function fleetCsv(){
 return '\uFEFF'+['記録時刻(UTC),艦隊,制空(目安),索敵(合計),対空(合計),対潜(合計)',...R.rows.map(row=>row.map(x=>x??'').join(','))].join('\r\n')+'\r\n';
}
function exportCsv(){
 if(R.active||!R.rows.length)return;
 downloadBlob(new Blob([fleetCsv()],{type:'text/csv;charset=utf-8'}),`艦隊記録_${stamp()}.csv`);
 R.rows=[];R.limited=false;render();
}
const arr=v=>Array.isArray(v)?v:[];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hpArray=a=>Array.isArray(a)?((a[0]<0?a.slice(1):a).map(Number)):[];
const deckIds=a=>arr(a).map(Number).filter(x=>x>0);
const pathTail=p=>String(p||'').split('/').filter(Boolean).pop()||'';
window.addEventListener('message',e=>{const d=e?.data?.[API_MSG];if(d){try{const h=new URL(e.origin).hostname;if(!/(^|\.)kancolle-server\.com$/i.test(h)&&!/^203\.104\.209\.\d+$/.test(h))return;}catch(_){return;}onApi(d);return;}const shot=e?.data?.[SHOT_RES];if(shot){const p=S.screenshotPending.get(String(shot.requestId||''));if(!p)return;S.screenshotPending.delete(String(shot.requestId));clearTimeout(p.timer);if(shot.error)p.reject(new Error(shot.error));else p.resolve(shot.blob);}});
function probeBridge(){for(const frame of document.querySelectorAll('iframe')){try{frame.contentWindow?.postMessage({__KCS_SAFE25_HELLO__:true},'*');}catch(_){}}}
function onApi(d){
 const p=String(d.path||'');
 if(!p.startsWith('/kcsapi/'))return;
 S.bridge=true;
 if(p==='/kcsapi/__safe25_heartbeat__'){S.bridgeVersion=String(d.data?.version||'?');render();return;}
 S.apiCount++;S.lastApi=pathTail(p);
 if(R.full){S.latestRaw.set(p,d.data);S.capturedAt.set(p,d.captured_at||new Date().toISOString());}
 try{
  if(!R.full&&p.startsWith('/kcsapi/api_get_member/')&&!/(?:\/ship2|\/ship3|\/ship_deck|\/slot_item|\/deck|\/require_info)$/.test(p))return;
  if(!R.full&&/^\/kcsapi\/api_req_(?:quest|mission|air_corps|kousyou|nyukyo)\//.test(p))return;
  if(p==='/kcsapi/api_start2/getData')ingestMaster(d.data);
  else if(p==='/kcsapi/api_port/port')ingestPort(d.data);
  else if(p.startsWith('/kcsapi/api_get_member/'))ingestMember(p,d.data);
  else ingestStateFragments(d.data);
  if(p==='/kcsapi/api_req_map/start')startSortie(d);
  else if(p==='/kcsapi/api_req_map/next')mapNext(d.data);
  else if(isBattle(p))readBattle(p,d.data);
  else if(p.endsWith('/battleresult'))battleResult(p,d.data);
  else if(p.includes('/goback_port'))endChoice();
  if(R.full&&p.startsWith('/kcsapi/api_req_air_corps/'))mergeBases(d.data);
  if(R.full&&p.endsWith('/mapinfo')&&!p.startsWith('/kcsapi/api_get_member/'))mergeMapInfo(d.data);
  refreshFleets();captureFleetRows();render();
 }catch(err){S.uncertain=true;S.uncertainReason=`解析エラー: ${pathTail(p)}`;console.error('[KCS Safe25]',err);render();}
}
function ingestMaster(d){S.master.raw=R.full?(d||{}):{};S.master.ships.clear();S.master.slots.clear();for(const x of arr(d?.api_mst_ship))if(Number(x?.api_id)>0)S.master.ships.set(Number(x.api_id),R.full?x:pick(x,['api_name','api_fuel_max','api_bull_max']));for(const x of arr(d?.api_mst_slotitem))if(Number(x?.api_id)>0)S.master.slots.set(Number(x.api_id),R.full?x:pick(x,['api_name','api_type','api_tyku']));}
function ingestPort(d){ingestShips(d?.api_ship);ingestDecks(d?.api_deck_port);if(R.full){S.material=arr(d?.api_material);S.ndocks=arr(d?.api_ndock);S.basic=d?.api_basic||S.basic;}if(Number.isFinite(d?.api_combined_flag))S.combined=Number(d.api_combined_flag);S.hpAfter.clear();S.dcUncertain.clear();S.uncertain=false;S.uncertainReason='';S.choice=false;hideGuard();if(S.sortie&&R.full&&S.sortie.events){S.sortie.ended_at=new Date().toISOString();S.completedSorties.unshift(S.sortie);S.completedSorties=S.completedSorties.slice(0,20);}S.sortie=null;}
function ingestMember(p,d){const key=p.replace('/kcsapi/api_get_member/','');if(R.full)S.memberRaw.set(key,d);if(key==='ship2'||key==='ship3'||key==='ship_deck'){ingestShips(Array.isArray(d)?d:(d?.api_ship_data||d?.api_ship));ingestDecks(d?.api_deck_data||d?.api_deck_port);}else if(key==='slot_item')ingestSlots(d);else if(key==='deck')ingestDecks(Array.isArray(d)?d:d?.api_deck_data);else if(key==='material')S.material=arr(d);else if(key==='useitem')S.useitems=arr(d);else if(key==='basic')S.basic=d||{};else if(key==='ndock')S.ndocks=arr(d);else if(key==='kdock')S.kdocks=arr(d);else if(key==='mission')S.missions=d||{};else if(key==='mapinfo')mergeMapInfo(d);else if(key==='base_air_corps')mergeBases(d);else if(key==='questlist')mergeQuests(d);else if(key==='require_info'){ingestSlots(d?.api_slot_item);if(!R.full)return;S.useitems=arr(d?.api_useitem).length?arr(d.api_useitem):S.useitems;S.kdocks=arr(d?.api_kdock).length?arr(d.api_kdock):S.kdocks;if(d?.api_basic)S.basic=d.api_basic;}}
function ingestStateFragments(d){if(!d||typeof d!=='object')return;if(Array.isArray(d.api_ship_data))ingestShips(d.api_ship_data);if(Array.isArray(d.api_ship))ingestShips(d.api_ship);if(Array.isArray(d.api_deck_data))ingestDecks(d.api_deck_data);if(Array.isArray(d.api_deck_port))ingestDecks(d.api_deck_port);if(Array.isArray(d.api_slot_data))ingestSlots(d.api_slot_data);if(R.full&&Array.isArray(d.api_material))S.material=d.api_material;}
function ingestShips(list){if(!Array.isArray(list))return;for(const x of list)if(Number(x?.api_id)>0){S.ships.set(Number(x.api_id),{...S.ships.get(Number(x.api_id)),...(R.full?x:pick(x,SHIP_KEYS))});S.dcUncertain.delete(Number(x.api_id));}}
function ingestSlots(list){if(!Array.isArray(list))return;for(const x of list)if(Number(x?.api_id)>0)S.slots.set(Number(x.api_id),R.full?x:pick(x,['api_id','api_slotitem_id','api_alv','api_level']));}
function ingestDecks(list){if(!Array.isArray(list))return;for(const x of list)if(Number(x?.api_id)>0)S.decks.set(Number(x.api_id),R.full?x:pick(x,['api_id','api_ship']));}
function mergeMapInfo(d){const list=Array.isArray(d)?d:arr(d?.api_map_info||d?.api_mapinfo);if(list.length)S.mapinfo=list;for(const x of arr(d?.api_air_base_expanded_info))S.airExpanded.set(`${Number(x?.api_area_id||x?.api_maparea_id||0)}:${Number(x?.api_rid||x?.api_id||0)}`,x);}
function baseList(d){if(Array.isArray(d))return d;if(Array.isArray(d?.api_base_air_corps))return d.api_base_air_corps;if(Array.isArray(d?.api_air_base_corps))return d.api_air_base_corps;if(Array.isArray(d?.api_list))return d.api_list;if(d&&typeof d==='object'&&(d.api_area_id||d.api_rid)&&d.api_plane_info)return[d];return[];}
function mergeBases(d){baseList(d).forEach((x,i)=>S.airBases.set(`${Number(x?.api_area_id||x?.api_maparea_id||0)}:${Number(x?.api_rid||x?.api_id||i+1)}`,x));}
function mergeQuests(d){const pg=Number(d?.api_disp_page||0);if(pg>0)S.questPages.add(pg);for(const q of arr(d?.api_list))if(Number(q?.api_no)>0)S.quests.set(Number(q.api_no),q);S.questMeta={count:Number(d?.api_count||S.questMeta.count||S.quests.size),page_count:Number(d?.api_page_count||S.questMeta.page_count||0),disp_page:pg||S.questMeta.disp_page||0,exec_count:Number(d?.api_exec_count||S.questMeta.exec_count||0)};}
function fleetIds(id){return deckIds(S.decks.get(Number(id))?.api_ship);}
function refreshFleets(){S.fleet1=fleetIds(S.sortieDeck);S.fleet2=(S.sortieDeck===1&&S.combined>0)?fleetIds(2):[];}
function startSortie(d){S.sortieDeck=Number(d?.request?.api_deck_id||1);refreshFleets();S.hpAfter.clear();S.dcUncertain.clear();S.uncertain=false;S.uncertainReason='';S.choice=false;hideGuard();S.sortie={started_at:new Date().toISOString(),deck_id:S.sortieDeck,maparea_id:Number(d?.request?.api_maparea_id||d?.data?.api_maparea_id||0),mapinfo_no:Number(d?.request?.api_mapinfo_no||d?.data?.api_mapinfo_no||0),...(R.full?{nodes:[nodeLite(d.data)],events:[eventLite(d.path,d.data)]}:{})};}
function mapNext(d){S.choice=false;hideGuard();if(R.full&&S.sortie?.events){S.sortie.nodes.push(nodeLite(d));S.sortie.events.push(eventLite('/kcsapi/api_req_map/next',d));}}
function nodeLite(d){return{at:new Date().toISOString(),no:Number(d?.api_no||0),next:Number(d?.api_next||0),color:Number(d?.api_color_no||0),event_id:Number(d?.api_event_id||0),event_kind:Number(d?.api_event_kind||0),boss:Number(d?.api_bosscell_no||0)};}
function eventLite(path,d){return{at:new Date().toISOString(),path,data:d};}
function isBattle(p){return /\/api_req_(sortie|combined_battle|battle_midnight)\//.test(p)&&!p.endsWith('/battleresult')&&!p.includes('/goback_port');}
function readBattle(p,d){refreshFleets();const order=[...S.fleet1,...S.fleet2];for(const id of order)if(damage(hp(id)).kind==='danger'&&damageControl(id).protected)S.dcUncertain.add(id);if(!Array.isArray(d?.api_f_nowhps)||!Array.isArray(d?.api_f_maxhps)){S.uncertain=true;S.uncertainReason=`HP配列なし: ${pathTail(p)}`;return;}const n1=hpArray(d.api_f_nowhps),m1=hpArray(d.api_f_maxhps),n2=hpArray(d.api_f_nowhps_combined),m2=hpArray(d.api_f_maxhps_combined),now=[...n1,...n2].map(x=>Math.max(0,Number(x)||0)),max=[...m1,...m2];if(order.length<Math.min(now.length,6)){S.uncertain=true;S.uncertainReason='艦隊とHPの対応を確認できません';return;}indexed(now,d.api_kouku?.api_stage3?.api_fdam,0);indexed(now,d.api_kouku?.api_stage3_combined?.api_fdam,6);indexed(now,d.api_kouku_combined?.api_stage3?.api_fdam,6);indexed(now,d.api_opening_atack?.api_fdam,0);shell(now,d.api_opening_taisen);shell(now,d.api_hougeki1);shell(now,d.api_hougeki2);shell(now,d.api_hougeki3);shell(now,d.api_hougeki);shell(now,d.api_n_hougeki1);shell(now,d.api_n_hougeki2);indexed(now,d.api_raigeki?.api_fdam,0);indexed(now,d.api_raigeki_combined?.api_fdam,6);for(let i=0;i<Math.min(order.length,now.length,max.length);i++)S.hpAfter.set(order[i],{now:Math.max(0,Math.trunc(now[i])),max:Math.max(1,Math.trunc(max[i])),source:'battle-calc'});S.uncertain=false;S.uncertainReason='';if(R.full&&S.sortie?.events)S.sortie.events.push(eventLite(p,d));}
function indexed(hp,a,off=0){if(!Array.isArray(a))return;a.forEach((v,i)=>{const n=Number(v),k=i+off;if(Number.isFinite(n)&&n>0&&k<hp.length)hp[k]-=Math.trunc(n);});}
function shell(hp,h){if(!h||!Array.isArray(h.api_df_list)||!Array.isArray(h.api_damage))return;const ef=h.api_at_eflag;for(let i=0;i<Math.min(h.api_df_list.length,h.api_damage.length);i++){if(Array.isArray(ef)&&Number(ef[i])!==1)continue;const ts=arr(h.api_df_list[i]),ds=arr(h.api_damage[i]);for(let z=0;z<Math.min(ts.length,ds.length);z++){let k=Number(ts[z]),n=Number(ds[z]);if(!Number.isFinite(k)||!Number.isFinite(n)||n<=0)continue;if(!Array.isArray(ef)){if(k<1||k>6)continue;k--;}if(k>=0&&k<hp.length)hp[k]-=Math.trunc(n);}}}
function battleResult(p,d){S.choice=true;if(R.full&&S.sortie?.events)S.sortie.events.push(eventLite(p,d));applyGuardDecision();}
function endChoice(){S.choice=false;S.hpAfter.clear();S.dcUncertain.clear();hideGuard();}
function hp(id){if(S.hpAfter.has(id))return S.hpAfter.get(id);const x=S.ships.get(Number(id));return Number.isFinite(x?.api_nowhp)?{now:Number(x.api_nowhp),max:Number(x.api_maxhp),source:'server'}:null;}
function damage(h){if(!h||!Number.isFinite(h.now)||!Number.isFinite(h.max))return{text:'不明',kind:'unknown'};if(h.now<=0||h.now*4<=h.max)return{text:'大破',kind:'danger'};if(h.now*2<=h.max)return{text:'中破',kind:'warn'};if(h.now*4<=h.max*3)return{text:'小破',kind:'minor'};return{text:'健在',kind:'ok'};}
function slotMasterId(instanceId){return Number(S.slots.get(Number(instanceId))?.api_slotitem_id||0);}
function damageControl(id){const x=S.ships.get(Number(id));if(!x)return{protected:false,verified:false,label:'艦データなし'};if(S.dcUncertain.has(Number(id)))return{protected:false,verified:false,label:'前戦闘後は再確認必要'};const ids=[...arr(x.api_slot),Number(x.api_slot_ex||-1)].map(Number).filter(v=>v>0);if(!ids.length)return{protected:false,verified:true,label:'なし'};let unresolved=false;for(const iid of ids){const mid=slotMasterId(iid);if(!mid){unresolved=true;continue;}const name=S.master.slots.get(mid)?.api_name||'';if(mid===42||mid===43||name==='応急修理要員'||name==='応急修理女神')return{protected:true,verified:true,label:mid===43||name==='応急修理女神'?'女神':'修理要員'};}return unresolved?{protected:false,verified:false,label:'装備照合不可'}:{protected:false,verified:true,label:'なし'};}
function shipView(id){const x=S.ships.get(Number(id))||{},m=S.master.ships.get(Number(x.api_ship_id))||{},h=hp(id),d=damage(h),dc=damageControl(id),fuelMax=Number(m.api_fuel_max||0),ammoMax=Number(m.api_bull_max||0),fuel=Number(x.api_fuel),ammo=Number(x.api_bull),fr=fuelMax>0&&Number.isFinite(fuel)?fuel/fuelMax:null,ar=ammoMax>0&&Number.isFinite(ammo)?ammo/ammoMax:null;return{id:Number(id),ship_id:Number(x.api_ship_id||0),name:m.api_name||`艦ID ${id}`,lv:x.api_lv??'?',cond:Number.isFinite(x.api_cond)?Number(x.api_cond):null,hp:h,damage:d,damage_control:dc,fuel:Number.isFinite(fuel)?fuel:null,fuel_max:fuelMax||null,fuel_ratio:fr,ammo:Number.isFinite(ammo)?ammo:null,ammo_max:ammoMax||null,ammo_ratio:ar,ammo_damage_modifier:ar===null?null:Math.min(1,Math.max(0,ar*2)),fuel_penalty:fr===null?null:fr<0.6,slots:arr(x.api_slot),slot_ex:Number(x.api_slot_ex||-1)};}
function currentFleet(){return[...S.fleet1,...S.fleet2].map(shipView);}
function guardState(){const fleet=currentFleet(),heavy=fleet.filter(x=>x.damage.kind==='danger');const missing=!S.bridge||!fleet.length||fleet.some(x=>!x.hp);if(missing)return{level:S.sortie?'red':'yellow',heavy,block:!!S.sortie,text:S.sortie?'出撃状態のデータ不足：手動確認が必要':!S.bridge?'Bridge未接続':'艦隊データ待ち'};if(S.uncertain)return{level:'red',heavy,block:true,text:`判定不明: ${S.uncertainReason}`};if(!heavy.length)return{level:'ok',heavy,block:false,text:'大破なし'};const unsafe=heavy.filter(x=>!x.damage_control.protected);if(unsafe.length)return{level:'red',heavy,block:true,text:`大破 ${unsafe.length}隻：ダメコン未確認`};return{level:'yellow',heavy,block:false,text:`大破 ${heavy.length}隻：ダメコン確認済`};}
function applyGuardDecision(){const g=guardState();if(g.block)showGuard(g);else hideGuard();render();}
function gameRect(){const frames=[...document.querySelectorAll('iframe')];let f=frames.find(x=>/kancolle-server|203\.104\.209\./i.test(x.src||''))||frames.sort((a,b)=>{const A=a.getBoundingClientRect(),B=b.getBoundingClientRect();return(B.width*B.height)-(A.width*A.height);})[0];if(!f)return null;const r=f.getBoundingClientRect();if(r.width<100||r.height<60)return null;const aspect=1200/720;let w=r.width,h=r.height,left=r.left,top=r.top;if(w/h>aspect){w=h*aspect;left=r.left+(r.width-w)/2;}else{h=w/aspect;top=r.top+(r.height-h)/2;}return{left,top,width:w,height:h,right:left+w,bottom:top+h};}
function ensureGuard(){if(S.guard?.isConnected)return S.guard;const g=document.createElement('div');g.id='__kcs_safe25_guard';g.style.cssText='position:fixed;z-index:2147483646;display:none;align-items:center;justify-content:center;text-align:center;background:rgba(176,0,32,.48);border:3px solid rgba(255,255,255,.9);color:white;font:900 clamp(15px,2.5vw,28px)/1.4 -apple-system,BlinkMacSystemFont,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none;';const st=document.createElement('style');st.textContent='#__kcs_safe25_guard .guard-dismiss{position:absolute;right:0;top:50%;transform:translate(50%,-50%);z-index:2;border:2px solid #fff;border-radius:999px;background:#2a2d36;color:#fff;padding:10px 12px;font:800 13px/1 -apple-system,BlinkMacSystemFont,sans-serif;box-shadow:0 2px 10px #0009;white-space:nowrap;touch-action:manipulation}';document.documentElement.appendChild(st);const stop=e=>{e.preventDefault();e.stopPropagation();e.stopImmediatePropagation?.();if(e.target?.closest?.('[data-guard-dismiss]')){temporarilyHideGuard();return;}guardTap();};g.addEventListener('pointerdown',stop,{capture:true});g.addEventListener('click',stop,{capture:true});document.documentElement.appendChild(g);S.guard=g;return g;}
function showGuard(gs){const g=ensureGuard();S.guardActive=true;S.taps=[];g.innerHTML=`<div>🚨 大破進撃ブロック<br><small>${esc(gs.text)}<br>赤い範囲では進撃操作を遮断します</small></div><button type="button" class="guard-dismiss" data-guard-dismiss>5秒非表示</button>`;positionGuard();}
function hideGuard(){S.guardActive=false;S.taps=[];if(S.guard)S.guard.style.display='none';}
function positionGuard(){if(!S.guard||!S.guardActive)return;const r=gameRect();if(!r){S.guard.style.display='none';return;}const right=clamp(r.left+r.width*C.guardRight,120,window.innerWidth),top=clamp(r.top+r.height*C.guardTop,0,window.innerHeight-80),bottom=clamp(r.top+r.height*C.guardBottom,top+80,window.innerHeight);S.guard.style.left='0px';S.guard.style.top=`${Math.round(top)}px`;S.guard.style.width=`${Math.round(right)}px`;S.guard.style.height=`${Math.round(bottom-top)}px`;S.guard.style.display='flex';}
function temporarilyHideGuard(){if(!S.guardActive||!S.guard)return;S.guard.style.display='none';S.taps=[];setTimeout(()=>{if(S.guardActive)positionGuard();},5000);}
function guardTap(){if(!C.unlockTripleTap)return;const now=Date.now();S.taps=S.taps.filter(t=>now-t<2400);S.taps.push(now);if(S.taps.length>=3)temporarilyHideGuard();}
window.addEventListener('resize',positionGuard,{passive:true});window.visualViewport?.addEventListener('resize',positionGuard,{passive:true});window.visualViewport?.addEventListener('scroll',positionGuard,{passive:true});
function condText(c){if(c==null)return'?';if(c>=50)return`✨${c}`;if(c>=40)return`${c}`;if(c>=30)return`△${c}`;if(c>=20)return`🟠${c}`;return`🔴${c}`;}
function pct(v){return v==null?'?':`${Math.round(v*100)}%`;}
const FLEET_STATS=[['合計Lv','api_lv'],['対空','api_taiku'],['火力','api_karyoku'],['対潜','api_taisen'],['索敵','api_sakuteki']];
const AIR_TYPES=new Set([6,7,8,11,45,57]);
const PROF_MIN=[0,10,25,40,55,70,85,100];
const PROF_FIGHTER=[0,0,2,5,9,14,14,22];
const PROF_SEAPLANE=[0,0,1,1,1,3,3,6];
function airImprove(kind,name=''){
 if((kind===6||kind===7)&&/64型[（(](?:制空戦闘機仕様|熟練爆戦)[）)]/.test(name))return 0.3;
 if(kind===6||kind===45)return 0.2;
 if(kind===7&&/(?:6[23]型[（(]爆戦|64型[（(]複座KMX搭載機)/.test(name))return 0.25;
 return 0;
}
function fleetAir(ids){
 let total=0;
 for(const id of ids){
  const ship=S.ships.get(id);
  if(!Array.isArray(ship?.api_slot))return null;
  for(const [i,iid] of ship.api_slot.entries()){
   if(!(iid>0))continue;
   const item=S.slots.get(Number(iid)), master=S.master.slots.get(item?.api_slotitem_id);
   const n=ship.api_onslot?.[i];
   if(n===0)continue;
   const kind=master?.api_type?.[2];
   if(!Number.isInteger(kind))return null;
   if(!AIR_TYPES.has(kind))continue;
   if(!Number.isInteger(n)||n<0||!Number.isFinite(master.api_tyku))return null;
   const rank=Number(item.api_alv??0),star=Number(item.api_level??0);
   if(!Number.isInteger(rank)||rank<0||rank>7||!Number.isFinite(star)||star<0)return null;
   const fighter=kind===6||kind===45;
   const improvement=airImprove(kind,master.api_name);
   const bonus=(fighter?PROF_FIGHTER[rank]:kind===11?PROF_SEAPLANE[rank]:0)+Math.sqrt(PROF_MIN[rank]/10);
   total+=Math.floor((master.api_tyku+improvement*star)*Math.sqrt(n)+bonus);
  }
 }
 return total;
}
function fleetTotals(id){
 const deck=S.decks.get(Number(id));
 if(!deck||!Array.isArray(deck.api_ship))return null;
 const ids=fleetIds(id),totals={id:Number(id),count:ids.length};
 totals.air=fleetAir(ids);
 for(const [,key] of FLEET_STATS){
  let sum=0,complete=true;
  for(const iid of ids){
   const ship=S.ships.get(iid);
   const value=key==='api_lv'?ship?.[key]:ship?.[key]?.[0];
   if(typeof value!=='number'||!Number.isFinite(value)||value<0){complete=false;break;}
   sum+=value;
  }
  totals[key]=complete?sum:null;
 }
 return totals;
}
function fleetTotalsHtml(){
 const stats=R.full?FLEET_STATS:FLEET_STATS.filter(([,key])=>!(['api_lv','api_karyoku'].includes(key)));
 const columns=[['制空(目安)','air'],...stats];
 const rows=FLEET_IDS.map(id=>{
  const totals=fleetTotals(id);
  const values=columns.map(([,key])=>`<td>${totals?.[key]??'未取得'}</td>`).join('');
  return `<tr><th scope="row">第${id}艦隊</th>${values}</tr>`;
 }).join('');
 return `<h3>第1〜第4艦隊 合計値</h3><div style="overflow-x:auto"><table aria-label="艦隊別合計値"><thead><tr><th>艦隊</th>${columns.map(([label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div><div class="note">制空は母港等で最後に受信した搭載数と表示熟練度からの単艦隊目安（道中の撃墜、基地・連合補正、一部機体補正は含みません）。索敵は素の合計表示で33式ではありません。編成・装備変更後は母港→編成・装備で更新。</div>`;
}
// Cond uses the compact roster already kept for the current screen. No history or requests.
function fleetCondHtml(){
 const fleets=FLEET_IDS.map(id=>{
  const deck=S.decks.get(id),ids=fleetIds(id);
  const badges=ids.map(iid=>{
   const ship=S.ships.get(iid);
   const name=S.master.ships.get(Number(ship?.api_ship_id))?.api_name||`艦ID ${iid}`;
   const cond=Number.isInteger(ship?.api_cond)&&ship.api_cond>=0&&ship.api_cond<=100?ship.api_cond:null;
   return `<span class="cond-badge">${esc(name)} <strong>${cond==null?'?':condText(cond)}</strong></span>`;
  }).join('');
  return `<tr><th scope="row">第${id}艦隊</th><td><div class="cond-badges">${badges||(Array.isArray(deck?.api_ship)?'編成なし':'未取得')}</div></td></tr>`;
 }).join('');
 return `<h3>Cond（疲労度）</h3><table aria-label="艦隊別Cond"><tbody>${fleets}</tbody></table><div class="note">最後に受信した値です。時間経過での回復や出撃中の変化は推計しません。? は未取得。</div>`;
}
function fleetHtml(){return fleetTotalsHtml()+fleetCondHtml()+(R.full?sortieFleetHtml():'')+recordingHtml();}
function recordingHtml(){
 return `<div class="note">${R.active?'● 記録中':'記録停止'} ｜ ${R.rows.length}行${R.limited?'（上限4,000行）':''}</div><div class="tabs"><button class="btn" data-a="rec-start" ${R.active?'disabled':''}>記録開始</button><button class="btn" data-a="rec-stop" ${R.active?'':'disabled'}>記録終了</button><button class="btn" data-a="csv" ${R.active||!R.rows.length?'disabled':''}>CSV保存</button></div><label><input data-record-full type="checkbox" ${R.active?'disabled':''} ${R.full||S.recordFull?'checked':''}> DB用の詳細データも取得（メモリ増）</label>`;
}
function sortieFleetHtml(){const rows=currentFleet().map(x=>`<tr class="${x.damage.kind}"><td>${esc(x.name)} Lv${x.lv}</td><td>${x.hp?`${x.hp.now}/${x.hp.max}`:'?'} ${x.damage.text}</td><td>${condText(x.cond)}</td><td>${x.fuel??'?'} / ${x.fuel_max??'?'} (${pct(x.fuel_ratio)})${x.fuel_penalty?' ⚠燃料':''}</td><td>${x.ammo??'?'} / ${x.ammo_max??'?'} (${pct(x.ammo_ratio)})${x.ammo_damage_modifier!=null&&x.ammo_damage_modifier<1?` ⚠与ダメ目安${Math.round(x.ammo_damage_modifier*100)}%`:''}</td><td>${x.damage_control.verified?(x.damage_control.protected?'🟡'+x.damage_control.label:'—'):'⚠'+x.damage_control.label}</td></tr>`).join('');return`<div class="note">燃料/弾薬は最後にサーバーから受信した艦データ基準。推測値で現在値を偽装しません。</div><table><thead><tr><th>艦</th><th>HP</th><th>Cond</th><th>燃料</th><th>弾薬</th><th>ダメコン</th></tr></thead><tbody>${rows||'<tr><td colspan="6">母港→編成を表示してください</td></tr>'}</tbody></table>`;}
function coverage(){const qPages=Number(S.questMeta.page_count||0);return[['マスター',S.master.ships.size>0],['提督',Object.keys(S.basic||{}).length>0],['艦娘',S.ships.size>0],['装備',S.slots.size>0],['艦隊',S.decks.size>0],['資源',S.material.length>0],['資材/アイテム',S.useitems.length>0],['入渠',S.ndocks.length>0],['建造',S.kdocks.length>0],['遠征',Object.keys(S.missions||{}).length>0],['任務全頁',qPages>0&&S.questPages.size>=qPages],['海域',S.mapinfo.length>0],['基地航空隊',S.airBases.size>0],['出撃ログ',!!S.sortie||S.completedSorties.length>0]];}
function dataHtml(){const c=coverage(),done=c.filter(x=>x[1]).length;return`<div class="big">取得 ${done}/${c.length}</div><div class="note">UI v${VERSION} / Bridge ${S.bridge?'接続済 v'+esc(S.bridgeVersion||'?'):'未接続'} / 通常API ${S.apiCount}件 / 最終 ${esc(S.lastApi||'未受信')}<br>Bridge接続済でAPIが0件なら、ゲームを開始して母港まで表示してください。未接続なら2本の有効化・サイト許可を確認し、タブを開き直してください。</div><div class="badges">${c.map(([n,o])=>`<span>${o?'✅':'❌'}${n}</span>`).join('')}</div><div class="note">基地 ${S.airBases.size} / 任務頁 ${S.questPages.size}/${S.questMeta.page_count||'?'} / API ${S.apiCount}<br>完全取得は追加APIを送らず、必要画面を手動表示してゲーム自身の通常通信を受動取得します。</div>`;}
function settingsHtml(){return`<div class="set"><label>ブロッカー右端 <input data-c="guardRight" type="range" min="0.25" max="1" step="0.01" value="${C.guardRight}"> ${Math.round(C.guardRight*100)}%</label><label>上端 <input data-c="guardTop" type="range" min="0" max="0.7" step="0.01" value="${C.guardTop}"></label><label>下端 <input data-c="guardBottom" type="range" min="0.3" max="1" step="0.01" value="${C.guardBottom}"></label><label><input data-c="unlockTripleTap" type="checkbox" ${C.unlockTripleTap?'checked':''}> 3回タップで5秒解除</label><button data-a="preview">ブロッカー確認</button><div class="note">左端は常にブラウザ画面端(0px)固定。拡大率やゲーム表示位置に関係なく左側へ隙間を作りません。</div></div>`;}
function ensureUi(){if(S.ui||!document.documentElement)return;const host=document.createElement('div');host.id='__kcs_safe25_ui';host.style.cssText='position:fixed;right:8px;top:52px;z-index:2147483645;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif';const root=host.attachShadow({mode:'open'});root.innerHTML=`<style>*{box-sizing:border-box}button{font:inherit}.chip{border:2px solid #fff;border-radius:999px;padding:9px 13px;font-weight:900;min-height:42px;box-shadow:0 3px 12px #0008}.chip.ok{background:#254d34;color:#fff}.chip.yellow{background:#f4c430;color:#111}.chip.red{background:#b00020;color:#fff;animation:blink .75s steps(2,end) infinite}@keyframes blink{50%{background:#fff;color:#b00020;border-color:#b00020}}.panel{display:none;position:fixed;right:8px;top:98px;width:min(96vw,760px);max-height:82vh;overflow:auto;background:#15171df5;color:#fff;border:1px solid #ffffff44;border-radius:14px;padding:12px;box-shadow:0 10px 30px #0009;font-size:12px}.panel.open{display:block}.top{display:flex;gap:6px;align-items:center;position:sticky;top:-12px;background:#15171df8;padding:8px 0;z-index:2}.top b{flex:1;font-size:15px}.btn,.set button{border:1px solid #ffffff44;border-radius:8px;background:#2a2d36;color:#fff;padding:8px 10px}.tabs{display:flex;gap:6px;margin:6px 0}.tabs button.on{background:#fff;color:#111}table{width:100%;border-collapse:collapse}th,td{padding:6px;border-bottom:1px solid #ffffff22;text-align:left;white-space:nowrap}.cond-badges{display:flex;flex-wrap:wrap;gap:4px;white-space:normal}.cond-badge{background:#ffffff14;border-radius:6px;padding:3px 5px;overflow-wrap:anywhere}.cond-badge strong{white-space:nowrap}.danger td{background:#5d1420}.warn td{background:#59451b}.note{opacity:.8;line-height:1.55;margin:7px 0}.badges{display:flex;flex-wrap:wrap;gap:7px;line-height:1.8}.big{font-size:18px;font-weight:900}.set{display:grid;gap:12px}.set label{display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:center}</style><button class="chip ok" data-a="toggle">⚓ 待機</button><div class="panel"><div class="top"><b>艦これ Safety v${VERSION}</b><button class="btn" data-a="shot">📷スクショ</button><button class="btn" data-a="export" title="詳細DBを記録中のみ">DB保存</button><button class="btn" data-a="close">閉じる</button></div><div class="tabs"><button class="btn" data-tab="fleet">艦隊</button><button class="btn" data-tab="data">取得状況</button><button class="btn" data-tab="settings">ブロッカー調整</button></div><div class="body"></div></div>`;(document.body||document.documentElement).appendChild(host);S.ui={host,root};root.addEventListener('click',uiClick);root.addEventListener('input',uiInput);render();}
function openPanel(on=true){ensureUi();S.ui?.root.querySelector('.panel')?.classList.toggle('open',on);if(on)render();}
function uiClick(e){const a=e.target?.dataset?.a,t=e.target?.dataset?.tab;if(t){S.tab=t;render();return;}if(a==='toggle'){if(S.ui.root.querySelector('.panel').classList.toggle('open'))render();}else if(a==='close')openPanel(false);else if(a==='rec-start')startRecording(S.recordFull);else if(a==='rec-stop')stopRecording();else if(a==='csv')exportCsv();else if(a==='export'&&R.full)exportDb();else if(a==='shot')takeScreenshot();else if(a==='preview'){S.guardActive=true;ensureGuard().innerHTML='<div>ブロッカー範囲プレビュー<br><small>左端は常に画面端</small></div><button type="button" class="guard-dismiss" data-guard-dismiss>5秒非表示</button>';positionGuard();setTimeout(()=>{if(!S.choice)hideGuard();else applyGuardDecision();},3000);}}
function uiInput(e){if(e.target?.matches?.('[data-record-full]')){S.recordFull=!!e.target.checked;return;}const k=e.target?.dataset?.c;if(!k)return;if(k==='unlockTripleTap')C[k]=!!e.target.checked;else C[k]=Number(e.target.value);saveCfg();positionGuard();render();}
function render(){ensureUi();if(!S.ui)return;const gs=guardState(),chip=S.ui.root.querySelector('.chip');chip.className=`chip ${gs.level==='red'?'red':gs.level==='yellow'?'yellow':'ok'}`;chip.textContent=gs.level==='red'?(gs.heavy.length?'🚨 大破':'⚠ 判定不明'):gs.level==='yellow'?(gs.heavy.length?'⚠ 大破(ダメコン)':'⚠ '+gs.text):'⚓ '+(S.sortie?'出撃中':'待機');S.ui.root.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===S.tab));const db=S.ui.root.querySelector('[data-a=export]');if(db)db.hidden=!R.full;const body=S.ui.root.querySelector('.body');const panel=S.ui.root.querySelector('.panel');if(body.innerHTML&&panel?.classList?.contains&&!panel.classList.contains('open'))return;body.innerHTML=S.tab==='fleet'?fleetHtml():S.tab==='data'?dataHtml():settingsHtml();}
function boot(){const f=()=>{ensureUi();render();for(const delay of [0,1000,3000,8000])setTimeout(probeBridge,delay);document.addEventListener('load',probeBridge,true);};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',f,{once:true});else f();}
function materialObject(){const names={1:'fuel',2:'ammo',3:'steel',4:'bauxite',5:'instant_build',6:'bucket',7:'dev_material',8:'screw'},o={};for(const x of S.material)o[names[Number(x?.api_id)]||String(x?.api_id)]=Number(x?.api_value||0);return o;}
function buildDb(){const memberRaw=Object.fromEntries([...S.memberRaw.entries()].sort(([a],[b])=>a.localeCompare(b))),latest=Object.fromEntries([...S.latestRaw.entries()].filter(([p])=>p!=='/kcsapi/api_start2/getData').sort(([a],[b])=>a.localeCompare(b)));return{generated_at:new Date().toISOString(),meta:{name:'かんこれDB',version:VERSION,source:'Safari passive observer',passive_only:true,no_extra_requests:true,no_automation:true,request_body_saved:false,api_token_saved:false,cookie_saved:false},status:{ships:S.ships.size,equipment:S.slots.size,decks:S.decks.size,quests:S.quests.size,air_bases:S.airBases.size,maps:S.mapinfo.length,coverage:coverage().map(([name,ok])=>({name,ok}))},master:S.master.raw||{},member:{basic:S.basic,ships:[...S.ships.values()],slot_items:[...S.slots.values()],decks:[...S.decks.values()],material:S.material,material_named:materialObject(),useitems:S.useitems,ndocks:S.ndocks,kdocks:S.kdocks,missions:S.missions,mapinfo:S.mapinfo,air_bases:[...S.airBases.values()],air_base_expanded_info:[...S.airExpanded.values()],quests:[...S.quests.values()].sort((a,b)=>Number(a.api_no)-Number(b.api_no)),quest_meta:{...S.questMeta,pages_captured:[...S.questPages].sort((a,b)=>a-b)},raw_get_member:memberRaw},fleet_snapshot:{sortie_deck:S.sortieDeck,combined:S.combined,ships:currentFleet()},sortie:{active:S.sortie,completed_this_session:S.completedSorties},session:{api_count:S.apiCount,latest_responses:latest,captured_at:Object.fromEntries([...S.capturedAt.entries()].sort(([a],[b])=>a.localeCompare(b)))},security:{note:'No request body, api_token or Cookie is exported. The tool does not create game-server requests or automate gameplay.'}};}
function stamp(){const d=new Date(),p=n=>String(n).padStart(2,'0');return`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;}
function downloadBlob(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.style.display='none';document.documentElement.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);}
function exportDb(){downloadBlob(new Blob([JSON.stringify(buildDb(),null,2)],{type:'application/json'}),`かんこれDB_${stamp()}.json`);}
async function takeScreenshot(){const requestId=`${Date.now()}_${Math.random().toString(36).slice(2)}`,frame=[...document.querySelectorAll('iframe')].find(x=>/kancolle-server|203\.104\.209\./i.test(x.src||''));if(!frame?.contentWindow){alert('艦これゲームframeを確認できません');return;}try{const blob=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{S.screenshotPending.delete(requestId);reject(new Error('timeout'));},4000);S.screenshotPending.set(requestId,{resolve,reject,timer});frame.contentWindow.postMessage({[SHOT_REQ]:{requestId}},'*');});downloadBlob(blob,`かんこれSS_${stamp()}.png`);}catch(e){alert(`スクショ取得失敗: ${e.message}\nブラウザのCanvas保護により取得できない場合があります。`);}}
// Start only after all lexical constants (including FLEET_STATS) are initialized.
boot();
})();
