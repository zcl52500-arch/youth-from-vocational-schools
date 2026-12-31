import {refs,collections,types,archiveTypes,isPublic,safeUrl} from '../v2/model.mjs'
import {clone,newId,layouts,editableBlocks,validateShape,preparePublication,summaryForPublication,rebaseWorkspace} from './core.mjs'
import {submitReview} from './publish.mjs'
import {MAX_FILES,MAX_FILE_BYTES,MAX_BATCH_BYTES,MAX_BATCH_TEXT,parseArticle,duplicateOf,recordsWithImportHistory,createImportedDrafts} from './import-articles.mjs'
import {authorize,AUTH_RECHECK_MS} from './auth.mjs'
import {api,ownerRequest,settingsURL,readPolicy,verifyProtection,setupProtection,lookupEditor,proposePolicy,listReviews,reviewDetails,statusOf,mergeReview,returnReview} from './management.mjs'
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
$('import-file').onchange=async e=>{const active=session;if(!active)return;try{const f=e.target.files[0];if(!f)return;const data=JSON.parse(await f.text());if(session!==active)return;if(data.format!=='hope-cms-backup-v1'||!data.assets||!data.baseline)throw Error('不是 CMS 备份');validateShape(data.db);validateShape(data.baseline);if(!confirm('用此备份替换当前本地工作？请先保存现有备份。'))return;work={db:data.db,baseline:data.baseline,assets:data.assets,importHistory:data.importHistory&&typeof data.importHistory==='object'&&!Array.isArray(data.importHistory)?data.importHistory:{}};selected='';changed();render()}catch(e){alert(e.message)}finally{e.target.value=''}}
$('publication').onclick=()=>{
 const wrap=el('div');let publication,changes;try{publication=preparePublication(work);changes=summaryForPublication(work.baseline,publication.data)}catch(e){wrap.append(el('p','error',e.message));dialog('请先完成发布检查',wrap);return}
 wrap.append(el('p','note','此次只会提交已确认公开的资料和相关图片到新的 GitHub 分支，并创建审核 PR。合并前不会修改线上网站。草稿及本地私密资料不会提交。'))
 if(!changes.length&&!Object.keys(publication.assets).length){wrap.append(el('p','','没有待发布的变更。'));dialog('审核发布',wrap);return}
 const list=el('ul');for(const [op,k,title] of changes)list.append(el('li','',op+' · '+titles[k]+' · '+title));wrap.append(el('h3','',changes.length+' 条档案变更，'+Object.keys(publication.assets).length+' 个本地素材'),list)
 wrap.append(el('p','small','当前账号：'+session.identity.login+'；提交前将重新核验授权。'))
 const check=el('input');check.type='checkbox';const label=el('label','check');label.append(check,el('span','','我已核对以上资料与图片，允许提交到公开 GitHub 仓库（包括待审核分支）。'));const msg=el('div','error');wrap.append(label,msg)
 const submit=btn('创建审核 PR',async()=>{if(busy)return;if(!session||!check.checked){msg.textContent='请先登录，并确认公开范围';return}busy=true;submit.disabled=true;$('close-dialog').disabled=true;const secret=session.token;try{let identity;try{identity=await authorize(secret)}catch(e){lock('授权校验失败：'+e.message);return}if(!session||identity.id!==session.identity.id){lock('账号已变化，请重新登录');return}const pr=await submitReview({token:secret,baseline:work.baseline,publication,onProgress:t=>msg.textContent=t});msg.className='success';msg.textContent='已创建审核 PR：';const a=el('a','','在 GitHub 查看 #'+pr.number+' ↗');a.href=pr.html_url;a.target='_blank';a.rel='noopener noreferrer';msg.append(a);wrap.append(el('p','note','合并并确认网站更新后，请点击“同步公开版”；系统保留本地草稿并检查冲突。'));submit.disabled=true}catch(e){msg.textContent=e.message;submit.disabled=false}finally{busy=false;$('close-dialog').disabled=false}},'primary');wrap.append(submit,btn('查看审核记录',()=>openReviewCenter()));dialog('审核发布 · 不直接改主分支',wrap)
}
function addRefresh(){if($('sync-button'))return;const b=btn('同步公开版',async()=>{try{const active=session;const db=await online();if(!active||session!==active)return;work=rebaseWorkspace(work,db);selected='';changed();render();alert('已同步公开版，本地未发布草稿保留。')}catch(e){alert(e.message+'\n请先导出备份，人工核对后再同步。')} });$('collections').after(b);b.className='small';b.id='sync-button'}
function uploadPdf(r){const wrap=el('div'),file=el('input');file.type='file';file.accept='application/pdf,.pdf';const msg=el('p','error');wrap.append(el('p','note','PDF 暂存于本地，须填写来源和授权并列入发布才会提交。单份最多10MB。'),field('选择 PDF',file),msg);const b=btn('加入本地档案',async()=>{const active=session;if(!active)return;try{const f=file.files[0];if(!f||f.type!=='application/pdf'||f.size>10*1024*1024)throw Error('请选择10MB以内的PDF');const path='v2/media/'+newId()+'.pdf';const asset=await asDataUrl(f);if(session!==active)return;work.assets[path]=asset;r.url=path;r.type='文献';if(!r.title)r.title=f.name.replace(/\.pdf$/i,'');r.rights='pending';r.status='draft';changed();closeDialog();render()}catch(e){msg.textContent=e.message}},'primary');wrap.append(b);dialog('上传 PDF',wrap)}
async function init(identity){work=await getSaved(identity.id);if(!work){const db=await online();work={db:clone(db),baseline:db,assets:{}};changed()}else{validateShape(work.db);$('save-status').textContent='已恢复本地草稿'}addRefresh();render()}
function lock(reason='已退出登录。'){
 clearInterval(recheckTimer);recheckTimer=null;session=null;work=null;selected='';
 $('workspace').hidden=true;$('editor-actions').hidden=true;$('login-panel').hidden=false;
 $('people-management').hidden=true;$('dialog').close();$('dialog-content').replaceChildren();$('main').replaceChildren();$('records').replaceChildren();$('collections').replaceChildren();
 $('identity').textContent='';$('save-status').textContent='尚未登录';$('login-message').textContent=reason;
}
$('logout').onclick=async()=>{if(busy)return;await saveChain;lock();location.reload()}
async function recheck(){if(!session||busy)return;const active=session;try{const identity=await authorize(active.token);if(session===active&&identity.id!==active.identity.id)lock('身份变化，请重新登录。')}catch(e){if(session===active)lock('授权校验失败，编辑界面已锁定。'+e.message)}}
$('login-form').onsubmit=async e=>{
 e.preventDefault();if(session)return;const token=$('login-token').value.trim();$('login-token').value='';$('login-submit').disabled=true;$('login-message').textContent='正在核验账号与授权…';
 try{const identity=await authorize(token);session={identity,token};await init(identity);$('identity').textContent=identity.login+' · '+(identity.role==='owner'?'管理员':'编辑者');$('people-management').hidden=identity.role!=='owner';$('login-panel').hidden=true;$('workspace').hidden=false;$('editor-actions').hidden=false;$('login-message').textContent='';recheckTimer=setInterval(recheck,AUTH_RECHECK_MS)}
 catch(e){lock(e.message)}
 finally{$('login-submit').disabled=false}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)recheck()})

const externalLink=(label,url)=>{const a=el('a','',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a}
function activeOwner(){if(session?.identity.role!=='owner')throw Error('仅管理员可操作。');return session}
function managementAction(button,msg,action){
 if(busy)return
 busy=true;button.disabled=true;$('close-dialog').disabled=true
 Promise.resolve().then(action).catch(e=>{msg.className='error';msg.textContent=e.message}).finally(()=>{busy=false;button.disabled=false;$('close-dialog').disabled=false})
}
async function openPeople(){
 const active=activeOwner(),wrap=el('div'),msg=el('p','small','读取 GitHub 授权与规则…')
 wrap.append(msg);dialog('人员与权限',wrap)
 try{
  const request=await ownerRequest(active.token),policy=await readPolicy(request),protectedBranch=await verifyProtection(request)
  if(session!==active||!wrap.isConnected)return
  wrap.replaceChildren(el('p','note','管理员是仓库所有者；编辑者名单使用 GitHub 数字 ID。授权申请合并才生效。真实仓库访问权限还需在 GitHub 维护。'))
  const protection=panel('主分支保护',el('p',protectedBranch?'success':'error',protectedBranch?'检测到 update / deletion / non_fast_forward 规则已启用。请核实仅 Repository admin 可通过 PR 绕过。':'主分支缺少必要规则：暂不允许新增编辑者。'))
  protection.append(externalLink('GitHub 分支规则设置 ↗',settingsURL+'/rules'))
  const setup=el('details');setup.append(el('summary','','由 CMS 一次性建立主分支保护'))
  setup.append(el('p','small','需要另建仅限本仓库的 fine-grained PAT：Administration 读写、Contents 只读、Metadata 只读。只用于此次操作，不会存储。已有同名规则不同设置时不会覆盖。'))
  const secret=el('input');secret.type='password';secret.autocomplete='off';secret.placeholder='一次性管理员设置令牌'
  const setupMsg=el('p','small'),setupButton=btn('创建并核验规则',()=>managementAction(setupButton,setupMsg,async()=>{
   activeOwner();const token=secret.value.trim();secret.value=''
   if(!token)throw Error('请输入专用设置令牌。')
   if(!confirm('确认启用 main 主分支保护，仅仓库管理员可通过 PR 更新 main？'))return
   const rule=await setupProtection(token)
   setupMsg.className='success';setupMsg.textContent='规则已创建并核验：'+rule.name+'。请撤销此次设置令牌，再刷新授权管理。'
  }),'primary')
  setup.append(field('独立设置令牌',secret),setupButton,setupMsg);protection.append(setup);wrap.append(protection)
  const list=panel('已授权人员')
  list.append(el('p','','管理员：'+policy.owner.login+' · ID '+policy.owner.id))
  if(!policy.editors.length)list.append(el('p','small','目前没有普通编辑者。'))
  const opMsg=el('p','small')
  const propose=async next=>{
   activeOwner();const pr=await proposePolicy({token:active.token,original:policy,next})
   if(session!==active)return
   opMsg.className='success';opMsg.replaceChildren(document.createTextNode('授权申请已创建，合并后生效：'),externalLink('#'+pr.number+' ↗',pr.html_url),btn('在 CMS 审核',()=>openReviewDetail(pr.number)))
  }
  for(const editor of policy.editors){
   const row=el('div','manage-row');row.append(el('span','',editor.login+' · ID '+editor.id))
   const revoke=btn('取消名单授权',()=>managementAction(revoke,opMsg,async()=>{
    if(!confirm('取消 '+editor.login+' 的 CMS 授权？请同步在 GitHub 移除仓库协作者权限。'))return
    await propose({...policy,editors:policy.editors.filter(x=>x.id!==editor.id)})
   }),'danger');row.append(revoke);list.append(row)
  }
  list.append(externalLink('GitHub 仓库协作者设置（邀请 / 撤销实际访问）↗',settingsURL+'/access'));wrap.append(list)
  const login=el('input');login.placeholder='GitHub 用户名（不是邮箱）'
  const confirmProtection=el('input');confirmProtection.type='checkbox';const confirmLabel=el('label','check');confirmLabel.append(confirmProtection,el('span','','我已在 GitHub 核实仅管理员可绕过 main 规则，且该账号已接受仓库邀请。'))
  const add=btn('核验账号并创建授权申请',()=>managementAction(add,opMsg,async()=>{
   if(!protectedBranch||!confirmProtection.checked)throw Error('请先完成实际分支保护与协作者邀请。')
   const user=await lookupEditor(request,login.value.trim())
   if(policy.editors.some(e=>e.id===user.id))throw Error('该账号已经在名单中。')
   if(!confirm('授权 '+user.login+'（GitHub ID '+user.id+'）成为编辑者？'))return
   await propose({...policy,editors:[...policy.editors,user]})
  }),'primary');add.disabled=!protectedBranch
  wrap.append(panel('新增编辑者',el('p','small','先在 GitHub 邀请，并等待对方接受；外部协作者需用仅勾选 public_repo 的短期 classic PAT；此令牌涉及其全部有权访问的公开仓库，建议使用专门的协作账号。不要共享管理员令牌。'),field('GitHub 用户名',login),confirmLabel,add),opMsg,btn('刷新名单及保护状态',openPeople))
 }catch(e){msg.className='error';msg.textContent=e.message}
}
async function openReviewCenter(){
 const active=session;if(!active)return
 const wrap=el('div'),msg=el('p','small','正在读取审核记录…');wrap.append(msg);dialog('审核管理',wrap)
 try{
  const request=api(active.token),all=await listReviews(request)
  if(session!==active||!wrap.isConnected)return
  const rows=active.identity.role==='owner'?all:all.filter(p=>p.user.id===active.identity.id)
  const filters=el('div','upload-row'),list=el('div','review-list')
  const draw=filter=>{
   list.replaceChildren()
   const matching=rows.filter(p=>filter==='全部'||statusOf(p)===filter)
   for(const p of matching){
    const row=el('div','manage-row review-row'),info=el('div')
    info.append(el('strong','','#'+p.number+' '+p.title),el('p','small',statusOf(p)+' · '+p.user.login+' · '+(p.updated_at||'').slice(0,10)))
    row.append(info,btn('查看',()=>openReviewDetail(p.number)));list.append(row)
   }
   if(!matching.length)list.append(el('p','small','没有符合条件的审核记录。'))
  }
  for(const f of ['待审核','已发布','已关闭 / 退回','全部'])filters.append(btn(f+' ('+rows.filter(p=>f==='全部'||statusOf(p)===f).length+')',()=>draw(f)))
  wrap.replaceChildren(el('p','note','普通编辑者只查看自己的审核记录；管理员可查看全部。已合并表示内容已进入 main，Pages 部署还需要时间。'),filters,list,btn('刷新',openReviewCenter));draw('待审核')
 }catch(e){msg.className='error';msg.textContent=e.message}
}
async function openReviewDetail(number){
 const active=session;if(!active)return
 const wrap=el('div'),msg=el('p','small','加载申请及完整文件清单…');wrap.append(btn('← 审核列表',openReviewCenter),msg);dialog('审核详情 #'+number,wrap)
 try{
  const request=api(active.token),d=await reviewDetails(request,number),p=d.pr
  if(session!==active||!wrap.isConnected)return
  if(active.identity.role!=='owner'&&p.user.id!==active.identity.id)throw Error('只能查看自己的审核记录。')
  wrap.replaceChildren(btn('← 审核列表',openReviewCenter),el('h2','',p.title),el('p','small',statusOf(p)+' · 提交人 '+p.user.login),externalLink('在 GitHub 查看完整申请、文件和历史对话 ↗',p.html_url))
  if(d.type==='content'&&d.changes.length){
   const change=panel('档案变更')
   for(const [op,k,title] of d.changes)change.append(el('p','',op+' · '+titles[k]+' · '+title))
   wrap.append(change)
  }
  if(d.type==='access'&&d.before&&d.after){
   wrap.append(panel('人员名单变更',el('p','','原名单：'+(d.before.editors.map(e=>e.login).join('、')||'无')),el('p','','拟生效名单：'+(d.after.editors.map(e=>e.login).join('、')||'无'))))
  }
  const files=panel('文件清单 · '+d.files.length+' 项')
  for(const f of d.files){
   const detail=el('details');detail.append(el('summary','',f.status+' · '+f.filename))
   if(f.patch)detail.append(el('pre','review-patch',f.patch))
   if(/\.(?:jpg|jpeg|png|webp|gif)$/i.test(f.filename)){
    const image=el('img','review-image');image.alt=f.filename;image.loading='lazy';image.src='https://raw.githubusercontent.com/'+p.head.repo.full_name+'/'+p.head.sha+'/'+f.filename;detail.append(image)
   }
   detail.append(externalLink('在 GitHub 查看此版本文件 ↗','https://github.com/'+p.head.repo.full_name+'/blob/'+p.head.sha+'/'+f.filename));files.append(detail)
  }
  wrap.append(files)
  if(p.state!=='open'){wrap.append(el('p','note','此申请已结束。请在 GitHub 查看合并记录或退回原因。'));return}
  if(!d.fresh||!d.eligible||p.draft)wrap.append(el('p','error','该申请已过期、作者不在现行授权名单或仍为草稿。请退回后同步公开版、重新提交。'))
  if(active.identity.role==='owner'){
   const agree=el('input');agree.type='checkbox';const label=el('label','check');label.append(agree,el('span','','我已检查全部文件、变更内容与公开授权，确认合并发布。'))
   const result=el('p','small'),merge=btn('审核通过 · 合并发布',()=>managementAction(merge,result,async()=>{
    if(!agree.checked)throw Error('请先确认审核结果。')
    if(!confirm('确认将此审核申请合并至正式公开分支？'))return
    await mergeReview({token:active.token,number,expectedSha:p.head.sha,expectedBase:d.head})
    result.className='success';result.textContent='已合并至 main。等待 GitHub Pages 部署后，请同步公开版。';await openReviewCenter()
   }),'primary');merge.disabled=!d.fresh||!d.eligible||p.draft||p.mergeable!==true
   const reason=el('textarea');reason.rows=3;reason.placeholder='填写需要修改的内容及原因'
   const back=btn('退回并关闭申请',()=>managementAction(back,result,async()=>{
    if(!confirm('确认退回本申请？申请将保留在 GitHub 记录中。'))return
    await returnReview({token:active.token,number,expectedSha:p.head.sha,reason:reason.value})
    await openReviewCenter()
   }),'danger')
   wrap.append(panel('管理员审核',label,merge,field('退回原因（公开可见）',reason),back,result))
  }else wrap.append(el('p','note','等待管理员审核；请查看 GitHub 申请中的反馈。'))
 }catch(e){msg.className='error';msg.textContent=e.message;if(!msg.isConnected)wrap.append(msg);wrap.append(externalLink('在 GitHub 人工检查申请 ↗','https://github.com/zcl52500-arch/youth-from-vocational-schools/pull/'+number))}
}
$('people-management').onclick=()=>openPeople()
$('review-center').onclick=()=>openReviewCenter()

function openBulkImport(){
 const active=session;if(!active||busy)return
 const wrap=el('div','article-import')
 const files=el('input');files.type='file';files.multiple=true;files.accept='.docx,.md,.markdown,.txt'
 const category=el('select'),options=work.db.categories.map(c=>[c.id,c.title])
 for(const [value,title] of options)category.append(new Option(title,value))
 category.value=options.some(([id])=>id==='archive')?'archive':options[0]?.[0]||''
 const topic=el('input');topic.placeholder='例如：十周年人物访谈（选填）'
 const year=el('input');year.type='number';year.min=1900;year.max=2100;year.placeholder='不确定则留空'
 const source=el('textarea');source.rows=2;source.placeholder='例如：HOPE学堂团队访谈原稿。勿在此填写不宜公开的个人资料。'
 const msg=el('p','small',''),review=el('div','import-review'),rows=[]
 const controls=el('div','split');controls.append(field('统一默认栏目',category),field('统一历史年份（选填）',year))
 const settings=panel('批量设置',controls,field('统一主题（选填）',topic),field('资料来源（选填，发布时公开）',source))
 const list=el('div','import-list'),count=el('p','small'),errors=el('div')
 const save=btn('加入选中的本地草稿',()=>managementAction(save,msg,async()=>{
  if(session!==active||!wrap.isConnected)return
  const result=createImportedDrafts(work.db,rows,newId,work.importHistory||{})
  if(!result.records.length)throw Error('没有可导入的新文章。请检查选择项和重复提醒。')
  rows.length=0;work.db.content.unshift(...result.records);work.importHistory={...(work.importHistory||{}),...result.metadata}
  changed();await saveChain
  if(session!==active)return
  const note=(result.skipped.length?'；另跳过 '+result.skipped.length+' 篇重复文章':'')
  kind='content';selected=result.records[0].id;$('search').value='';render()
  // Storage failure is explicitly reported; drafts remain in memory for backup.
  if($('save-status').textContent.startsWith('保存失败')){msg.className='error';msg.textContent='已加入内存中的 '+result.records.length+' 篇草稿，但浏览器保存失败。请立即关闭窗口并导出备份，不要刷新。';save.disabled=true;rows.length=0;return}
  closeDialog();alert('已导入 '+result.records.length+' 篇本地草稿'+note+'。请逐篇核对原稿、栏目、授权并添加图片；没有提交或发布任何资料。')
 }),'primary')
 save.disabled=true
 function updateCount(){
  const n=rows.filter(r=>r.selected).length
  count.textContent='成功解析 '+rows.length+' 篇；选中 '+n+' 篇。未选中或重复文件不会导入。'
  save.disabled=!n
 }
 function settingsTo(row){row.category=category.value;row.topic=topic.value;row.source=source.value;row.year=year.value}
 function duplicateLabel(row){return duplicateOf(row,recordsWithImportHistory(work.db,work.importHistory||{}))}
 function redraw(){
  list.replaceChildren()
  for(const row of rows){
   const card=el('section','import-row')
   const label=el('label','check'),check=el('input');check.type='checkbox';check.checked=row.selected
   label.append(check,el('strong','',row.fileName))
   const title=el('input');title.value=row.title
   const select=el('select');for(const [v,t] of options)select.append(new Option(t,v));select.value=row.category
   const info=el('p','small'),override=el('label','check'),allow=el('input');allow.type='checkbox';allow.checked=!!row.allowSameTitle
   override.append(allow,el('span','','确认是不同文章，允许相同标题'));override.hidden=true
   function refreshDuplicate(){
    const d=duplicateLabel(row),prior=rows.slice(0,rows.indexOf(row)).filter(r=>r.selected)
    const within=duplicateOf(row,prior),dupe=d?.kind==='exact'?d:within?.kind==='exact'?within:d||within
    info.className=dupe?'error':'small'
    info.textContent=dupe?(dupe.kind==='exact'?'检测到相同文件或正文，将跳过：':'标题与现有记录相同：')+(dupe.record.title||dupe.record.fileName):row.blocks.length+' 个内容块 · '+row.blocks.map(b=>b.text.length).reduce((a,b)=>a+b,0)+' 字符'
    override.hidden=dupe?.kind!=='title'
    check.disabled=dupe?.kind==='exact'
    if(dupe?.kind==='exact'||(dupe?.kind==='title'&&!allow.checked)){row.selected=false;check.checked=false}
   }
   check.onchange=()=>{row.selected=check.checked;redraw()}
   allow.onchange=()=>{row.allowSameTitle=allow.checked;row.selected=allow.checked;redraw()}
   title.oninput=()=>{row.title=title.value;refreshDuplicate();updateCount()}
   select.onchange=()=>row.category=select.value
   card.append(label,field('文章标题',title),field('所属栏目',select),info,override)
   if(row.warnings.length){const warning=el('ul','import-warnings');for(const w of row.warnings)warning.append(el('li','',w));card.append(warning)}
   const details=el('details');details.append(el('summary','','核对正文与小标题'))
   const preview=el('div','import-text-preview');for(const b of row.blocks)preview.append(el(b.type==='heading'?'h3':'p','',b.text));details.append(preview);card.append(details)
   list.append(card);refreshDuplicate()
  }
  updateCount()
 }
 const apply=btn('将批量设置应用至所有解析成功的文章',()=>{for(const row of rows)settingsTo(row);redraw()})
 settings.append(apply)
 const parse=btn('解析所选文件',()=>managementAction(parse,msg,async()=>{
  if(session!==active||!wrap.isConnected)return
  const input=[...files.files]
  if(!input.length)throw Error('请先选择访谈或文章文件。')
  if(input.length>MAX_FILES||input.reduce((s,f)=>s+f.size,0)>MAX_BATCH_BYTES||input.some(f=>f.size>MAX_FILE_BYTES))throw Error('每批最多 50 份、合计 80MB，每份最多 20MB。请分批或压缩原文件。')
  rows.length=0;errors.replaceChildren();list.replaceChildren();save.disabled=true
  const defaults={category:category.value,topic:topic.value,source:source.value,year:year.value};let total=0;files.disabled=true;apply.disabled=true;review.hidden=true
  try{for(const [i,f] of input.entries()){
   msg.className='small';msg.textContent='正在解析 '+(i+1)+' / '+input.length+' · '+f.name
   try{
    const row=await parseArticle(f)
    if(session!==active||!wrap.isConnected||!$('dialog').open)return
    const size=row.blocks.reduce((n,b)=>n+b.text.length,0)
    if(total+size>MAX_BATCH_TEXT)throw Error('本批累计正文超过 200 万字，请在下一批导入此文件。')
    total+=size;row.selected=!duplicateOf(row,[...recordsWithImportHistory(work.db,work.importHistory||{}),...rows]);Object.assign(row,defaults);rows.push(row)
   }catch(e){errors.append(el('p','error',f.name+'：'+e.message))}
  }}finally{files.disabled=false;apply.disabled=false}
  msg.textContent='文件解析完成。请检查每篇标题、栏目及警告，再选择导入。'
  review.hidden=false;redraw()
 }),'primary')
 const all=btn('全选不重复文章',()=>{for(const row of rows)row.selected=!duplicateLabel(row)&&!row.allowSameTitle;redraw()})
 const none=btn('取消全选',()=>{for(const row of rows)row.selected=false;redraw()})
 const actions=el('div','upload-row');actions.append(all,none)
 review.hidden=true;review.append(count,actions,list,save)
 wrap.append(el('p','note','每个文件生成一篇人物故事草稿；不使用 AI 改写，不上传原文到服务器，不会立即公开。支持 Word (.docx)、Markdown (.md/.markdown) 和 UTF-8 文本 (.txt)。Word 内嵌图片及复杂样式不自动导入，可在文章编辑器补充。'),field('批量选择文章文件（最多50份）',files),settings,parse,msg,errors,review)
 files.onchange=()=>{rows.length=0;review.hidden=true;list.replaceChildren();errors.replaceChildren();save.disabled=true;msg.textContent='已选择 '+files.files.length+' 个文件，请点击解析。'}
 dialog('批量导入文章 · 本地草稿',wrap)
}
$('bulk-import').onclick=openBulkImport
