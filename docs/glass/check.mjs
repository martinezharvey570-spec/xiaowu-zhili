/** Run from repo root. Static checks and evidence bookkeeping only. */
import {readFileSync,readdirSync,writeFileSync,statSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const read=p=>readFileSync(p,'utf8').replace(/^\uFEFF/,'');
const [op,file]=process.argv.slice(2);
function save(data){
  const json=JSON.stringify(data,null,2)+'\n';
  if(file)writeFileSync(file,json,{flag:'wx'});
  else console.log(json);
}
function audit(strict){
  const root=resolve('frontend');
  const files=readdirSync(root,{recursive:true}).map(f=>f.replaceAll('\\','/')).sort();
  const source=f=>read(resolve(root,f));
  const count=(s,re)=>[...s.matchAll(re)].length;
  const errors=[],css={};
  const requireThat=(cond,msg)=>{if(!cond)errors.push(msg)};
  for(const f of files.filter(x=>x.endsWith('.css'))){
    const raw=source(f),s=raw.replace(/\/\*[\s\S]*?\*\//g,'');
    css[f]={bytes:Buffer.byteLength(raw),lines:raw.split(/\r?\n/).length,important:count(s,/!\s*important\b/gi),
      shadows:count(s,/(?<!-)box-shadow\s*:/gi),blurRules:count(s,/(?<!-)backdrop-filter\s*:/gi),
      legacyGlass:count(s,/--xz-pearl-/g),legacySegments:count(s,/\.kb-mini-seg\b/g)};
    requireThat(!css[f].legacyGlass&&!css[f].legacySegments,f+' 仍有旧版自习室玻璃变量或专用分段');
    requireThat(!/#studyPage\s+\.(search-box|ai-seg|xz-select-trigger)\b/.test(s),f+' 仍有自习室专属控件覆盖，检查并迁走');
    if(['pearl.css','controls.css'].includes(f))requireThat(!css[f].important,f+' 共享样式存在 !important');
  }
  const html=source('index.html'),sd=source('studydesk/index.html'),sw=source('sw.js');
  const ids=(re)=>[...html.matchAll(re)].map(m=>m[1]);
  const pages=ids(/<section\b(?=[^>]*class=["']page\b)[^>]*\bid=["']([^"']+)/g);
  const dialogs=ids(/<dialog\b[^>]*\bid=["']([^"']+)/g);
  requireThat(pages.length>=13&&dialogs.length>=13,'核对页面或原生弹窗缺失');
  const assets=[...sw.matchAll(/const\s+(?:CORE_|OPTIONAL_)?ASSETS\s*=\s*\[([\s\S]*?)\]/g)].flatMap(m=>[...m[1].matchAll(/["'](\/[^"']*)["']/g)].map(x=>x[1]));
  const refs=(s,base)=>[...s.matchAll(/<(?:link|script)\b[^>]*?\b(?:href|src)=["']([^"']+\.(?:css|m?js)(?:\?[^"']*)?)["']/gi)]
    .map(m=>new URL(m[1],'http://ui.local/'+base)).filter(u=>u.origin==='http://ui.local').map(u=>u.pathname+u.search);
  const entries=[refs(html,''),refs(sd,'studydesk/')];
  for(const name of ['pearl.css','controls.css','slider.js']){
    const urls=entries.map(list=>list.filter(u=>u.split('?')[0]==='/'+name));
    requireThat(urls.every(a=>a.length===1)&&urls[0][0]===urls[1][0],name+' 两个入口须各引用一次且版本一致');
  }
  const runtimeHashed=new Set((()=>{try{return JSON.parse(read(resolve('tools/web-assets.manifest.json'))).runtimeHashed||[];}catch{return [];}})());
  for(const u of new Set(entries.flat())){
    const path=u.split('?')[0].slice(1);
    requireThat(files.includes(path),'缺少资源 '+u);
    if(path==='studydesk/data/subjects.js')continue;
    if(!runtimeHashed.has(path))requireThat(assets.includes(u),'预缓存未匹配 '+u);
    requireThat(/[?&]v=[^&]+/.test(u),'缺少版本号 '+u);
  }
  const cache=sw.match(/const\s+CACHE_NAME\s*=\s*["']([^"']+)/)?.[1];
  requireThat(cache&&cache!=='xiaowu-zhili-v1194','更新并核对缓存名');
  const js=files.filter(f=>/\.(?:js|mjs)$/.test(f)&&!f.includes('/data/')).map(source).join('\n');
  requireThat(!/\bkb-mini-seg\b/.test(js),'动态模板仍在生成旧版分段');
  const markers=count(html+sd+js,/(?:data-glass\b|dataset\.glass\b)/g);
  requireThat(markers>0,'未发现玻璃级别声明');
  const important=Object.values(css).reduce((s,c)=>s+c.important,0);
  requireThat(important<4971,'!important 总数未下降');
  save({css,important,pages,dialogs,cache,entries,markers,errors,scope:'Static hints only. Review computed styles and run cases.'});
  if(strict&&errors.length)process.exitCode=1;
}
function cases(){
  const rows=read(resolve(here,'03-cases.md')).split(/\r?\n/).filter(l=>/^\| [A-Z]\d\d /.test(l))
    .map(l=>l.slice(1,-1).split('|').map(x=>x.trim()));
  const seen=new Set(),out=[];
  for(const [id,env,steps,expected,proof,...extra] of rows){
    if(!proof||!steps||!expected||!env||extra.length||seen.has(id))throw Error('用例格式或编号重复 '+id);
    seen.add(id);
    for(const profile of env.split(',')){
      if(!/^[A-Z][A-Z0-9]*$/.test(profile))throw Error(id+' 环境编号错误');
      out.push({id:id+'-'+profile,steps,expected,proof,status:'TODO',actual:'',evidence:[],issue:''});
    }
  }
  if(!out.length||new Set(out.map(x=>x.id)).size!==out.length)throw Error('验收清单缺失或重复');
  return out;
}
function verify(){
  const rows=cases(),report=JSON.parse(read(file)),problems=[],base=realpathSync(dirname(resolve(file)));
  const validText=x=>typeof x==='string'&&x.trim().length>0&&!/^(TODO|TBD|待填|通过|PASS|无|[-.]+)$/i.test(x.trim());
  const tally={TODO:0,BLOCKED:0,FAIL:0,PASS:0};
  if(!['build','review'].includes(report.phase)||!validText(report.revision)||!validText(report.tester)||!validText(report.environment))problems.push('缺少阶段、候选版本、测试者或环境');
  const expected=new Map(rows.map(x=>[x.id,x]));
  for(const r of report.results){
    const spec=expected.get(r.id);
    if(!spec){problems.push('重复或多余 '+r.id);continue;}
    expected.delete(r.id);
    if(['steps','expected','proof'].some(k=>spec[k]!==r[k]))problems.push('判据被改动 '+r.id);
    if(!Object.hasOwn(tally,r.status)){problems.push('非法结果 '+r.id);continue;}
    tally[r.status]++;
    if(r.status==='TODO')continue;
    if(!validText(r.actual)||!Array.isArray(r.evidence)||!r.evidence.length)problems.push('缺实测或证据 '+r.id);
    if(['BLOCKED','FAIL'].includes(r.status)&&!validText(r.issue))problems.push('缺缺陷编号或阻塞原因 '+r.id);
    if(Array.isArray(r.evidence))for(const p of r.evidence){
      try{
        const path=realpathSync(resolve(base,p)),rel=relative(base,path),st=statSync(path);
        if(isAbsolute(p)||isAbsolute(rel)||rel.startsWith('..'+sep)||!st.isFile()||!st.size||path===realpathSync(file))throw Error();
      }catch{problems.push('证据须为同目录下非空文件的相对路径 '+r.id+' '+p);}
    }
  }
  if(expected.size)problems.push('漏项 '+[...expected.keys()].join(', '));
  console.log(JSON.stringify({phase:report.phase,total:rows.length,tally,problems,notice:'Only checks completeness. Inspect evidence manually.'},null,2));
  if(problems.length||tally.PASS!==rows.length)process.exitCode=1;
}
if(op==='audit'||op==='gate')audit(op==='gate');
else if(op==='init')save({phase:'build',revision:'',tester:'',environment:'',results:cases()});
else if(op==='verify'&&file)verify();
else throw Error('node docs/glass/check.mjs audit|gate|init [new.json] OR verify report.json');
