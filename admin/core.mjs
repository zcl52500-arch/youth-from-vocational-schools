import {refs,publicData,isPublic,filePattern,types,archiveTypes} from '../v2/model.mjs'
export const layouts={single:'单张大图',double:'双图并列',triple:'三图并列',grid:'网格相册',text:'图文混排',carousel:'滑动相册'}
export const clone=x=>JSON.parse(JSON.stringify(x))
export const newId=()=>crypto.randomUUID()
export const galleryIds=r=>[...(r.cover?[r.cover]:[]),...(r.groups||[]).flatMap(g=>g.images||[]),...(r.blocks||[]).flatMap(b=>b.type==='gallery'?b.images||[]:[])]
export function editableBlocks(r){
 if(Array.isArray(r.blocks))return clone(r.blocks)
 return [...(r.body?[{type:'text',text:r.body}]:[]),...(r.groups||[]).map(g=>({type:'gallery',layout:g.layout||'grid',images:[...(g.images||[])],text:g.text||''}))]
}
export function validateShape(db){
 if(!db||db.version!==2||!Array.isArray(db.categories))throw Error('不是 V2 数据文件')
 const ids=new Set()
 for(const k of refs){
  if(!Array.isArray(db[k]))throw Error('缺少 '+k+' 集合')
  for(const r of db[k]){
   if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id))throw Error('无效或重复 ID：'+r?.id)
   ids.add(r.id)
  }
 }
 return true
}
export function preparePublication(workspace){
 const db=clone(workspace.db);validateShape(db)
 const publicIds=Object.fromEntries(refs.map(k=>[k,new Set(db[k].filter(isPublic).map(r=>r.id))]))
 const errors=[]
 for(const k of refs)for(const r of db[k].filter(isPublic)){
  const label=r.title||r.id
  if(!r.title?.trim())errors.push(label+'：缺少标题')
  if(!r.source?.trim())errors.push(label+'：缺少来源说明')
  if(r.year!==undefined&&(!Number.isInteger(r.year)||r.year<1900||r.year>2100))errors.push(label+'：年份无效')
  if(k==='events'&&(!Number.isInteger(r.year)||r.year<2016||r.year>2026))errors.push(label+'：时间线年份必须在2016—2026之间')
  if(k==='content'){
   if(!db.categories.some(c=>c.id===r.category))errors.push(label+'：栏目无效')
   if(!Object.hasOwn(types,r.type))errors.push(label+'：内容类型无效')
  }
  if(r.url&&!/^https:\/\//i.test(r.url)&&!filePattern.test(r.url))errors.push(label+'：链接应为 HTTPS 或有效素材路径')
  if((k==='media'||k==='documents')&&!archiveTypes.includes(r.type))errors.push(label+'：资料类型无效')
  if((k==='media'||k==='documents')&&!r.url)errors.push(label+'：缺少文件或原始链接')
  for(const f of ['date','firstPublishedAt'])if(r[f]&&!/^\d{4}-\d{2}-\d{2}$/.test(r[f]))errors.push(label+'：'+f+' 应为 YYYY-MM-DD')
  for(const id of galleryIds(r))if(!publicIds.media.has(id)||db.media.find(m=>m.id===id)?.type!=='图片')errors.push(label+'：引用的图片尚未获准公开或不存在：'+id)
  for(const b of r.blocks||[])if(!['text','heading','quote','gallery'].includes(b.type)||(b.type==='gallery'&&(!Object.hasOwn(layouts,b.layout)||!b.images?.length)))errors.push(label+'：存在无效或空图片块')
  for(const ref of refs)for(const id of r[ref]||[])if(!publicIds[ref].has(id))errors.push(label+'：关联资料尚未公开或不存在：'+id)
 }
 if(errors.length)throw Error(errors.join('\n'))
 const result=publicData(db)
 // Only approved records and their public media are included; no draft data or local notes.
 const allowed=new Set(['id','title','rights','status','type','category','topic','summary','body','date','year','projects','events','source','content','documents','people','media','url','display','caption','credit','location','cover','groups','blocks','themeIds','firstPublishedAt'])
 for(const k of refs)result[k]=result[k].map(r=>Object.fromEntries(Object.entries(r).filter(([key])=>allowed.has(key))))
 const assets={};for(const k of ['media','documents'])for(const r of result[k])for(const path of [r.url,r.display])if(path&&workspace.assets[path]){
  if(!filePattern.test(path)||typeof workspace.assets[path]!=='string'||!/^data:(image\/(jpeg|png|webp|gif)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(workspace.assets[path]))throw Error('非法文件：'+path)
  assets[path]=workspace.assets[path]
 }
 return {data:result,assets}
}
export function summaryForPublication(oldDb,newDb){
 const changes=[]
 for(const k of refs){
  for(const r of newDb[k]){const old=oldDb[k].find(x=>x.id===r.id);if(!old)changes.push(['新增',k,r.title]);else if(JSON.stringify(old)!==JSON.stringify(r))changes.push(['更新',k,r.title])}
  for(const r of oldDb[k])if(!newDb[k].some(x=>x.id===r.id))changes.push(['撤回',k,r.title])
 }
 return changes
}
export const sameDb=(a,b)=>JSON.stringify(a)===JSON.stringify(b)

export function rebaseWorkspace(work,online){
 validateShape(online)
 const next=clone(work);next.baseline=clone(online)
 for(const k of refs){
  const old=new Map(work.baseline[k].map(r=>[r.id,r])),local=new Map(work.db[k].map(r=>[r.id,r])),remote=new Map(online[k].map(r=>[r.id,r]))
  const ids=new Set([...remote.keys(),...local.keys(),...old.keys()])
  next.db[k]=[]
  for(const id of ids){
   const a=old.get(id),b=local.get(id),c=remote.get(id),eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y)
   let chosen
   if(eq(a,b))chosen=c
   else if(eq(a,c)||eq(b,c))chosen=b
   else if(!c&&b&&!isPublic(b))chosen=b
   else throw Error('共同修改冲突：'+(b?.title||c?.title||id))
   if(chosen)next.db[k].push(clone(chosen))
  }
 }
 next.db.categories=clone(online.categories)
 const remotePaths=new Set([...online.media,...online.documents].flatMap(r=>[r.url,r.display]).filter(Boolean))
 for(const path of Object.keys(next.assets))if(remotePaths.has(path))delete next.assets[path]
 return next
}
