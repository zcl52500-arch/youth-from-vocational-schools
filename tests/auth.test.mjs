import test from 'node:test'
import assert from 'node:assert/strict'
import {authorize,authorizeIdentity} from '../admin/auth.mjs'
const policy={version:1,owner:{id:234515070,login:'zcl52500-arch'},editors:[{id:998,login:'approved'}]}
const repo={full_name:'zcl52500-arch/youth-from-vocational-schools',owner:{id:234515070},permissions:{push:true,admin:false}}
test('only the owner and explicitly listed users are authorized',()=>{
 assert.equal(authorizeIdentity({id:234515070,login:'zcl52500-arch'},{...repo,permissions:{push:true,admin:true}},policy).role,'owner')
 assert.equal(authorizeIdentity({id:998,login:'renamed-approved'},repo,policy).role,'editor')
 assert.throws(()=>authorizeIdentity({id:999,login:'approved'},repo,policy),/未获管理员授权/)
})
test('listed users without GitHub write permission cannot enter',()=>assert.throws(()=>authorizeIdentity({id:998,login:'approved'},{...repo,permissions:{push:false}},policy),/写入权限/))
test('owner must possess repository administration',()=>assert.throws(()=>authorizeIdentity({id:234515070,login:'owner'},repo,policy),/管理员权限/))
test('wrong repository or invalid policy is rejected',()=>{
 assert.throws(()=>authorizeIdentity({id:998,login:'a'},{...repo,full_name:'someone/else'},policy),/仓库身份/)
 assert.throws(()=>authorizeIdentity({id:998,login:'a'},repo,{...policy,owner:{id:1}}),/授权名单无效/)
})
test('checks identity and permissions using API and reads only main allowlist',async()=>{
 const requests=[]
 const fetcher=async(url,opts)=>{requests.push([url,opts]);let data; if(url.endsWith('/user'))data={id:998,login:'approved'};else if(url.includes('/contents/'))data={encoding:'base64',content:Buffer.from(JSON.stringify(policy)).toString('base64')};else if(url.includes('/rules/branches/'))data=[{type:'update'},{type:'deletion'},{type:'non_fast_forward'}];else data=repo;return new Response(JSON.stringify(data))}
 assert.equal((await authorize('mock-token',{fetcher})).id,998)
 assert.equal(requests.length,4)
 assert.match(requests[2][0],/admin\/access.json\?ref=main$/)
 assert(requests.every(([,opts])=>opts.cache==='no-store'&&opts.headers.Authorization==='Bearer mock-token'))
})
test('missing or revoked token fails closed',async()=>{
 await assert.rejects(authorize('',{fetcher:()=>{throw Error('unexpected fetch')}}),/请输入/)
 await assert.rejects(authorize('revoked',{fetcher:async()=>new Response('{}',{status:401})}),/验证失败/)
})
test('empty default editor list denies every nonowner',async()=>{
 const policy2={...policy,editors:[]}
 assert.throws(()=>authorizeIdentity({id:998,login:'approved'},repo,policy2),/未获管理员授权/)
})

test('nonowner login blocked until active main protection rules exist',async()=>{
 const fetcher=async url=>{let data;if(url.endsWith('/user'))data={id:998,login:'approved'};else if(url.includes('/contents/'))data={encoding:'base64',content:Buffer.from(JSON.stringify(policy)).toString('base64')};else if(url.includes('/rules/branches/'))data=[];else data=repo;return new Response(JSON.stringify(data))}
 await assert.rejects(authorize('mock',{fetcher}),/正式发布分支尚未具备必要保护/)
})
