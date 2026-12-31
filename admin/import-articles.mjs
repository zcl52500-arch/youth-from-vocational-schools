// Local-only importer. No requests, external libraries, markup insertion or publication.
import {editableBlocks,validateShape} from './core.mjs'
export const MAX_FILES=50, MAX_FILE_BYTES=20*1024*1024, MAX_BATCH_BYTES=80*1024*1024
const MAX_XML=16*1024*1024, MAX_TEXT=500000
export const MAX_BATCH_TEXT=2_000_000
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const WS='http://purl.oclc.org/ooxml/wordprocessingml/main'
const dec=new TextDecoder('utf-8',{fatal:true})
const cleanName=name=>name.replace(/\.[^.]+$/,'').trim()||'未命名访谈'
const normalize=s=>String(s??'').normalize('NFC').replace(/\s+/g,' ').trim()
const bodyOf=r=>editableBlocks(r).filter(b=>b.type!=='gallery').map(b=>b.text||'').join('\n')
const fingerprint=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
const checkText=blocks=>{
 if(blocks.length>10000)throw Error('内容块超过 10000 个，请拆分文档。')
 if(!blocks.some(b=>b.text?.trim()))throw Error('没有可导入的正文。')
 if(blocks.map(b=>b.text||'').join('').length>MAX_TEXT)throw Error('正文超过 50 万字，请拆分文档。')
 return blocks
}
export function parseText(text,name,markdown=false){
 text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
 if(!text.trim())throw Error('文件为空。')
 if(text.includes('\0'))throw Error('文件似乎不是 UTF-8 文本。')
 let title=cleanName(name),lines=text.split('\n'),blocks=[],pending=[],warnings=[]
 const flush=()=>{if(pending.some(l=>l.trim()))blocks.push({type:'text',text:pending.join('\n')});pending=[]}
 const first=lines.findIndex(l=>l.trim())
 // A top-level Markdown title is mapped into the article title field; all other text is retained.
 if(markdown&&/^\s{0,3}#\s+\S/.test(lines[first]||'')){title=lines[first].replace(/^\s{0,3}#\s+/,'').trim();lines.splice(first,1)}
 let fenced=false
 for(const line of lines){
  if(markdown&&/^\s{0,3}(```|~~~)/.test(line)){fenced=!fenced;pending.push(line);continue}
  const heading=markdown&&!fenced&&line.match(/^\s{0,3}#{1,6}\s+(.+)$/)
  if(heading){flush();blocks.push({type:'heading',text:heading[1]});continue}
  if(!fenced&&!line.trim()){flush();continue}
  // Preserve quote markers, lists, links, emphasis and inline syntax as written;
  // front-end displays literal text, not arbitrary HTML.
  pending.push(line)
 }
 flush()
 if(markdown&&/!\[[^\]]*\]\(|<img\b/i.test(text))warnings.push('含图片引用：保留原文字，不自动下载或嵌入图片。请在编辑器中重新添加。')
 if(markdown&&/\*\*|__|\[[^\]]+\]\(|^\s*>/m.test(text))warnings.push('行内 Markdown 标记和链接按原文保留；可在编辑器中调整显示。')
 return {title,blocks:checkText(blocks),warnings}
}
function zipDirectory(bytes){
 if(bytes.byteLength<22)throw Error('不是有效的 DOCX ZIP 文件。')
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true)
 let end=-1
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){end=i;break}
 if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))throw Error('DOCX 损坏或使用不支持的 ZIP 格式。')
 const count=u16(end+10),size=u32(end+12),start=u32(end+16)
 if(!count||count>3000||start+size>end)throw Error('DOCX ZIP 目录无效或太复杂。')
 const entries=new Map();let p=start
 for(let i=0;i<count;i++){
  if(p+46>start+size||u32(p)!==0x02014b50)throw Error('DOCX ZIP 目录损坏。')
  const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),plain=u32(p+24),n=u16(p+28),extra=u16(p+30),comment=u16(p+32),offset=u32(p+42),next=p+46+n+extra+comment
  if(next>start+size||!n||compressed===0xffffffff||plain===0xffffffff||offset===0xffffffff)throw Error('DOCX ZIP64 或目录项无效。')
  // Only known ASCII OPC paths are opened; unrelated non-UTF8 file names need not be decoded.
  const name=new TextDecoder().decode(bytes.subarray(p+46,p+46+n))
  if(entries.has(name))throw Error('DOCX 含重复 ZIP 文件路径。')
  entries.set(name,{flags,method,crc,compressed,plain,offset});p=next
 }
 if(p!==start+size)throw Error('DOCX ZIP 目录大小不匹配。')
 return {v,entries,start}
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let x=i;for(let k=0;k<8;k++)x=(x&1)?(0xedb88320^(x>>>1)):(x>>>1);return x>>>0})
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
export async function openDocx(bytes){
 const {v,entries,start}=zipDirectory(bytes),u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true)
 async function read(name){
  const e=entries.get(name);if(!e)return null
  const {flags,method,crc,compressed,plain,offset}=e
  if((flags&1)||![0,8].includes(method)||plain>MAX_XML||offset+30>start||u32(offset)!==0x04034b50)throw Error('DOCX 加密、损坏或 XML 过大。')
  if(u16(offset+8)!==method||u16(offset+6)!==flags)throw Error('DOCX ZIP 文件头不匹配。')
  const n=u16(offset+26),extra=u16(offset+28),s=offset+30+n+extra
  if(s+compressed>start||new TextDecoder().decode(bytes.subarray(offset+30,offset+30+n))!==name)throw Error('DOCX ZIP 文件路径或数据范围无效。')
  let out=bytes.subarray(s,s+compressed)
  if(method===8){
   if(typeof DecompressionStream!=='function')throw Error('当前浏览器不支持 DOCX 解压，请改用最新 Chrome / Edge 或导出 UTF-8 TXT。')
   const reader=new Blob([out]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
   const chunks=[];let length=0
   try{while(true){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>plain||length>MAX_XML){await reader.cancel();throw Error('DOCX 解压大小超限。')}chunks.push(value)}}finally{reader.releaseLock()}
   out=new Uint8Array(length);let p=0;for(const c of chunks){out.set(c,p);p+=c.length}
  }
  if(out.length!==plain||crc32(out)!==crc)throw Error('DOCX ZIP 内容校验失败。')
  return dec.decode(out)
 }
 const document=await read('word/document.xml');if(!document)throw Error('DOCX 缺少正文。')
 return {document,styles:await read('word/styles.xml'),names:[...entries.keys()]}
}
const wordNS=n=>n?.namespaceURI===W||n?.namespaceURI===WS
const wordIs=(n,name)=>wordNS(n)&&n.localName===name
const allWord=(n,name)=>Array.from(n.getElementsByTagNameNS('*',name)).filter(wordNS)
const wordAttr=(n,name)=>n?.getAttributeNS(W,name)??n?.getAttributeNS(WS,name)??''
const kids=n=>Array.from(n.children||[])
function parseXML(xml){
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('DOCX XML 含不支持的文档类型声明。')
 const d=new DOMParser().parseFromString(xml,'application/xml')
 if(d.getElementsByTagNameNS('*','parsererror').length)throw Error('DOCX XML 损坏。')
 return d
}
function paragraphText(node){
 let t=''
 function walk(n){
  // Deleted revisions and field instructions are not displayed in final Word text.
  if(wordIs(n,'del')||wordIs(n,'moveFrom')||wordIs(n,'instrText')||wordIs(n,'pPr')||wordIs(n,'rPr')||wordIs(n,'drawing')||wordIs(n,'pict')||wordIs(n,'object'))return
  if(wordIs(n,'t')){t+=n.textContent;return}
  if(wordIs(n,'tab')){t+='\t';return}
  if(wordIs(n,'br')||wordIs(n,'cr')){t+='\n';return}
  if(wordIs(n,'noBreakHyphen')){t+='‑';return}
  if(wordIs(n,'softHyphen')){t+='\u00ad';return}
  for(const c of kids(n))walk(c)
 }
 walk(node);return t
}
export function parseWordXML({document,styles,names=[]},name){
 const d=parseXML(document),body=allWord(d,'body')[0];if(!body)throw Error('DOCX 正文结构无效。')
 const styleMap=new Map()
 if(styles)for(const s of allWord(parseXML(styles),'style'))styleMap.set(wordAttr(s,'styleId'),wordAttr(allWord(s,'name')[0],'val'))
 const warnings=[],blocks=[];let title=cleanName(name),first=true
 if(['ins','del','moveFrom','moveTo'].some(n=>allWord(body,n).length))throw Error('Word 含修订痕迹。请先在 Word 中接受或拒绝修订，再保存副本导入，以免误用未确认内容。')
 const has=tag=>allWord(body,tag).length>0
 if(names.some(n=>n.startsWith('word/media/'))||has('drawing')||has('pict'))warnings.push('原 Word 含图片或图形，本次仅导入正文；请随后上传这些图片。')
 if(names.some(n=>/^word\/(footnotes|endnotes|comments|header\d*|footer\d*)\.xml$/.test(n)))warnings.push('页眉、页脚、批注、脚注和尾注不导入；请与原稿核对。')
 if(has('hyperlink'))warnings.push('超链接保留可见文字，不保留目标地址。')
 if(has('numPr'))warnings.push('自动列表保留文字，不重建编号或项目符号。')
 if(has('oMath')||d.getElementsByTagNameNS('*','oMath').length||has('txbxContent')||has('altChunk')||has('object'))warnings.push('公式、文本框、嵌入对象或其他复杂内容可能未导入，请核对原稿。')
 if(has('rPr'))warnings.push('粗体、斜体、字体、字号等行内样式不导入，文字保留。')
 function addParagraph(p){
  const text=paragraphText(p);if(!text.trim())return
  const pr=kids(p).find(n=>wordIs(n,'pPr')),style=wordAttr(pr&&kids(pr).find(n=>wordIs(n,'pStyle')),'val')
  const label=(styleMap.get(style)||style).replace(/\s+/g,'').toLowerCase()
  const titleStyle=/^(title|标题|題名)$/.test(label),heading=/^(heading[1-9]|标题[1-9]|標題[1-9])$/.test(label)
  if(first&&(titleStyle||label==='heading1'||label==='标题1'||label==='標題1')){title=text.trim();first=false;return}
  first=false;blocks.push({type:heading||titleStyle?'heading':'text',text})
 }
 function addTable(table){
  warnings.push('表格按行转为纯文本，单元格用「 | 」分隔；请核对排版。')
  for(const row of kids(table).filter(n=>wordIs(n,'tr'))){
   const cells=kids(row).filter(n=>wordIs(n,'tc')).map(c=>allWord(c,'p').map(paragraphText).filter(x=>x.trim()).join('\n'))
   if(cells.some(c=>c.trim())){blocks.push({type:'text',text:cells.join(' | ')});first=false}
  }
 }
 function walk(n){for(const c of kids(n)){if(wordIs(c,'p'))addParagraph(c);else if(wordIs(c,'tbl'))addTable(c);else if(wordIs(c,'sdt')||wordIs(c,'sdtContent')||wordIs(c,'customXml'))walk(c)}}
 walk(body)
 return {title,blocks:checkText(blocks),warnings:[...new Set(warnings)]}
}
export async function parseArticle(file){
 if(file.size>MAX_FILE_BYTES)throw Error('单份文件超过 20MB。')
 const ext=file.name.split('.').pop().toLowerCase()
 if(!['docx','md','markdown','txt'].includes(ext))throw Error('支持 .docx、.md、.markdown、.txt；旧 .doc 请另存为 .docx。')
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(bytes.byteLength>MAX_FILE_BYTES)throw Error('单份文件超过 20MB。')
 let article
 if(ext==='docx')article=parseWordXML(await openDocx(bytes),file.name)
 else{let text;try{text=dec.decode(bytes)}catch{throw Error('请将文本文件另存为 UTF-8 编码。')} article=parseText(text,file.name,ext!=='txt')}
 return {...article,fileName:file.name,importFingerprint:await fingerprint(bytes)}
}
export function duplicateOf(row,records){
 const text=normalize(bodyOf(row)),title=normalize(row.title).toLowerCase()
 for(const r of records){
  if(row.importFingerprint&&r.importFingerprint===row.importFingerprint)return {kind:'exact',record:r}
  if(text&&text===normalize(bodyOf(r)))return {kind:'exact',record:r}
 }
 if(title)for(const r of records)if(title===normalize(r.title).toLowerCase())return {kind:'title',record:r}
 return null
}
export function recordsWithImportHistory(db,history={}){return db.content.map(r=>({...r,importFingerprint:history[r.id]?.fingerprint}))}
export function createImportedDrafts(db,rows,idFactory,history={}){
 validateShape(db)
 const records=[],skipped=[],metadata={},existing=recordsWithImportHistory(db,history)
 let textSize=0
 for(const row of rows){
  if(!row.selected)continue
  const title=String(row.title||'').trim(),category=row.category
  if(!title||!db.categories.some(c=>c.id===category))throw Error('请选择栏目并填写标题：'+row.fileName)
  const blocks=checkText(row.blocks.map(b=>({type:b.type,text:b.text})))
  textSize+=blocks.map(b=>b.text.length).reduce((a,b)=>a+b,0);if(textSize>MAX_BATCH_TEXT)throw Error('单批正文字数超过 200 万，请分批导入。')
  const dupe=duplicateOf(row,[...existing,...records.map(r=>({...r,importFingerprint:metadata[r.id]?.fingerprint}))])
  if(dupe?.kind==='exact'||(dupe?.kind==='title'&&!row.allowSameTitle)){skipped.push({fileName:row.fileName,reason:dupe.kind==='exact'?'文件或正文已存在':'标题重复，未明确允许'});continue}
  const r={id:idFactory(),title,category,type:'story',rights:'pending',status:'draft',blocks}
  metadata[r.id]={fingerprint:row.importFingerprint,fileName:row.fileName,importedAt:new Date().toISOString()}
  if(row.topic?.trim())r.topic=row.topic.trim()
  if(row.source?.trim())r.source=row.source.trim()
  if(row.year!==''&&row.year!=null){const year=Number(row.year);if(!Number.isInteger(year)||year<1900||year>2100)throw Error('历史年份必须是 1900—2100 的整数：'+title);r.year=year}
  records.push(r)
 }
 validateShape({...db,content:[...records,...existing]})
 return {records,skipped,metadata}
}
