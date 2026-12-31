import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {ruleConfig,secureRuleset,rulesPresent,validatePolicy,reviewType,statusOf,mergeReview,reviewDetails,proposePolicy,setupProtection} from '../admin/management.mjs'
const owner={id:234515070,login:'zcl52500-arch'},editor={id:998,login:'editor'}
const policy={version:1,owner,editors:[editor]}
const repo='zcl52500-arch/youth-from-vocational-schools'
const repository={full_name:repo,owner,permissions:{push:true,admin:true}}
const data=JSON.parse(fs.readFileSync(new URL('../data/exhibition.json',import.meta.url),'utf8'))
const json=x=>({encoding:'base64',content:Buffer.from(JSON.stringify(x)).toString('base64')})
const pr={number:4,state:'open',draft:false,mergeable:true,changed_files:1,user:editor,base:{ref:'main'},head:{ref:'cms/review-test',sha:'new',repo:{full_name:repo}}}
const files=[{filename:'data/exhibition.json',status:'modified'}]
const mock=(extras={})=>{const calls=[];const fetcher=async(url,opt)=>{
 const p=url.replace('https://api.github.com','').replace('/repos/'+repo,'')
 calls.push([p,opt.method||'GET',opt.body])
 let out
 if(p in extras)out=extras[p]
 else if(p==='/user')out=owner
 else if(p==='')out=repository
 else if(p.startsWith('/contents/admin/access.json'))out=json(policy)
 else if(p.startsWith('/contents/data/exhibition.json'))out=json(data)
 else if(p==='/git/ref/heads/main')out={object:{sha:'base'}}
 else if(p==='/pulls/4')out=pr
 else if(p.startsWith('/pulls/4/files'))out=files
 else if(p==='/git/commits/new')out={parents:[{sha:'base'}]}
 else if(p==='/pulls/4/merge')out={merged:true}
 else if(p==='/rules/branches/main')out=ruleConfig().rules
 else throw Error('unexpected '+p)
 return new Response(JSON.stringify(out),{status:200})
 };return {calls,fetcher}}
test('ruleset targets only main, enforces updates/deletion/force-push, admin PR bypass only',()=>{
 const config=ruleConfig();assert.ok(secureRuleset(config));assert.ok(rulesPresent(config.rules));assert.ok(!secureRuleset({...config,bypass_actors:[...config.bypass_actors,{actor_type:'RepositoryRole',actor_id:2,bypass_mode:'always'}]}))
})
test('policy rejects duplicate numeric IDs, extra fields and owner changes',()=>{
 assert.equal(validatePolicy(policy),policy)
 assert.throws(()=>validatePolicy({...policy,editors:[editor,editor]}))
 assert.throws(()=>validatePolicy({...policy,owner:{...owner,id:7}}))
 assert.throws(()=>validatePolicy({...policy,editors:[{...editor,secret:'no'}]}))
})
test('review file allowlist rejects arbitrary scripts, overwritten assets and foreign PR',()=>{
 assert.equal(reviewType(pr,files),'content')
 assert.throws(()=>reviewType({...pr,changed_files:2},[...files,{filename:'admin/admin.mjs',status:'modified'}]))
 assert.throws(()=>reviewType({...pr,changed_files:2},[...files,{filename:'v2/media/photo.webp',status:'modified'}]))
 assert.throws(()=>reviewType({...pr,head:{...pr.head,repo:{full_name:'other/repo'}}},files))
 assert.throws(()=>reviewType({...pr,head:{...pr.head,ref:'cms/access-test'}},[{filename:'admin/access.json',status:'modified'}]))
 assert.equal(statusOf({...pr,state:'closed',merged_at:'now'}),'已发布')
})
test('only owner can merge; exact head and base checked',async()=>{
 const {calls,fetcher}=mock()
 const result=await mergeReview({token:'mock',number:4,expectedSha:'new',expectedBase:'base',fetcher})
 assert.ok(result.merged)
 assert.equal(JSON.parse(calls.find(c=>c[0]==='/pulls/4/merge')[2]).sha,'new')
 const m=mock({'/user':editor,'':{...repository,permissions:{push:true,admin:false}}})
 await assert.rejects(mergeReview({token:'mock',number:4,expectedSha:'new',expectedBase:'base',fetcher:m.fetcher}),/仅仓库所有者/)
 assert.ok(!m.calls.some(c=>c[1]!=='GET'))
})
test('stale head or revoked author cannot be merged',async()=>{
 for(const [extras,expected] of [[{'/git/commits/new':{parents:[{sha:'old'}]}},'new'],[{'/contents/admin/access.json?ref=base':json({...policy,editors:[]})},'new'],[{},'other']]){
  const m=mock(extras)
  await assert.rejects(mergeReview({token:'mock',number:4,expectedSha:expected,expectedBase:'base',fetcher:m.fetcher}),/申请或主分支已变化/)
  assert.ok(!m.calls.some(c=>c[1]!=='GET'))
 }
})
test('setup refuses to overwrite a conflicting existing ruleset',async()=>{
 const m=mock({'/rulesets?includes_parents=false&per_page=100':[{id:2,name:ruleConfig().name}],'/rulesets/2':{...ruleConfig(),bypass_actors:[]}})
 await assert.rejects(setupProtection('mock',m.fetcher),/已存在同名/)
 assert.ok(!m.calls.some(c=>c[1]!=='GET'))
})
test('new editor authorization cannot proceed without actual main restrictions',async()=>{
 const m=mock({'/rules/branches/main':[]})
 await assert.rejects(proposePolicy({token:'mock',original:policy,next:{...policy,editors:[...policy.editors,{id:123,login:'newuser'}]},fetcher:m.fetcher}),/主分支保护/)
 assert.ok(!m.calls.some(c=>c[1]!=='GET'))
})
