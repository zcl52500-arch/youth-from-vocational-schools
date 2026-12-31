import {refs,collections,types,archiveTypes,isPublic,safeUrl} from '../v2/model.mjs'
import {clone,newId,layouts,editableBlocks,validateShape,preparePublication,summaryForPublication,rebaseWorkspace} from './core.mjs'
import {submitReview} from './publish.mjs'
import {authorize,AUTH_RECHECK_MS} from './auth.mjs'
const $=id=>document.getElementById(id)
const el=(tag,cls,text)=>{let n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
const btn=(text,fn,cls='')=>{const n=el('button',cls,text);n.type='button';n.onclick=fn;return n}
const root=new URL('../',import.meta.url)
let work,kind='content',selected='',saveChain=Promise.resolve(),busy=false,session=null,recheckTimer=null
$('dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault()})
const titles={content:'文章与故事',people:'人物',projects:'项目',events:'历程事件',media:'图片素材',documents:'文献档案'}
const fieldLabels={title:'标题 / 名称',summary:'摘要',topic:'主题',year:'历史年份',date:'资料日期',firstPublishedAt:'首次公开日期',source:'来源与授权说明',location:'地点',caption:'图片说明',credit:'署名 / 摄影者',url:'原始链接 / 文件路径',display:'缩略图路径'}
const openDB=accountId=>new Promise((resolve,reject)=>{if(!accountId)return reject(Error('未登录'));const req=indexedDB.open('hope-cms-v2:'+root.pathname+':account:'+accountId,1);req.onupgradeneeded=()=>req.result.createObjectStore('work');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})
async function getSaved(accountId){const db=await openDB(accountId);return await new Promise((resolve,reject)=>{const tx=db.transaction('work');const q=tx.objectStore('work').get('current');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);tx.oncomplete=()=>db.close()})}
async function writeSaved(snapshot,accountId){const db=await openDB(accountId);return await new Promise((resolve,reject)=>{const tx=db.transaction('work','readwrite');tx.objectStore('work').put(snapshot,'current');tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{db.close();reject(tx.error)};tx.onabort=()=>{db.close();reject(tx.error||Error('存储中断'))}})}
function changed(){if(!session)return;const accountId=session.identity.id,snap=clone(work);$('save-status').textContent='正在保存本地草稿…';saveChain=saveChain.catch(()=>{}).then(()=>writeSaved(snap,accountId)).then(()=>$('save-status').textContent='已保存到此浏览器').catch(e=>{$('save-status').textContent='保存失败：请立即导出备份';console.error(e)})}
async function online(){const r=await fetch(new URL('data/exhibition.json',root),{cache:'no-store'});if(!r.ok)throw Error('无法读取公开数据');const db=await r.json();validateShape(db);return db}
const current=()=>work.db[kind].find(r=>r.id===selected)
const statusText=r=>isPublic(r)?'拟公开 / 已公开':'本地草稿'
function dialog(title,content){$('dialog-title').textContent=title;$('dialog-content').replaceChildren(content);if(!$('dialog').open)$('dialog').showModal()}
function closeDialog(){$('dialog').close()}
$('close-dialog').onclick=closeDialog
function set(r,key,value){if(value===''||value===undefined||value===null)delete r[key];else r[key]=value;changed()}
function field(label,node,hint){const wrap=el('label','field');wrap.append(el('strong','',label),node);if(hint)wrap.append(el('span','',hint));return wrap}
function input(r,key,{type='text',multiline=false,placeholder='',hint}={}){
 const n=el(multiline?'textarea':'input');if(!multiline)n.type=type;else n.rows=multiline===true?3:multiline
 n.value=r[key]??'';n.placeholder=placeholder
 n.oninput=()=>{set(r,key,type==='number'&&n.value!==''?Number(n.value):n.value);if(key==='title')renderList()}
 return field(fieldLabels[key]||key,n,hint)
}
function selection(r,key,options,label,multi=false){
 const n=el('select');n.multiple=multi
 if(!multi)n.append(new Option('请选择',''))
 for(const [value,title] of options){const o=new Option(title,value);o.selected=multi?(r[key]||[]).includes(value):r[key]===value;n.append(o)}
 n.onchange=()=>{set(r,key,multi?[...n.selectedOptions].map(o=>o.value):n.value);if(key==='category'||key==='type')renderEditor()}
 return field(label,n,multi?'Ctrl / Cmd 可多选；也可不关联。':null)
}
function panel(title,...children){const p=el('section','panel');if(title)p.append(el('h2','',title));p.append(...children);return p}
function srcFor(r){return work.assets[r?.display]||work.assets[r?.url]||safeUrl(r?.display||r?.url,root)||''}
function imgFor(r){const i=el('img');i.alt=r?.title||'图片';const src=srcFor(r);if(src)i.src=src;return i}
function renderNav(){const nav=$('collections');nav.replaceChildren(...refs.map(k=>btn(titles[k]+' · '+work.db[k].length,()=>{kind=k;selected='';$('search').value='';render()},k===kind?'active':'')))}
function renderList(){const query=$('search').value.trim().toLowerCase();const list=$('records');const items=work.db[kind].filter(r=>[r.title,r.summary,r.topic,r.source].join(' ').toLowerCase().includes(query));list.replaceChildren(...items.map(r=>{const b=btn(r.title||'未命名',()=>{selected=r.id;renderList();renderEditor()},'record-list-item'+(selected===r.id?' active':''));b.append(el('span','meta',statusText(r)+(r.year?' · '+r.year:'')));return b}));if(!items.length)list.append(el('p','small','暂无记录'))}
function createRecord(k=kind){const r={id:newId(),title:'',rights:'pending',status:'draft'};if(k==='content')Object.assign(r,{type:'story',category:'stories',blocks:[]});if(k==='media')r.type='图片';if(k==='documents')r.type='文献';work.db[k].unshift(r);kind=k;selected=r.id;changed();render();$('main').querySelector('input')?.focus()}
$('new').onclick=()=>kind==='media'?uploadDialog():createRecord()
$('search').oninput=renderList
function render(){renderNav();renderList();renderEditor()}
function metaPanel(r){
 const p=panel('资料设置')
 if(kind==='content'){
  p.append(selection(r,'category',work.db.categories.map(c=>[c.id,c.title]),'所属栏目'),selection(r,'type',Object.entries(types),'内容类型'))
  const cat=work.db.categories.find(c=>c.id===r.category);const topics=[...new Set([...(cat?.topics||[]),...work.db.content.filter(c=>c.category===r.category).map(c=>c.topic).filter(Boolean),'教育实践','戏剧与表达','学生发展','教师支持','社区与公共行动','理念与问题意识'])]
  const topic=input(r,'topic',{placeholder:'选择或输入主题'});const id='topic-options';let datalist=el('datalist');datalist.id=id;for(const t of topics)datalist.append(new Option(t));topic.querySelector('input').setAttribute('list',id);p.append(topic,datalist)
 }else if(kind==='media'||kind==='documents')p.append(selection(r,'type',archiveTypes.map(t=>[t,t]),'资料类型'),input(r,'topic'))
 else p.append(input(r,'topic'))
 const pair=el('div','split');pair.append(input(r,'year',{type:'number',placeholder:'2026'}),input(r,'date',{type:'date'}));p.append(pair,input(r,'firstPublishedAt',{type:'date',hint:'不知道时留空；不得代填。'}),input(r,'location'),input(r,'source',{multiline:true,placeholder:'原作者、出处、公开同意情况'}))
 if(kind==='media'||kind==='documents')p.append(input(r,'url',{hint:'HTTPS 链接或 v2/media/ 文件路径。'}))
 if(kind==='documents')p.append(btn('上传 PDF 文件',()=>uploadPdf(r)));
 if(kind==='media')p.append(input(r,'caption',{multiline:true}),input(r,'credit'))
 const check=el('label','check');const rights=el('input');rights.type='checkbox';rights.checked=r.rights==='confirmed';rights.onchange=()=>{r.rights=rights.checked?'confirmed':'pending';if(!rights.checked)r.status='draft';changed();render()};check.append(rights,el('span','','确认已获得适合公开展示的授权（包括照片、未成年人及原作者）'));p.append(check)
 const publish=el('label','check');const status=el('input');status.type='checkbox';status.checked=r.status==='published';status.disabled=r.rights!=='confirmed';status.onchange=()=>{r.status=status.checked?'published':'draft';changed();renderList()};publish.append(status,el('span','','列入下一次公开发布'));p.append(publish,el('p','small','未勾选时，仅保存在本地；已上线记录取消勾选，将在审核合并后撤回展示。'))
 return p
}
function associations(r){const d=el('details');d.append(el('summary','','关联人物、项目、历史事件与原始资料'));for(const k of refs.filter(k=>k!==kind||k==='content')){if(k==='media'&&kind==='content')continue;const opts=work.db[k].filter(a=>a.id!==r.id).map(a=>[a.id,(a.title||'未命名')+(isPublic(a)?'':'（草稿）')]);if(opts.length)d.append(selection(r,k,opts,titles[k],true))}return d}
function chooseMedia(ids,done,single=false){
 const wrap=el('div'),selectedIds=new Set(ids||[]),search=el('input');search.placeholder='搜索图片…';const grid=el('div','media-grid')
 const redraw=()=>{grid.replaceChildren();for(const r of work.db.media.filter(r=>r.type==='图片'&&[r.title,r.caption,r.location].join(' ').includes(search.value))){const label=el('label','media-option');const c=el('input');c.type=single?'radio':'checkbox';c.name='choose-media';c.checked=selectedIds.has(r.id);c.onchange=()=>{if(single)selectedIds.clear();if(c.checked)selectedIds.add(r.id);else selectedIds.delete(r.id)};label.append(imgFor(r),c,el('span','',r.title||'未命名'),el('span','small',statusText(r)));grid.append(label)}if(!grid.children.length)grid.append(el('p','small','暂无图片，可先上传。'))}
 search.oninput=redraw;wrap.append(search,grid);const actions=el('div','footer-actions');actions.append(btn('上传新图片',()=>uploadDialog(newIds=>{if(single)done(newIds.slice(0,1));else done([...new Set([...selectedIds,...newIds])]);closeDialog();render()})),btn('确定',()=>{done([...selectedIds]);closeDialog();render()},'primary'));wrap.append(actions);redraw();dialog('选择素材',wrap)
}
function move(list,i,j){if(j<0||j>=list.length)return;[list[i],list[j]]=[list[j],list[i]];changed();renderEditor()}
function pictures(ids,update){const list=el('div','photo-strip');for(const [i,id] of ids.entries()){const r=work.db.media.find(m=>m.id===id),f=el('figure');f.append(imgFor(r),el('figcaption','',r?.title||id));const bar=el('div');bar.append(btn('←',()=>{if(i>0){const a=[...ids];[a[i],a[i-1]]=[a[i-1],a[i]];update(a)}}),btn('→',()=>{if(i<ids.length-1){const a=[...ids];[a[i],a[i+1]]=[a[i+1],a[i]];update(a)}}),btn('移除',()=>update(ids.filter((_,j)=>i!==j))));f.append(bar);list.append(f)}return list}
function blocksEditor(r){
 const p=panel('正文内容块');const blocks=editableBlocks(r);const list=el('div');p.append(list)
 const activate=()=>{if(!Array.isArray(r.blocks)){r.blocks=blocks;delete r.body;delete r.groups}return r.blocks}
 const update=(i,patch)=>{Object.assign(activate()[i],patch);changed()}
 if(!blocks.length)list.append(el('p','small','从下方添加文字、标题、引语或图片块。'))
 blocks.forEach((b,i)=>{
  const box=el('section','block'),bar=el('div','block-toolbar');bar.append(el('strong','',({text:'正文',heading:'小标题',quote:'引语',gallery:'图片组合'})[b.type]||b.type),btn('↑',()=>move(activate(),i,i-1)),btn('↓',()=>move(activate(),i,i+1)),btn('删除',()=>{if(confirm('移除此内容块？')){activate().splice(i,1);changed();renderEditor()}},'danger'));box.append(bar)
  if(b.type==='gallery'){
   const sel=el('select');for(const [v,t] of Object.entries(layouts)){const o=new Option(t,v);o.selected=v===b.layout;sel.append(o)}sel.onchange=()=>update(i,{layout:sel.value});box.append(field('图片组合方式',sel))
   const updateIds=ids=>{update(i,{images:ids});renderEditor()};box.append(pictures(b.images||[],updateIds))
   const actions=el('div','upload-row');actions.append(btn('从素材库选择',()=>chooseMedia(b.images||[],ids=>update(i,{images:ids}))),btn('上传图片',()=>uploadDialog(ids=>{update(i,{images:[...new Set([...(b.images||[]),...ids])]});closeDialog();render()})));box.append(actions)
   const t=el('textarea');t.rows=2;t.value=b.text||'';t.placeholder='可选图片组说明 / 图文混排文字';t.oninput=()=>update(i,{text:t.value});box.append(field('组合说明',t))
  }else{const t=el('textarea');t.rows=b.type==='heading'?1:b.type==='quote'?3:7;t.value=b.text||'';t.placeholder='输入文字…';t.oninput=()=>update(i,{text:t.value});box.append(t)}
  list.append(box)
 })
 const bar=el('div','add-bar');for(const [type,label] of Object.entries({text:'＋ 正文',heading:'＋ 小标题',quote:'＋ 引语',gallery:'＋ 图片组合'}))bar.append(btn(label,()=>{activate().push(type==='gallery'?{type,layout:'grid',images:[],text:''}:{type,text:''});changed();renderEditor()}));p.append(bar);return p
}
function renderEditor(){
 const r=current();if(!r){$('main').replaceChildren($('empty').content.cloneNode(true));return}
 const heading=el('div','heading'),left=el('div');left.append(el('h1','',r.title||'新建'+titles[kind]),el('p','',titles[kind]+' · '+statusText(r)));const actions=el('div','upload-row');actions.append(btn('预览',()=>showPreview(r)),btn('保存草稿',()=>{r.status='draft';changed();render()},''));heading.append(left,actions)
 const grid=el('div','editor-grid'),body=el('div'),side=el('div'),titlePanel=panel('基本内容',input(r,'title',{placeholder:'请输入标题'}),input(r,'summary',{multiline:3}));body.append(titlePanel)
 if(kind==='media'&&srcFor(r)){const img=imgFor(r);img.className='media-big';body.append(panel('素材预览',img))}
 if(kind==='content'){
  const cover=panel('封面');if(r.cover){const m=work.db.media.find(m=>m.id===r.cover);let img=imgFor(m);img.className='media-big';cover.append(img)}const row=el('div','upload-row');row.append(btn('从素材库选择封面',()=>chooseMedia(r.cover?[r.cover]:[],ids=>set(r,'cover',ids[0]),true)),btn('上传封面',()=>uploadDialog(ids=>{set(r,'cover',ids[0]);closeDialog();render()})),btn('移除封面',()=>{set(r,'cover','');renderEditor()}));cover.append(row);body.append(cover,blocksEditor(r))
 }else body.append(panel('详细说明',input(r,'body',{multiline:7})))
 side.append(metaPanel(r),panel('资料关系',associations(r)))
 const remove=btn('删除本地新草稿',()=>{if(work.baseline[kind].some(x=>x.id===r.id)){alert('已有公开记录不能直接删除；请取消“列入下一次公开发布”。');return}if(confirm('删除这条本地记录？已关联的其他草稿需要重新选择。')){work.db[kind]=work.db[kind].filter(x=>x.id!==r.id);selected='';changed();render()}},'danger');side.append(panel('记录操作',remove))
 grid.append(body,side);$('main').replaceChildren(heading,grid)
}
function showPreview(r){const p=el('div','preview');p.append(el('h1','',r.title||'未命名'),el('p','small',[r.year,r.topic,r.location].filter(Boolean).join(' · ')),el('p','',r.summary||''));if(r.cover)p.append(imgFor(work.db.media.find(m=>m.id===r.cover)));for(const b of editableBlocks(r)){
 if(b.type==='gallery'){const g=el('div','preview-gallery '+b.layout);for(const id of b.images||[]){const m=work.db.media.find(a=>a.id===id);if(!m)continue;const f=el('figure');f.append(imgFor(m),el('figcaption','',[m.title,m.caption,m.credit].filter(Boolean).join(' · ')));g.append(f)}if(b.text)g.append(el('p','',b.text));p.append(g)}
 else p.append(el(b.type==='heading'?'h2':b.type==='quote'?'blockquote':'p','',b.text||''))
 }p.append(el('p','small','来源：'+(r.source||'待填写')));dialog('本地内容预览（未发布）',p)}
const asDataUrl=file=>new Promise((resolve,reject)=>{const rd=new FileReader();rd.onload=()=>resolve(rd.result);rd.onerror=()=>reject(rd.error);rd.readAsDataURL(file)})
async function compress(file){
 if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type))throw Error('仅支持 JPG、PNG、WebP、GIF：'+file.name)
 if(file.size>20*1024*1024)throw Error('单张原始照片不能超过20MB：'+file.name)
 if(file.type==='image/gif'){if(file.size>4*1024*1024)throw Error('GIF 请压缩至4MB以内');return {data:await asDataUrl(file),ext:'gif'}}
 const bitmap=await createImageBitmap(file);const scale=Math.min(1,1920/Math.max(bitmap.width,bitmap.height));const c=el('canvas');c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);bitmap.close();const data=c.toDataURL('image/webp',.84);const t=el('canvas');const small=Math.min(1,480/Math.max(c.width,c.height));t.width=Math.max(1,Math.round(c.width*small));t.height=Math.max(1,Math.round(c.height*small));t.getContext('2d').drawImage(c,0,0,t.width,t.height);const thumbnail=t.toDataURL('image/webp',.76);if(!data.startsWith('data:image/webp'))throw Error('当前浏览器不支持 WebP 压缩');if(data.length>6*1024*1024)throw Error('压缩后图片仍太大：'+file.name);return {data,ext:'webp',thumbnail}
}
function uploadDialog(done){
 const wrap=el('div'),files=el('input');files.type='file';files.multiple=true;files.accept='image/jpeg,image/png,image/webp,image/gif';const source=el('input');source.placeholder='例如：团队活动照片、摄影者及同意公开的依据';const check=el('input');check.type='checkbox';const line=el('label','check');line.append(check,el('span','','这些图片均已得到公开授权，并列入下一次公开发布'));const msg=el('p','error');wrap.append(el('p','note','可批量上传。普通照片压缩为最长边1920px的 WebP；GIF 保留原图。未确认授权的照片仅留在本地草稿。'),field('选择照片',files),field('共同来源 / 授权说明',source),line,msg)
 const submit=btn('加入素材库',async()=>{const active=session;if(!active)return;if(!files.files.length){msg.textContent='请选择照片';return}if(check.checked&&!source.value.trim()){msg.textContent='请先填写来源与授权说明';return}submit.disabled=true;btnClose.disabled=true;try{const rows=[];for(const [i,f] of [...files.files].entries()){msg.textContent='正在处理 '+(i+1)+' / '+files.files.length;const {data,ext,thumbnail}=await compress(f);const id=newId(),path='v2/media/'+id+'.'+ext;const display=thumbnail?'v2/media/'+id+'-thumb.webp':null;rows.push({asset:data,path,thumbnail,display,record:{id,title:f.name.replace(/\.[^.]+$/,''),type:'图片',rights:check.checked?'confirmed':'pending',status:check.checked?'published':'draft',source:source.value.trim(),url:path,...(display?{display}:{})}})}if(session!==active)return;for(const x of rows){work.assets[x.path]=x.asset;if(x.display)work.assets[x.display]=x.thumbnail;work.db.media.unshift(x.record)}changed();if(done)done(rows.map(x=>x.record.id));else{kind='media';selected=rows[0].record.id;closeDialog();render()}}catch(e){msg.textContent=e.message}finally{submit.disabled=false;btnClose.disabled=false}},'primary');const btnClose=btn('取消',closeDialog);const actions=el('div','footer-actions');actions.append(btnClose,submit);wrap.append(actions);dialog('上传照片',wrap)
}
function download(name,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
$('backup').onclick=()=>download('hope-cms-private-backup-'+new Date().toISOString().slice(0,10)+'.json',{format:'hope-cms-backup-v1',...work})
$('restore').onclick=()=>$('import-file').click()
$('import-file').onchange=async e=>{const active=session;if(!active)return;try{const f=e.target.files[0];if(!f)return;const data=JSON.parse(await f.text());if(session!==active)return;if(data.format!=='hope-cms-backup-v1'||!data.assets||!data.baseline)throw Error('不是 CMS 备份');validateShape(data.db);validateShape(data.baseline);if(!confirm('用此备份替换当前本地工作？请先保存现有备份。'))return;work={db:data.db,baseline:data.baseline,assets:data.assets};selected='';changed();render()}catch(e){alert(e.message)}finally{e.target.value=''}}
$('publication').onclick=()=>{
 const wrap=el('div');let publication,changes;try{publication=preparePublication(work);changes=summaryForPublication(work.baseline,publication.data)}catch(e){wrap.append(el('p','error',e.message));dialog('请先完成发布检查',wrap);return}
 wrap.append(el('p','note','此次只会提交已确认公开的资料和相关图片到新的 GitHub 分支，并创建审核 PR。合并前不会修改线上网站。草稿及本地私密资料不会提交。'))
 if(!changes.length&&!Object.keys(publication.assets).length){wrap.append(el('p','','没有待发布的变更。'));dialog('审核发布',wrap);return}
 const list=el('ul');for(const [op,k,title] of changes)list.append(el('li','',op+' · '+titles[k]+' · '+title));wrap.append(el('h3','',changes.length+' 条档案变更，'+Object.keys(publication.assets).length+' 个本地素材'),list)
 wrap.append(el('p','small','当前账号：'+session.identity.login+'；提交前将重新核验授权。'))
 const check=el('input');check.type='checkbox';const label=el('label','check');label.append(check,el('span','','我已核对以上资料与图片，允许提交到公开 GitHub 仓库（包括待审核分支）。'));const msg=el('div','error');wrap.append(label,msg)
 const submit=btn('创建审核 PR',async()=>{if(busy)return;if(!session||!check.checked){msg.textContent='请先登录，并确认公开范围';return}busy=true;submit.disabled=true;$('close-dialog').disabled=true;const secret=session.token;try{let identity;try{identity=await authorize(secret)}catch(e){lock('授权校验失败：'+e.message);return}if(!session||identity.id!==session.identity.id){lock('账号已变化，请重新登录');return}const pr=await submitReview({token:secret,baseline:work.baseline,publication,onProgress:t=>msg.textContent=t});msg.className='success';msg.textContent='已创建审核 PR：';const a=el('a','','在 GitHub 查看 #'+pr.number+' ↗');a.href=pr.html_url;a.target='_blank';a.rel='noopener noreferrer';msg.append(a);wrap.append(el('p','note','合并并确认网站更新后，请点击“同步公开版”；系统保留本地草稿并检查冲突。'));submit.disabled=true}catch(e){msg.textContent=e.message;submit.disabled=false}finally{busy=false;$('close-dialog').disabled=false}},'primary');wrap.append(submit);dialog('审核发布 · 不直接改主分支',wrap)
}
function addRefresh(){if($('sync-button'))return;const b=btn('同步公开版',async()=>{try{const active=session;const db=await online();if(!active||session!==active)return;work=rebaseWorkspace(work,db);selected='';changed();render();alert('已同步公开版，本地未发布草稿保留。')}catch(e){alert(e.message+'\n请先导出备份，人工核对后再同步。')} });$('collections').after(b);b.className='small';b.id='sync-button'}
function uploadPdf(r){const wrap=el('div'),file=el('input');file.type='file';file.accept='application/pdf,.pdf';const msg=el('p','error');wrap.append(el('p','note','PDF 暂存于本地，须填写来源和授权并列入发布才会提交。单份最多10MB。'),field('选择 PDF',file),msg);const b=btn('加入本地档案',async()=>{const active=session;if(!active)return;try{const f=file.files[0];if(!f||f.type!=='application/pdf'||f.size>10*1024*1024)throw Error('请选择10MB以内的PDF');const path='v2/media/'+newId()+'.pdf';const asset=await asDataUrl(f);if(session!==active)return;work.assets[path]=asset;r.url=path;r.type='文献';if(!r.title)r.title=f.name.replace(/\.pdf$/i,'');r.rights='pending';r.status='draft';changed();closeDialog();render()}catch(e){msg.textContent=e.message}},'primary');wrap.append(b);dialog('上传 PDF',wrap)}
async function init(identity){work=await getSaved(identity.id);if(!work){const db=await online();work={db:clone(db),baseline:db,assets:{}};changed()}else{validateShape(work.db);$('save-status').textContent='已恢复本地草稿'}addRefresh();render()}
function lock(reason='已退出登录。'){
 clearInterval(recheckTimer);recheckTimer=null;session=null;work=null;selected='';
 $('workspace').hidden=true;$('editor-actions').hidden=true;$('login-panel').hidden=false;
 $('dialog').close();$('dialog-content').replaceChildren();$('main').replaceChildren();$('records').replaceChildren();$('collections').replaceChildren();
 $('identity').textContent='';$('save-status').textContent='尚未登录';$('login-message').textContent=reason;
}
$('logout').onclick=async()=>{if(busy)return;await saveChain;lock();location.reload()}
async function recheck(){if(!session||busy)return;const active=session;try{const identity=await authorize(active.token);if(session===active&&identity.id!==active.identity.id)lock('身份变化，请重新登录。')}catch(e){if(session===active)lock('授权校验失败，编辑界面已锁定。'+e.message)}}
$('login-form').onsubmit=async e=>{
 e.preventDefault();if(session)return;const token=$('login-token').value.trim();$('login-token').value='';$('login-submit').disabled=true;$('login-message').textContent='正在核验账号与授权…';
 try{const identity=await authorize(token);session={identity,token};await init(identity);$('identity').textContent=identity.login+' · '+(identity.role==='owner'?'管理员':'编辑者');$('login-panel').hidden=true;$('workspace').hidden=false;$('editor-actions').hidden=false;$('login-message').textContent='';recheckTimer=setInterval(recheck,AUTH_RECHECK_MS)}
 catch(e){lock(e.message)}
 finally{$('login-submit').disabled=false}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)recheck()})
