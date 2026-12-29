/** Local UI fixtures only. Run from the repository root. Never deploy this file. */
import {createServer} from 'node:http';
import {readFileSync,realpathSync} from 'node:fs';
import {resolve,relative,extname,isAbsolute,sep} from 'node:path';

const [role='student',portStr='4173',mode='sample']=process.argv.slice(2);
const port=Number(portStr);
if(!['student','admin'].includes(role)||!Number.isInteger(port)||port<1024||port>65535||
   !['sample','empty','offline','pwa'].includes(mode)) throw Error('node docs/glass/preview.mjs student|admin PORT sample|empty|offline|pwa');
const root=realpathSync(resolve('frontend'));
const host='127.0.0.1:'+port;
const empty=mode==='empty';
const me={id:role==='admin'?2:1,role,username:'fixture_'+role,display_name:role==='admin'?'测试管理员':'测试同学'};
const date='2026-12-28';
const notices=empty?[]:[{id:1,title:'期末复习安排与图书馆开放时间（本地样例）',body:'请携带校园卡。开放时间为上午八点至晚上十点。',audience:'全体学生',category:'教学运行管理',deadline:date,created_at:date}];
let tasks=empty?[]:[{id:1,title:'复习静电场与电势能',status:'pending',due_date:date},{id:2,title:'整理笔记',status:'completed',due_date:''}];
let nextId=3, schedule={courses:[],total_weeks:18,start_date:'2026-09-07'},sync={rev:0,records:{}};
const docs=empty?[]:[{title:'图书馆自习室管理办法（样例）',dept:'图书馆',category:'管理办法',catalog_no:1,date,url:'/'}];
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2','.webp':'image/webp','.jpg':'image/jpeg'};
/* 本地样例身份一致：登录 token 的 sub 始终等于当前样例账号 id；受保护接口校验 sub，旧版非 JWT/过期样例 token 返回 401（与生产一致，由宿主重新登录） */
const fixtureToken=id=>'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.'+Buffer.from(JSON.stringify({sub:id})).toString('base64url')+'.fixture';
function tokenSub(hdrs){
  const auth=String((hdrs&&(hdrs.authorization||hdrs.Authorization))||'');
  const token=auth.replace(/^Bearer\s+/i,'').trim();
  const part=token.split('.')[1]||'';
  try{const p=JSON.parse(Buffer.from(part,'base64url').toString('utf8'));return p&&p.sub!==undefined?String(p.sub):'';}catch{return '';}
}
function api(path,method,q,b,reply,hdrs){
  if(path==='/auth/login' && method==='POST') return reply(200,{token:fixtureToken(me.id)});
  if((path==='/sync/boot'||path==='/sync/home'||path==='/me'||path.startsWith('/study/sync')) && tokenSub(hdrs)!==String(me.id)) return reply(401,{detail:'登录已失效，请重新登录'});
  if(path==='/sync/boot')return reply(200,{me,notices,tasks,schedule});
  if(path==='/sync/home')return reply(200,{me,stats:{notices:notices.length,tasks:tasks.length,pendingTasks:tasks.filter(t=>t.status==='pending').length,doneTasks:tasks.filter(t=>t.status==='completed').length},recentNotices:notices.slice(0,3).map(n=>({...n,body:String(n.body||'').slice(0,120)})),schedule,partial:[]});
  if(path==='/status')return reply(200,{ok:true,ai_configured:false,ai_name:'校务指南AI',database_configured:true,jwt_configured:true,status_version:1,user_id:me.id});
  if(path==='/health')return reply(200,{ok:true,ai_configured:false,knowledge_files:docs.length,knowledge_chunks:docs.length});
  if(path==='/me'&&method==='GET')return reply(200,me);
  if(path==='/notices'&&method==='GET')return reply(200,notices);
  if(/^\/notices\/\d+$/.test(path)&&method==='GET'){const n=notices.find(x=>String(x.id)===path.split('/').pop());return n?reply(200,n):reply(404,{detail:'通知不存在'});}
  if(path==='/tasks'&&method==='GET')return reply(200,tasks);
  if(path==='/tasks'&&method==='POST'){
    const task={...b,id:nextId++,status:'pending'};
    tasks.push(task);return reply(200,task);
  }
  if(/^\/tasks\/\d+$/.test(path)&&['PATCH','DELETE'].includes(method)){
    const id=Number(path.split('/').pop());
    if(method==='DELETE')tasks=tasks.filter(t=>t.id!==id);
    else tasks=tasks.map(t=>t.id===id?{...t,...b}:t);
    return reply(200,{ok:true});
  }
  if(path==='/schedule'&&['GET','PUT'].includes(method)){
    if(method==='PUT')schedule={...b,updated_at:new Date().toISOString()};
    return reply(200,schedule);
  }
  if(path==='/knowledge'&&method==='GET'){
    const results=docs.filter(d=>d.title.includes(q.get('q')||'')&&(!q.get('dept')||d.dept===q.get('dept')));
    return reply(200,{docs:results,total_docs:docs.length,doc:docs[0],chunks:empty?[]:[{content:'第一条 自习时请保持安静。\n第二条 请带走个人物品。'}],matched_chunks:[]});
  }
  if(path==='/study/sync'&&['GET','PUT'].includes(method)){
    if(mode==='offline')return reply(503,{detail:'模拟学习同步离线'});
    if(method==='PUT'){
      if(Number(b.base_rev)!==sync.rev)return reply(200,{...sync,conflict:true});
      sync={rev:sync.rev+1,records:b.records||{}};
      return reply(200,sync);
    }
    /* 本地样例模拟 T2d 条件 GET：ETag "sd-<rev>" + If-None-Match → 304 */
    const etag='"sd-'+sync.rev+'"';
    const inm=String((hdrs&&hdrs['if-none-match'])||'');
    if(inm.split(',').some(t=>t.trim()===etag))return reply(304,'',undefined,{ETag:etag});
    return reply(200,sync,'application/json',{ETag:etag});
  }
  if(role==='admin'&&method==='GET'){
    if(path==='/users')return reply(200,[me,{id:3,username:'fixture_peer',role:'student',display_name:'测试学生'}]);
    if(path==='/stats')return reply(200,{student_count:1,user_count:2,task_count:tasks.length,notice_count:notices.length,knowledge_files:docs.length});
    if(path==='/analytics/insights')return reply(200,{});
  }
  return reply(501,{detail:'本地样例未实现该操作，未转发至线上'});
}
const server=createServer(async(req,res)=>{
  const reply=(status,value,type='application/json',extra={})=>{
    res.writeHead(status,{'Content-Type':type+(/^(text\/|application\/)/.test(type)?'; charset=utf-8':''),'Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'self' data: blob:; connect-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'self'",...(extra||{})});
    if(status===304)return res.end();
    res.end(type==='application/json'&&!Buffer.isBuffer(value)?JSON.stringify(value):value);
  };
  try{
    if(req.headers.host!==host||(req.headers.origin&&req.headers.origin!=='http://'+host))return reply(403,{});
    const url=new URL(req.url,'http://'+host);
    let p=decodeURIComponent(url.pathname);
    if(p.startsWith('/api/')){
      let raw='';
      req.setEncoding('utf8');
      for await (const chunk of req){raw+=chunk;if(raw.length>1000000)return reply(413,{});}
      return api(p.slice(4),req.method,url.searchParams,raw?JSON.parse(raw):{},reply,req.headers);
    }
    if(!['GET','HEAD'].includes(req.method))return reply(405,{});
    if(p.endsWith('/'))p+='index.html';
    if(p==='/config.js')return reply(200,'window.XZ_CONFIG={API_BASE:"/api"};','text/javascript');
    if(p==='/sw.js'&&mode!=='pwa')return reply(200,'/* local preview: no fetch handler */','text/javascript');
    const file=realpathSync(resolve(root,'.'+p)),rel=relative(root,file);
    if(rel.startsWith('..'+sep)||isAbsolute(rel)||!mime[extname(file)])return reply(404,{});
    let data=readFileSync(file);
    if(extname(file)==='.html')data=data.toString().replace(/<link\b[^>]*href="https?:\/\/[^>]*>/gi,'').replace(/<script\b[^>]*src="https?:\/\/[^>]*><\/script>/gi,'');
    return reply(200,data,mime[extname(file)]);
  }catch(err){return reply(err.code==='ENOENT'?404:400,{detail:'本地资源或请求无效'});}
});
server.listen(port,'127.0.0.1',()=>console.log('Local UI only http://'+host+' '+role+' '+mode+' | use quick demo login | Ctrl+C to stop'));
