import {deployment,requirePublicationTarget} from '../v2/deployment.mjs'
const apiRoot='https://api.github.com'
const target=deployment.repo
const ownerId=234515070
export const AUTH_RECHECK_MS=120000
const decode=value=>new TextDecoder().decode(Uint8Array.from(atob(value.replace(/\s/g,'')),c=>c.charCodeAt(0)))
export function authorizeIdentity(user,repository,policy){
 if(!user||!Number.isSafeInteger(user.id)||typeof user.login!=='string')throw Error('无法核验 GitHub 身份。')
 if(repository?.full_name?.toLowerCase()!==target.toLowerCase()||repository?.owner?.id!==ownerId)throw Error('发布仓库身份不匹配。')
 if(!policy||policy.version!==1||policy.owner?.id!==ownerId||!Array.isArray(policy.editors))throw Error('授权名单无效，请联系管理员。')
 const owner=user.id===ownerId
 const editor=policy.editors.some(e=>Number.isSafeInteger(e.id)&&e.id===user.id)
 if(!owner&&!editor)throw Error('该 GitHub 账号未获管理员授权。请联系 HOPE 学堂管理员。')
 if(repository.permissions?.push!==true)throw Error('该 GitHub 账号没有此仓库的写入权限。')
 if(owner&&repository.permissions?.admin!==true)throw Error('无法核验仓库管理员权限。')
 return Object.freeze({id:user.id,login:user.login,role:owner?'owner':'editor'})
}
export async function authorize(token,{fetcher=fetch}={}){
 requirePublicationTarget(target,deployment.branch)
 if(typeof token!=='string'||!token.trim())throw Error('请输入个人访问令牌。')
 async function read(path){
  const resp=await fetcher(apiRoot+path,{cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}})
  if(!resp.ok)throw Error('GitHub 验证失败（'+resp.status+'），请检查令牌是否有效和授权范围。')
  return resp.json()
 }
 const user=await read('/user')
 // Fetch the active allowlist from main, never from a user-controlled draft branch.
 const repository=await read('/repos/'+target)
 const raw=await read('/repos/'+target+'/contents/admin/access.json?ref='+encodeURIComponent(deployment.branch))
 if(raw.encoding!=='base64'||typeof raw.content!=='string')throw Error('授权名单无法读取。')
 let policy;try{policy=JSON.parse(decode(raw.content))}catch{throw Error('授权名单无法解析。')}
 const identity=authorizeIdentity(user,repository,policy)
 if(identity.role==='editor'){
  const rules=await read('/repos/'+target+'/rules/branches/'+encodeURIComponent(deployment.branch))
  if(!Array.isArray(rules)||!['update','deletion','non_fast_forward'].every(type=>rules.some(rule=>rule.type===type)))throw Error('正式发布分支尚未具备必要保护，编辑者登录暂未开放。')
 }
 return identity
}
