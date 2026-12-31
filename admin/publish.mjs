import {sameDb} from './core.mjs'
import {deployment} from '../v2/deployment.mjs'
const repo=deployment.repo, base='https://api.github.com/repos/'+repo
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)))
export async function submitReview({token,baseline,publication,onProgress=()=>{}}){
 if(!token?.trim())throw Error('请输入 GitHub 临时授权码')
 async function api(path,method='GET',payload){
  const response=await fetch(base+path,{method,cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(payload?{'Content-Type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{})})
  const data=await response.json()
  if(!response.ok)throw Error('GitHub '+response.status+'：'+(data.message||'请求失败'))
  return data
 }
 onProgress('正在检查主分支及公开数据…')
 const head=(await api('/git/ref/heads/'+deployment.branch)).object.sha
 const current=await api('/contents/data/exhibition.json?ref='+head)
 if(!sameDb(JSON.parse(decode(current.content)),baseline))throw Error('线上档案已有其他更新。请先备份本地工作，重新读取线上版本；本次没有写入。')
 const parent=await api('/git/commits/'+head)
 const entries=[{path:'data/exhibition.json',mode:'100644',type:'blob',content:JSON.stringify(publication.data,null,2)+'\n'}]
 let count=0
 for(const [path,dataUrl] of Object.entries(publication.assets)){
  onProgress('上传已授权素材 '+(++count)+' / '+Object.keys(publication.assets).length)
  const blob=await api('/git/blobs','POST',{content:dataUrl.split(',')[1],encoding:'base64'})
  entries.push({path,mode:'100644',type:'blob',sha:blob.sha})
 }
 const tree=await api('/git/trees','POST',{base_tree:parent.tree.sha,tree:entries})
 const commit=await api('/git/commits','POST',{message:'Update reviewed HOPE exhibition records',tree:tree.sha,parents:[head]})
 const branch='cms/review-'+Date.now()+'-'+crypto.randomUUID().slice(0,8)
 // Re-check base before creating the proposal. Never modify main.
 if((await api('/git/ref/heads/'+deployment.branch)).object.sha!==head)throw Error('主分支刚刚更新，已停止提交；请重新读取公开版。')
 await api('/git/refs','POST',{ref:'refs/heads/'+branch,sha:commit.sha})
 onProgress('已创建待审核分支，正在申请合并…')
 try{
  return await api('/pulls','POST',{title:'数字档案内容更新',head:branch,base:deployment.branch,body:'由 HOPE 档案管理工具提交的公开资料更新。请审核数据、图片及授权后再合并；本操作没有修改 main。'})
 }catch(e){throw Error(e.message+'\n已创建分支 '+branch+'；可在 GitHub 手动创建 PR，请勿重复提交。')}
}
