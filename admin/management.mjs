import {deployment} from '../v2/deployment.mjs'
import {authorize} from './auth.mjs'
import {validateShape,preparePublication,sameDb,summaryForPublication} from './core.mjs'
import {filePattern} from '../v2/model.mjs'
const repo=deployment.repo, branch=deployment.branch, root='/repos/'+repo
export const settingsURL='https://github.com/'+repo+'/settings'
export const ownerId=234515070
export const decodeJSON=data=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(data.content.replace(/\s/g,'')),c=>c.charCodeAt(0))))
export function api(token,fetcher=fetch){
 return async(path,method='GET',payload)=>{
  const response=await fetcher('https://api.github.com'+path,{method,cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(payload!==undefined?{'Content-Type':'application/json'}:{})},...(payload!==undefined?{body:JSON.stringify(payload)}:{})})
  if(response.status===204)return null
  const data=await response.json()
  if(!response.ok)throw Error('GitHub '+response.status+'：'+(data.message||'请求失败'))
  return data
 }
}
export const mainHead=async request=>(await request(root+'/git/ref/heads/'+branch)).object.sha
export const readPolicy=async(request,ref=branch)=>decodeJSON(await request(root+'/contents/admin/access.json?ref='+encodeURIComponent(ref)))
export const readData=async(request,ref=branch)=>decodeJSON(await request(root+'/contents/data/exhibition.json?ref='+encodeURIComponent(ref)))
export const requiredRules=['update','deletion','non_fast_forward']
export const rulesPresent=rules=>Array.isArray(rules)&&requiredRules.every(type=>rules.some(r=>r.type===type))
export function secureRuleset(rule){
 const actors=rule?.bypass_actors
 return rule?.enforcement==='active'&&rule?.target==='branch'&&rule.conditions?.ref_name?.include?.includes('refs/heads/'+branch)&&!(rule.conditions?.ref_name?.exclude||[]).length&&rulesPresent(rule.rules)&&Array.isArray(actors)&&actors.length===1&&actors[0].actor_type==='RepositoryRole'&&actors[0].actor_id===5&&actors[0].bypass_mode==='pull_request'
}
export function ruleConfig(){return {name:'HOPE CMS · main administrator only',target:'branch',enforcement:'active',bypass_actors:[{actor_id:5,actor_type:'RepositoryRole',bypass_mode:'pull_request'}],conditions:{ref_name:{include:['refs/heads/'+branch],exclude:[]}},rules:[{type:'update'},{type:'deletion'},{type:'non_fast_forward'}]}}
export async function ownerRequest(token,fetcher=fetch){
 const identity=await authorize(token,{fetcher})
 if(identity.role!=='owner'||identity.id!==ownerId)throw Error('仅仓库所有者可执行此操作。')
 return api(token,fetcher)
}
export async function verifyProtection(request){
 const rules=await request(root+'/rules/branches/'+branch)
 return rulesPresent(rules)
}
// Optional one-time setup uses the owner's separate Administration Read/Write token.
export async function setupProtection(token,fetcher=fetch){
 const request=await ownerRequest(token,fetcher)
 const lists=await request(root+'/rulesets?includes_parents=false&per_page=100')
 const matches=lists.filter(r=>r.name===ruleConfig().name)
 if(matches.length>1)throw Error('发现同名保护规则，请到 GitHub 手动核对。')
 let existing=matches.length?await request(root+'/rulesets/'+matches[0].id):null
 if(existing&&!secureRuleset(existing))throw Error('已存在同名但设置不同的规则；为避免覆盖现有安全设置，请在 GitHub 手动核对。')
 if(!existing)existing=await request(root+'/rulesets','POST',ruleConfig())
 const confirmed=await request(root+'/rulesets/'+existing.id)
 if(!secureRuleset(confirmed)||!await verifyProtection(request))throw Error('保护规则尚未通过检查，请在 GitHub 核对。')
 return confirmed
}
export async function lookupEditor(request,login){
 if(!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(login))throw Error('请输入有效 GitHub 用户名。')
 const u=await request('/users/'+encodeURIComponent(login))
 if(u.type!=='User'||!Number.isSafeInteger(u.id)||u.id===ownerId)throw Error('请选择普通 GitHub 用户账号。')
 return {id:u.id,login:u.login}
}
export function validatePolicy(policy){
 if(policy?.version!==1||policy.owner?.id!==ownerId||policy.owner?.login!=='zcl52500-arch'||!Array.isArray(policy.editors)||Object.keys(policy).sort().join(',')!=='editors,owner,version'||Object.keys(policy.owner).sort().join(',')!=='id,login')throw Error('授权名单格式无效。')
 const seen=new Set([ownerId])
 for(const e of policy.editors){if(!Number.isSafeInteger(e.id)||e.id<=0||seen.has(e.id)||typeof e.login!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(e.login)||Object.keys(e).sort().join(',')!=='id,login')throw Error('授权名单存在无效账号。');seen.add(e.id)}
 return policy
}
export async function proposePolicy({token,original,next,fetcher=fetch}){
 validatePolicy(next)
 const request=await ownerRequest(token,fetcher),head=await mainHead(request),current=await readPolicy(request,head)
 if(!sameDb(current,original))throw Error('授权名单已有变化，请刷新后再操作。')
 const added=next.editors.filter(e=>!current.editors.some(x=>x.id===e.id))
 if(added.length&&!await verifyProtection(request))throw Error('主分支保护尚未启用，不能新增编辑者。')
 for(const e of added){const permission=await request(root+'/collaborators/'+encodeURIComponent(e.login)+'/permission');if(permission.user?.id!==e.id||permission.permission!=='write')throw Error('账号 '+e.login+' 尚未接受普通写入权限邀请，或权限过高。')}
 if(sameDb(current,next))throw Error('授权名单没有变更。')
 const parent=await request(root+'/git/commits/'+head)
 const tree=await request(root+'/git/trees','POST',{base_tree:parent.tree.sha,tree:[{path:'admin/access.json',mode:'100644',type:'blob',content:JSON.stringify(next,null,2)+'\n'}]})
 const commit=await request(root+'/git/commits','POST',{message:'Update CMS editor authorization',tree:tree.sha,parents:[head]})
 const ref='cms/access-'+Date.now()+'-'+crypto.randomUUID().slice(0,8)
 if(await mainHead(request)!==head)throw Error('主分支已经变化，请重新操作。')
 await request(root+'/git/refs','POST',{ref:'refs/heads/'+ref,sha:commit.sha})
 return request(root+'/pulls','POST',{title:'CMS 人员授权更新',head:ref,base:branch,body:'由仓库所有者提交的授权名单调整；合并后生效。同步在 GitHub Settings → Collaborators 管理真实仓库访问权限。'})
}
export function isCMS(pr){
 return pr?.base?.ref===branch&&pr?.head?.repo?.full_name?.toLowerCase()===repo.toLowerCase()&&/^cms\/(review|access)-[\w-]+$/.test(pr.head.ref)
}
export const statusOf=pr=>pr.merged_at||pr.merged?'已发布':pr.state==='open'?'待审核':'已关闭 / 退回'
export async function listReviews(request){
 const all=[]
 for(let page=1;page<=10;page++){
  const batch=await request(root+'/pulls?state=all&base='+branch+'&sort=updated&direction=desc&per_page=100&page='+page)
  if(!Array.isArray(batch))throw Error('审核列表无效。')
  all.push(...batch.filter(isCMS))
  if(batch.length<100)break
 }
 return all
}
export function reviewType(pr,files){
 if(!isCMS(pr))throw Error('非本仓库 CMS 审核申请。')
 if(!files.length||files.length!==pr.changed_files)throw Error('无法获得完整文件清单，请在 GitHub 人工审核。')
 if(pr.head.ref.startsWith('cms/access-')){
  if(pr.user.id!==ownerId||files.length!==1||files[0].filename!=='admin/access.json'||files[0].status!=='modified')throw Error('授权变更必须由所有者提交，且只能修改授权名单。')
  return 'access'
 }
 if(!files.some(f=>f.filename==='data/exhibition.json'&&f.status==='modified')||files.some(f=>f.filename==='data/exhibition.json'?f.status!=='modified':!filePattern.test(f.filename)||f.status!=='added'))throw Error('包含非档案文件、覆盖或删除素材；不能在 CMS 自动合并，请人工检查。')
 return 'content'
}
export async function reviewDetails(request,number){
 if(!Number.isSafeInteger(number)||number<1)throw Error('无效 PR 编号。')
 const pr=await request(root+'/pulls/'+number)
 if(!isCMS(pr))throw Error('非本仓库 CMS 审核申请。')
 const files=[]
 for(let page=1;page<=30;page++){
  const batch=await request(root+'/pulls/'+number+'/files?per_page=100&page='+page)
  files.push(...batch)
  if(batch.length<100)break
 }
 const type=reviewType(pr,files),head=await mainHead(request)
 if(pr.state!=='open')return {pr,files,type,head,changes:[],fresh:false,eligible:false}
 const commit=await request(root+'/git/commits/'+pr.head.sha)
 const fresh=commit.parents?.length===1&&commit.parents[0].sha===head
 const policy=validatePolicy(await readPolicy(request,head))
 const eligible=pr.user.id===ownerId||policy.editors.some(e=>e.id===pr.user.id)
 let changes=[],before,after
 if(type==='access'){
  before=policy;after=validatePolicy(await readPolicy(request,pr.head.sha))
  if(after.editors.some(e=>!before.editors.some(x=>x.id===e.id))&&!await verifyProtection(request))throw Error('主分支保护尚未开启，不允许合并新增授权。')
 }else{
  before=await readData(request,head);after=await readData(request,pr.head.sha)
  validateShape(after)
  const prepared=preparePublication({db:after,assets:{}}).data
  if(!sameDb(prepared,after))throw Error('申请含不应公开或非标准字段。')
  const referenced=new Set([...after.media,...after.documents].flatMap(r=>[r.url,r.display]))
  if(files.some(f=>f.filename!=='data/exhibition.json'&&!referenced.has(f.filename)))throw Error('申请含未关联到公开档案的素材。')
  changes=summaryForPublication(before,after)
 }
 return {pr,files,type,head,changes,fresh,eligible,before,after}
}
export async function mergeReview({token,number,expectedSha,expectedBase,fetcher=fetch}){
 const request=await ownerRequest(token,fetcher)
 const review=await reviewDetails(request,number)
 if(review.pr.state!=='open'||review.pr.draft||!review.fresh||!review.eligible||review.pr.head.sha!==expectedSha||review.head!==expectedBase)throw Error('申请或主分支已变化、作者未获授权，或基线已过期。请重新审核；旧申请请退回重新提交。')
 if(review.pr.mergeable!==true)throw Error('GitHub 尚未确认可以合并，请刷新审核详情。')
 if(await mainHead(request)!==expectedBase)throw Error('主分支已变化，请重新审核。')
 const result=await request(root+'/pulls/'+number+'/merge','PUT',{sha:expectedSha,merge_method:'merge',commit_title:'审核发布 #'+number})
 if(!result.merged)throw Error(result.message||'合并未成功。')
 return result
}
export async function returnReview({token,number,expectedSha,reason,fetcher=fetch}){
 if(!reason?.trim())throw Error('请填写退回原因。')
 const request=await ownerRequest(token,fetcher),pr=await request(root+'/pulls/'+number)
 if(!isCMS(pr)||pr.state!=='open'||pr.head.sha!==expectedSha)throw Error('申请已变化，请刷新。')
 await request(root+'/issues/'+number+'/comments','POST',{body:'审核退回：'+reason.trim()+'\n请保存本地稿件，必要时同步公开版，再提交新审核申请。'})
 return request(root+'/pulls/'+number,'PATCH',{state:'closed'})
}
