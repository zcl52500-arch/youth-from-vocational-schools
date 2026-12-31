import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync} from 'node:zlib'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {parseText,parseArticle,openDocx,parseWordXML,duplicateOf,createImportedDrafts,recordsWithImportHistory} from '../admin/import-articles.mjs'
import {preparePublication,rebaseWorkspace} from '../admin/core.mjs'
const db=JSON.parse(fs.readFileSync(new URL('../data/exhibition.json',import.meta.url),'utf8'))
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
// Node has no native DOMParser. Use Python's standard XML parser for a DOM-shaped test adapter;
// the deployed browser uses native DOMParser, not this adapter.
class TestElement{
 constructor(n){Object.assign(this,n);this.children=n.children.map(x=>new TestElement(x));this.textContent=n.textContent}
 getElementsByTagNameNS(ns,name){return this.children.flatMap(c=>[...(c.localName===name&&(ns==='*'||ns===c.namespaceURI)?[c]:[]),...c.getElementsByTagNameNS(ns,name)])}
 getAttributeNS(ns,name){return this.attrs['{'+ns+'}'+name]??null}
}
globalThis.DOMParser=class{
 parseFromString(xml){
  const res=spawnSync('python3',['-c',`import sys,json,xml.etree.ElementTree as E
def cv(n):
 t=n.tag; ns, name=t[1:].split('}',1) if t.startswith('{') else ('',t)
 return dict(namespaceURI=ns,localName=name,attrs=n.attrib,textContent=''.join(n.itertext()),children=[cv(c) for c in n])
try: print(json.dumps(dict(namespaceURI='',localName='#document',attrs={},textContent='',children=[cv(E.fromstring(sys.stdin.read()))])))
except E.ParseError: print(json.dumps(dict(namespaceURI='',localName='#document',attrs={},textContent='',children=[dict(namespaceURI='',localName='parsererror',attrs={},textContent='',children=[])])))`],{input:xml,encoding:'utf8',maxBuffer:10*1024*1024})
  if(res.status!==0)throw Error(res.stderr)
  return new TestElement(JSON.parse(res.stdout))
 }
}
const crc=b=>{let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function zip(entries,{method=8}={}){
 const local=[],central=[];let offset=0,size=0
 for(const [name,txt] of Object.entries(entries)){
  const n=Buffer.from(name),plain=Buffer.from(txt),packed=method===8?deflateRawSync(plain):plain,c=crc(plain)
  const l=Buffer.alloc(30);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(method,8);l.writeUInt32LE(c,14);l.writeUInt32LE(packed.length,18);l.writeUInt32LE(plain.length,22);l.writeUInt16LE(n.length,26)
  const h=Buffer.alloc(46);h.writeUInt32LE(0x02014b50);h.writeUInt16LE(20,4);h.writeUInt16LE(20,6);h.writeUInt16LE(method,10);h.writeUInt32LE(c,16);h.writeUInt32LE(packed.length,20);h.writeUInt32LE(plain.length,24);h.writeUInt16LE(n.length,28);h.writeUInt32LE(offset,42)
  local.push(l,n,packed);central.push(h,n);offset+=l.length+n.length+packed.length;size+=h.length+n.length
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(entries).length,8);end.writeUInt16LE(Object.keys(entries).length,10);end.writeUInt32LE(size,12);end.writeUInt32LE(offset,16)
 return Buffer.concat([...local,...central,end])
}
const xml=`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>
<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>小林的访谈</w:t></w:r></w:p>
<w:p><w:r><w:t>问：你还记得吗？</w:t></w:r></w:p>
<w:p><w:r><w:t>答：我觉得，嗯，</w:t></w:r><w:r><w:t xml:space="preserve"> 是这样。</w:t><w:br/><w:t>还想继续。</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="2"/></w:pPr><w:r><w:t>后来的生活</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>年份</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2018</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:r><w:drawing/></w:r></w:p></w:body></w:document>`
const styles=`<w:styles xmlns:w="${W}"><w:style w:styleId="2"><w:name w:val="heading 2"/></w:style></w:styles>`
const doc=()=>zip({'word/document.xml':xml,'word/styles.xml':styles,'word/media/image1.png':'fake'})
const row=(title,text,extra={})=>({title,fileName:title+'.txt',blocks:[{type:'text',text}],selected:true,category:'stories',...extra})
test('Markdown keeps original wording, title and subheadings, warns about image refs',()=>{
 const p=parseText('# 一次访谈\n\n我，嗯，想这样说。\n\n## 第二节\n\n![照片](x.png)\n**原文**','访谈.md',true)
 assert.equal(p.title,'一次访谈');assert.deepEqual(p.blocks.map(b=>b.type),['text','heading','text']);assert.match(p.blocks[0].text,/我，嗯，想这样说。/);assert.ok(p.warnings.length)
})
test('plain UTF-8 uses filename, preserves first line and interview speakers',()=>{
 const p=parseText('问：为什么？\r\n答：不知道。\n\n后来说。','原稿.txt')
 assert.equal(p.title,'原稿');assert.equal(p.blocks[0].text,'问：为什么？\n答：不知道。')
})
test('real deflate DOCX ZIP unpacking and Word text extraction preserves runs, paragraphs and headings',async()=>{
 const x=await openDocx(doc());assert.equal(x.document,xml);const p=parseWordXML(x,'访谈.docx')
 assert.equal(p.title,'小林的访谈');assert.equal(p.blocks[1].text,'答：我觉得，嗯， 是这样。\n还想继续。');assert.deepEqual(p.blocks[2],{type:'heading',text:'后来的生活'});assert.equal(p.blocks[3].text,'年份 | 2018');assert.ok(p.warnings.some(w=>w.includes('图片')))
})
test('stored ZIP accepted and corrupt, oversized or revision document rejected',async()=>{
 assert.equal((await openDocx(zip({'word/document.xml':xml},{method:0}))).document,xml)
 const b=doc();b[60]^=1;await assert.rejects(openDocx(b))
 assert.throws(()=>parseWordXML({document:xml.replace('<w:drawing/>','<w:ins><w:t>新增</w:t></w:ins>')},'x.docx'),/修订痕迹/)
 assert.throws(()=>parseText('x'.repeat(500001),'x.txt'),/超过/)
})
test('file read accepts docx and fingerprints byte-identical uploads; unsupported and non-UTF8 rejected',async()=>{
 const a=await parseArticle(new File([doc()],'访谈.docx'));const b=await parseArticle(new File([doc()],'重命名.docx'))
 assert.equal(a.importFingerprint,b.importFingerprint)
 await assert.rejects(parseArticle(new File(['x'],'old.doc')),/旧 .doc/)
 await assert.rejects(parseArticle(new File([new Uint8Array([0xff])],'x.txt')),/UTF-8/)
})
test('batch drafts append with no publication or existing records modified; no metadata enters public file',()=>{
 const p=createImportedDrafts(db,[row('教师访谈','一段文字',{category:'teachers',importFingerprint:'abc',year:'2020',source:'访谈原稿'}),row('学生访谈','另一段口述')],(()=>{let i=0;return()=> 'import-test-'+(++i)})())
 assert.equal(p.records.length,2);assert.equal(p.records[0].category,'teachers');assert.equal(p.records[0].year,2020);assert.equal(p.metadata[p.records[0].id].fingerprint,'abc')
 assert.equal(p.records[0].rights,'pending');assert.equal(p.records[0].status,'draft');assert.equal(p.records[0].importFingerprint,undefined)
 const work={db:{...db,content:[...p.records,...db.content]},baseline:db,assets:{},importHistory:p.metadata}
 assert.deepEqual(preparePublication(work).data,db)
 const r=work.db.content[0];r.rights='confirmed';r.status='published';const pub=preparePublication(work).data
 assert.equal(rebaseWorkspace(work,pub).db.content[0].id,r.id)
 assert.ok(!JSON.stringify(pub).includes('教师访谈.txt'))
})
test('exact duplicate ignored within batch and after filename/title changes; same title requires explicit confirmation',()=>{
 const first=row('同标题','正文 A',{importFingerprint:'abc'})
 const p=createImportedDrafts(db,[first,row('改名','正文 A'),row('同标题','正文 B'),row('同标题','正文 C',{allowSameTitle:true})],(()=>{let i=0;return()=> 'dup-'+(++i)})())
 assert.equal(p.records.length,2);assert.equal(p.skipped.length,2)
 const changed={...p.records[0],title:'新标题',blocks:[{type:'text',text:'改过的正文'}]}
 assert.equal(duplicateOf(first,recordsWithImportHistory({...db,content:[changed,...db.content]},p.metadata)).kind,'exact')
})
test('no partial mutation on invalid row, year, empty content or selection',()=>{
 const before=JSON.stringify(db)
 assert.throws(()=>createImportedDrafts(db,[row('好','正常'),row('错','正常',{category:'missing'})],()=>crypto.randomUUID()),/栏目/)
 assert.throws(()=>createImportedDrafts(db,[row('错','正常',{year:'2020.5'})],()=>crypto.randomUUID()),/历史年份/)
 assert.equal(createImportedDrafts(db,[row('未选','正文',{selected:false})],()=>crypto.randomUUID()).records.length,0)
 assert.equal(JSON.stringify(db),before)
})
