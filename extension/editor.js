'use strict';
const $=id=>document.getElementById(id), modal=$('modal'), list=$('episodes');
const ext=location.protocol==='chrome-extension:', api=location.protocol==='file:'||ext?'https://lfny.agtamts.uk':'';
const groups=['正式播出','Cut for Time','Post-Broadcast','其他视频'];
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const copy=structuredClone, str=JSON.stringify;
let eps=[],ep,base,draft,approved,revision,local,key,loading=0,filter=false,expanded=false,dirty=false;
let past=[],future=[],drag,drop,frame;
const btn=(act,label,i='',j='',cls='flat')=>`<button class="${cls}" data-act="${act}" data-i="${i}" data-j="${j}">${label}</button>`;
async function request(path,data){
 const r=await fetch(api+'/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:str(data)}:{});
 const result=await r.json();
 if(!r.ok||result.error)throw Error(result.error||r.status);
 return result;
}
function normalize(d){
 const blocks=[],pool=new Map(d.videos.map(v=>[v.vid,{vid:v.vid,title:v.title}]));
 for(const r of d.rows){
  const group=r.extra?3:r.grp||0;
  let b=blocks.at(-1);
  if(!b||b.wiki!==r.wiki||b.group!==group||b.cat!==(r.cat||'')){
   b={id:'r'+r.id,wiki:r.wiki,cat:r.cat||'',group,videos:[]};blocks.push(b);
  }
  if(r.vid){b.videos.push({vid:r.vid,title:r.title||pool.get(r.vid)?.title||r.vid,diff:!!r.find_diff});pool.delete(r.vid)}
 }
 return {blocks,pool:[...pool.values()]};
}
const output=doc=>doc.blocks.map(({id,wiki,cat,group,videos})=>({id,wiki,cat,group,...(group===3?{extra:true}:{}),videos:videos.map(({vid,title})=>({vid,title:title||vid}))}));
const queue=blocks=>blocks.flatMap(b=>b.videos.map(v=>v.vid));
const signature=blocks=>str(blocks.map(b=>[b.wiki,b.cat||'',b.group||0,b.videos.map(v=>[v.vid,v.title])]));
const videos=i=>i<0?draft.pool:draft.blocks[i].videos;
function error(e){$('notice').textContent='操作未完成 · '+e.message}
async function load(index){
 if(index<0||index>=eps.length)return;
 const token=++loading,x=eps[index];
 document.querySelector('main').inert=true;$('tray').inert=true;$('approve').disabled=$('check').disabled=true;
 list.selectedIndex=index;
 try{
  const d=await request('episode?season='+x.season+'&ep='+x.ep);
  const pluginKey='review:'+d.ep?.pid;
  const pluginReview=ext?(await chrome.storage.local.get(pluginKey))[pluginKey]:null;
  if(token!==loading)return;
  finish(false);
  if(!d.ep)throw Error('未找到本期');
  const k='lfny3:'+x.season+':'+x.ep+':'+d.ep.pid;
  const saved=JSON.parse(localStorage.getItem(k)||'null');
  ep=d.ep;key=k;base=normalize(d);revision=d.revision;
  approved=d.snapshot||(ep.approved?output(base):null);
  local=ext?(pluginReview||null):(saved?.local||null);
  draft=saved?.draft||{blocks:copy(local?.blocks||approved||base.blocks),pool:copy(base.pool)};
  if(!saved&&(local||approved)){
   const used=new Set(queue(local?.blocks||approved));
   draft.pool=[...base.pool,...base.blocks.flatMap(b=>b.videos)].filter(v=>!used.has(v.vid));
  }
  past=[];future=[];dirty=false;filter=false;expanded=false;
  $('notice').textContent=saved&&saved.revision!==revision?'后台版本已变化，当前显示本机草稿，请先对照再核准。':'';
  render();scrollTo(0,0);
 }catch(e){error(e);list.selectedIndex=eps.findIndex(x=>x.season===ep?.season&&x.ep===ep?.ep)}finally{if(token===loading){document.querySelector('main').inert=false;$('tray').inert=false;$('approve').disabled=$('check').disabled=false}}
}
function save(){
 try{localStorage.setItem(key,str({draft,revision,local}));dirty=false}
 catch(e){dirty=true;error(e)}
 render();
}
function change(fn){
 past.push(copy(draft));if(past.length>60)past.shift();future=[];fn();save();
}
function historyMove(from,to){if(from.length){to.push(draft);draft=from.pop();save()}}
function card(v,i,j){
 return `<div class="video" data-i="${i}" data-j="${j}"><span class="handle" title="拖动视频">⠿</span>
 ${btn('play',esc(v.title||v.vid),i,j,'title grow')}${v.diff?'<small class="warn">原匹配有分歧</small>':''}
 ${btn('move','移动',i,j)}${i>=0?btn('unlink','解除',i,j):btn('remove','移除',i,j)}</div>`;
}
function render(){
 if(!ep)return;
 const bs=draft.blocks,ref=local?.blocks||approved,modified=!ref||signature(ref)!==signature(output(draft));
 const issue=b=>(!b.videos.length&&!b.empty)||b.videos.some(v=>v.diff);
 $('state').className=dirty?'error':modified?'warn':'ok';
 $('state').textContent=(dirty?'保存失败':past.length?'草稿已存本机':'本机草稿')+' · '+(ref?(local?'本机核准':'后台核准')+(modified?'后有修改':' ✓'):'待核准');
 $('undo').disabled=!past.length;$('redo').disabled=!future.length;
 $('prev').disabled=list.selectedIndex<=0;$('next').disabled=list.selectedIndex===eps.length-1;
 $('app').innerHTML=`<div class="bar"><div class="grow"><h1>S${ep.season} E${ep.ep}　${esc(ep.host)}</h1>
 <small>${esc(ep.date)}　 ${bs.length} 个节目　 ${queue(bs).length} 个视频　 ${bs.filter(issue).length} 项待检查</small></div>
 ${ep.pid?`<a target="_blank" rel="noopener" href="https://www.youtube.com/playlist?list=${encodeURIComponent(ep.pid)}">播放列表 ↗</a>`:''}
 ${ep.date?`<a target="_blank" rel="noopener" href="https://snl.fandom.com/wiki/${encodeURIComponent(ep.date.replaceAll(' ','_'))}">Wiki ↗</a>`:''}
 ${btn('filter',filter?'查看全部':'仅看异常','','','')}${btn('new','＋ 新建节目',0,'','primary')}</div>`+
 groups.map((name,g)=>{
 const rows=bs.map((b,i)=>b.group!==g||filter&&!issue(b)?'':`
 <div class="row" data-i="${i}"><div class="left"><span class="handle" title="拖动整行">⠿</span><small>${String(i+1).padStart(2,'0')}</small>
 <div class="grow"><span class="tag" data-cat="${esc(b.cat)}">${esc(b.cat||'未分类')}</span> ${b.empty&&!b.videos.length?'<small>无公开视频</small>':''}
 <div>${btn('edit',esc(b.wiki),i,'','title')}</div><small>${esc(b.note)}</small></div>${btn('edit','编辑',i)}</div>
 <div class="slot" data-slot="${i}">${b.videos.map((v,j)=>card(v,i,j)).join('')||(b.empty?'<small>拖入视频</small>':'<small class="warn">待匹配 · 拖入视频</small>')}</div>${btn('add','＋',i)}</div>`).join('');
 return `<section data-group="${g}"><h3>${name}　<small>${bs.filter(b=>b.group===g).length}</small></h3>${btn('new','＋ 新建',g)}</section><div class="board">${rows}</div>`;
 }).join('');
 $('tray').innerHTML=`<button data-act="toggle" aria-expanded="${expanded}" title="拖动视频到此处可解除匹配">${expanded?'▾':'▴'} 待匹配 (${draft.pool.length})</button>`+
 btn('add','＋ 添加视频',-1,'','')+btn('tools','节目单管理','','','')+
 (expanded?`<div id="pool">${draft.pool.map((v,j)=>card(v,-1,j)).join('')||'<small>暂无待匹配视频</small>'}</div>`:'');
}
function showTools(){
 const item=(act,name,desc,danger=false)=>`<button type="button" data-act="${act}" class="${danger?'danger':''}"><b>${name}</b><small>${desc}</small></button>`;
 dialog('节目单管理',`<div class="tools">
 <h4>本期文件</h4>
 ${item('export','导出草稿 ↓','保存本期节目单和待匹配视频为 JSON 文件。')}
 ${item('import','导入草稿 ↑','从本期 JSON 文件替换草稿，可撤销。')}
 <h4>恢复草稿</h4>
 ${item('reset','恢复原始节目单','载入后台原始顺序，未使用的视频移回待匹配。')}
 ${local||approved?item('restore',local?'恢复本机核准版':'恢复后台核准版','用已核准的顺序替换草稿，可撤销。'):''}
 ${local||approved?'<h4>撤销核准</h4>':''}
 ${local?item('clear','撤销本机核准',ext?'下次加载播放列表时使用插件默认顺序。':'清除当前浏览器的核准副本，保留草稿。',true):''}
 ${approved?item('revoke','撤销后台核准','本期将从后台核准导出中移除。',true):''}
 </div>`);
}
function dialog(title,body,action,run){
 modal.innerHTML=`<form><h3>${title}</h3>${body}<div class="bar"><span class="grow"></span><button type="button" id="cancel">关闭</button>${action?`<button class="primary">${action}</button>`:''}</div></form>`;
 $('cancel').onclick=()=>modal.close();
 modal.querySelector('form').onsubmit=async e=>{
  e.preventDefault();if(!run)return;
  const submit=e.submitter;if(submit)submit.disabled=true;
  try{if(await run()!==false)modal.close()}catch(err){alert(err.message)}finally{if(submit)submit.disabled=false}
 };
 modal.showModal();
}
function insert(b){
 const pos=draft.blocks.findIndex(x=>x.group>b.group);
 draft.blocks.splice(pos<0?draft.blocks.length:pos,0,b);
}
function edit(i,group){
 const b=draft.blocks[i]||{wiki:'',cat:'Sketch',group,videos:[]};
 dialog(i<0?'新建节目':'编辑节目',`<label>节目名称<input id="name" required value="${esc(b.wiki)}"></label>
 <label>类型<input id="cat" list="cats" value="${esc(b.cat)}"></label><datalist id="cats">${['Cold Open','Monologue','Sketch','Pre-recorded','Weekend Update','Music Performance'].map(c=>'<option>'+c+'</option>').join('')}</datalist>
 <label>分区<select id="group">${groups.map((g,n)=>`<option value="${n}" ${n===b.group?'selected':''}>${g}</option>`).join('')}</select></label>
 <label>备注<input id="note" value="${esc(b.note)}"></label><label><input id="empty" type="checkbox" ${b.empty?'checked':''}> 无公开视频</label>
 ${i>=0?'<button type="button" id="del">删除节目，视频移入待匹配</button>':''}`,'保存',()=>{
 const wiki=$('name').value.trim();if(!wiki)throw Error('请输入名称');
 const updated={...b,id:b.id||crypto.randomUUID(),wiki,cat:$('cat').value.trim(),note:$('note').value.trim(),empty:$('empty').checked,group:+$('group').value};
 change(()=>{filter=false;if(i>=0&&b.group===updated.group)draft.blocks[i]=updated;else{if(i>=0)draft.blocks.splice(i,1);insert(updated)}});
 });
 if(i>=0)$('del').onclick=()=>{change(()=>{draft.pool.push(...b.videos);draft.blocks.splice(i,1)});modal.close()};
}
function move(i,j,to,at,group){
 const row=j==null,src=row?draft.blocks:videos(i),dst=row?src:videos(to);
 if(src===dst&&at>(row?i:j))at--;
 if(src===dst&&at===(row?i:j)&&(!row||src[i].group===group))return;
 change(()=>{
  const [item]=src.splice(row?i:j,1);
  if(row)item.group=group;
  dst.splice(at,0,item);
 });
}
function endIndex(g){const p=draft.blocks.findIndex(b=>b.group>g);return p<0?draft.blocks.length:p}
function clearDrop(){
 document.querySelectorAll('.before,.after,.target').forEach(el=>el.classList.remove('before','after','target'));drop=null;
}
function track(){
 if(!drag)return;
 const {x,y,j}=drag;
 const el=document.elementFromPoint(x,y);
 const top=document.querySelector('header').getBoundingClientRect().bottom,bottom=$('tray').getBoundingClientRect().top;
 if(y<top+36||y>bottom-36)scrollBy(0,y<top+36?-12:12);
 clearDrop();
 const target=el?.closest(j==null?'.row,section[data-group]':'.video,.row,footer');
 if(target){
  const rect=target.getBoundingClientRect(),after=y>rect.top+rect.height/2;
  const i=+(target.dataset.i??-1),group=+(target.dataset.group??draft.blocks[i]?.group);
  const precise=j==null?i>=0:target.dataset.j!=null;
  target.classList.add(precise?(after?'after':'before'):'target');
  drop={i,group,at:j==null?(precise?i+Number(after):endIndex(group)):(precise?+target.dataset.j+Number(after):videos(i).length)};
 }
 frame=requestAnimationFrame(track);
}
document.onpointerdown=e=>{
 if(!e.target.closest('.handle')||e.button!==0||drag)return;
 e.preventDefault();
 const el=e.target.closest('.video,.row'),i=+el.dataset.i,j=el.dataset.j==null?null:+el.dataset.j;
 drag={i,j,el,x:e.clientX,y:e.clientY,pointer:e.pointerId};
 el.setPointerCapture(e.pointerId);el.classList.add('moving');
 $('ghost').textContent=j==null?draft.blocks[i].wiki:videos(i)[j].title;
 track();
};
document.onpointermove=e=>{
 if(!drag||drag.pointer!==e.pointerId)return;
 drag.x=e.clientX;drag.y=e.clientY;
 Object.assign($('ghost').style,{left:e.clientX+12+'px',top:e.clientY+12+'px'});$('ghost').hidden=false;
};
function finish(commit){
 if(!drag)return;
 const {i,j,el}=drag,d=drop;drag=null;cancelAnimationFrame(frame);clearDrop();el.classList.remove('moving');$('ghost').hidden=true;
 if(commit&&d)move(i,j,d.i,d.at,d.group);
}
document.onpointerup=e=>{if(drag&&drag.pointer===e.pointerId){cancelAnimationFrame(frame);drag.x=e.clientX;drag.y=e.clientY;track();finish(true)}};
document.onpointercancel=window.onblur=()=>finish(false);
function add(i){
 dialog('添加 YouTube 视频','<label>链接或视频 ID<input required id="url"></label><label>视频标题（可选）<input id="title"></label>','添加',()=>{
  const raw=$('url').value.trim(),vid=raw.match(/(?:[?&]v=|youtu\.be\/|shorts\/|embed\/|^)([\w-]{11})(?:[?&#/]|$)/)?.[1];
  if(!vid)throw Error('无法识别视频 ID');
  if([...queue(draft.blocks),...draft.pool.map(v=>v.vid)].includes(vid))throw Error('本期已有这个视频，请用移动功能');
  change(()=>{videos(i).push({vid,title:$('title').value.trim()||vid});if(i<0)expanded=true});
 });
}
function relocate(i,j){
 const v=videos(i)[j];
 dialog('移动视频',`<label>目标节目<select id="dest"><option value="-1">待匹配</option>${draft.blocks.map((b,n)=>`<option value="${n}" ${n===i?'selected':''}>${n+1} · ${esc(b.wiki)}</option>`).join('')}${groups.map((g,n)=>`<option value="${-2-n}">新建节目 · ${g}</option>`).join('')}</select></label><label>插入位置（留空放到末尾）<input type="number" min="1" id="pos"></label>`,'移动',()=>{
  const to=+$('dest').value;
  if(to<-1)change(()=>{videos(i).splice(j,1);insert({id:crypto.randomUUID(),wiki:v.title||v.vid,cat:'',group:-2-to,videos:[v]})});
  else{const pos=+$('pos').value-1;move(i,j,to,pos<0?videos(to).length:pos+Number(i===to&&pos>j))}
 });
}
const localKey=()=> 'review:'+ep.pid;
async function storeLocal(value){
 const previous=ep;
 if(ext&&ep.pid){
  if(value)await chrome.storage.local.set({[localKey()]:value});
  else await chrome.storage.local.remove(localKey());
 }
 if(previous===ep){local=value;save()}
}
async function publish(blocks){
 if(revision===undefined)throw Error('当前后台尚未升级，请先使用本机核准');
 const previous=ep;
 const r=await request('snapshot',{season:ep.season,ep:ep.ep,revision,blocks});
 if(previous!==ep)return;
 revision=r.revision;approved=blocks;ep.approved=Number(!!blocks);
 list.options[list.selectedIndex].textContent=list.options[list.selectedIndex].textContent.replace(/ ✓$/,'')+(blocks?' ✓':'');save();
}
function compare(left,right){
 const line=b=>b?`<b>${esc(b.wiki)}</b> · ${esc(b.cat)} · ${groups[b.group||0]}<br>${b.videos.map(v=>esc(v.title)+' <small>'+esc(v.vid)+'</small>').join('<br>')||'无视频'}`:'—';
 return Array.from({length:Math.max(left.length,right.length)},(_,i)=>{
  const a=line(left[i]),b=line(right[i]);
  return `<div>${a}</div><div class="${a===b?'':'changed'}">${b}</div>`;
 }).join('');
}
async function review(confirming){
 const current=ep,blocks=output(draft),pid=ep.pid;
 const receipt=ext&&pid?(await chrome.storage.local.get('seen:'+pid))['seen:'+pid]:null;
 if(current!==ep||modal.open)return;
 const refs=[['上次本机核准',local?.blocks],['后台核准',approved],['后台原始节目单',output(base)]].filter(a=>a[1]);
 if(receipt)refs.unshift(['插件上次实际顺序',receipt.blocks]);
 const status=receipt?`插件上次读取 · ${new Date(receipt.ts).toLocaleString()} · ${receipt.version&&receipt.version===local?.version?'已读取本机核准版':'其他版本'} · ${str(receipt.queue)===str(queue(blocks))?'播放顺序一致':'播放顺序有差异'}`:ext?'尚无插件回执，请刷新对应的 YouTube 播放列表再对照。':'此页面无法读取插件。可将导出的本期文件导入新版插件选项页，在那里核准和查看实际顺序。';
 dialog(confirming?'核准前对照':'插件对照',`<p>${status}</p><p id="summary"></p>
 <div class="bar"><select id="ref">${refs.map(([label],i)=>`<option value="${i}">${label}</option>`).join('')}</select><b>→ 当前草稿</b></div>
 <div class="compare" id="compare"></div>
 ${confirming?`<small>待匹配的 ${draft.pool.length} 个视频不进入播放队列。核准范围</small><select id="scope"><option value="local">${ext?'本机插件':'仅此浏览器草稿副本'}</option>${revision!==undefined?'<option value="server">后台导出</option>':''}</select>`:''}`,confirming?'确认核准':'',async()=>{
  if(!pid||!queue(blocks).length)throw Error('缺少播放列表或可播放视频');
  if($('scope').value==='server')await publish(blocks);
  else await storeLocal({blocks,season:ep.season,ep:ep.ep,label:'S'+ep.season+'E'+ep.ep,version:crypto.randomUUID(),approved:true});
 });
 $('ref').onchange=()=>{
  const old=refs[+$('ref').value][1],a=queue(old),b=queue(blocks);
  $('summary').textContent=(signature(old)===signature(blocks)?'内容一致':'节目或视频有变化')+' · 新增 '+b.filter(x=>!a.includes(x)).length+' · 移除 '+a.filter(x=>!b.includes(x)).length+' · 位置变化 '+b.filter((x,i)=>a.includes(x)&&a.indexOf(x)!==i).length;
  $('compare').innerHTML=compare(old,blocks);
 };$('ref').onchange();
}
function importDraft(){
 const file=document.createElement('input');file.type='file';file.accept='.json';
 const current=ep;
 file.onchange=async()=>{try{
  const d=JSON.parse(await file.files[0].text());
  if(current!==ep||d.pid!==ep.pid||d.season!==ep.season||d.ep!==ep.ep)throw Error('请先切换到对应期数');
  if(!Array.isArray(d.pool)||!Array.isArray(d.blocks)||!d.blocks.every(b=>typeof b.wiki==='string'&&Number.isInteger(b.group)&&groups[b.group]&&Array.isArray(b.videos))||![...d.pool,...d.blocks.flatMap(b=>b.videos)].every(v=>typeof v.vid==='string'&&/^[\w-]{11}$/.test(v.vid)&&typeof v.title==='string'))throw Error('节目单格式错误');
  change(()=>{draft={blocks:d.blocks,pool:d.pool}});
 }catch(e){error(e)}};file.click();
}
function restore(blocks){
 const used=new Set(queue(blocks)),all=[...draft.pool,...draft.blocks.flatMap(b=>b.videos),...base.pool,...base.blocks.flatMap(b=>b.videos)];
 change(()=>{draft={blocks:copy(blocks),pool:[...new Map(all.filter(v=>!used.has(v.vid)).map(v=>[v.vid,v])).values()]}});
}
document.addEventListener('click',async e=>{
 const t=e.target.closest('[data-act]');if(!t)return;
 const {act,i:a,j:b}=t.dataset,i=+a,j=+b;
 if(t.closest('.tools'))modal.close();
 try{switch(act){
 case 'tools':showTools();break;
 case 'new':edit(-1,i);break;
 case 'edit':edit(i);break;
 case 'toggle':expanded=!expanded;render();break;
 case 'filter':filter=!filter;render();break;
 case 'add':add(i);break;
 case 'play':{
 const v=videos(i)[j],id=encodeURIComponent(v.vid);
 dialog(esc(v.title),`<iframe width="100%" height="335" allowfullscreen src="https://www.youtube.com/embed/${id}"></iframe><a target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=${id}">在 YouTube 打开 ↗</a>`);break}
 case 'move':relocate(i,j);break;
 case 'unlink':move(i,j,-1,draft.pool.length);break;
 case 'remove':change(()=>draft.pool.splice(j,1));break;
 case 'reset':restore(base.blocks);break;
 case 'restore':if(local||approved)restore(local?.blocks||approved);else alert('尚未核准');break;
 case 'clear':if(confirm('撤销本机核准？下次加载使用插件默认数据。'))await storeLocal(null);break;
 case 'revoke':if(confirm('撤销本期后台核准？'))await publish(null);break;
 case 'export':{
 const link=document.createElement('a');link.download='LFNY-S'+ep.season+'E'+ep.ep+'.json';
 link.href=URL.createObjectURL(new Blob([str({...draft,pid:ep.pid,season:ep.season,ep:ep.ep})],{type:'application/json'}));link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);break}
 case 'import':importDraft();break;
 }}catch(err){error(err)}
});
modal.onclose=()=>modal.replaceChildren();
list.onchange=()=>load(list.selectedIndex);
$('prev').onclick=()=>load(list.selectedIndex-1);
$('next').onclick=()=>load(list.selectedIndex+1);
$('undo').onclick=()=>historyMove(past,future);
$('redo').onclick=()=>historyMove(future,past);
$('approve').onclick=()=>ep&&review(true).catch(error);
$('check').onclick=()=>ep&&review(false).catch(error);
document.onkeydown=e=>{
 if(e.key==='Escape')finish(false);
 if(modal.open||drag||!ep||e.target===list)return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}
 if(e.key==='['||e.key===']')$(e.key==='['?'prev':'next').click();
};
request('episodes').then(data=>{
 eps=data;list.innerHTML=eps.map(e=>`<option>S${e.season}E${e.ep} · ${esc(e.host)}${e.approved?' ✓':''}</option>`).join('');
 if(!eps.length)$('app').textContent='暂无节目';else load(0);
}).catch(error);
