import {createServer} from 'node:http';
import {randomBytes,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStore} from './store.mjs';
import {fail} from './domain.mjs';
const root=dirname(fileURLToPath(import.meta.url)),derive=promisify(scrypt),hash=x=>createHash('sha256').update(x).digest('hex');
const ttl=8*3600000;
export function makeApp({dbFile=resolve(root,'data/most.sqlite')}={}){
 const store=createStore(dbFile),attempts=new Map();
 const session=req=>{const token=/\bmost=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];if(!token)return null;return store.get('SELECT s.csrf,s.token_hash,u.id,u.login,u.display_name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?',hash(token),Date.now())||null;};
 const publicUser=s=>s?{id:s.id,login:s.login,display_name:s.display_name,role:s.role}:null;
 async function body(req){
  if(req.headers['content-type']?.split(';')[0]!=='application/json')fail(415,'Нужен JSON.');
  let size=0,parts=[];for await(const part of req){size+=part.length;if(size>32768)fail(413,'Слишком большой запрос.');parts.push(part);}
  let x;try{x=JSON.parse(Buffer.concat(parts));}catch{fail(400,'Неверный JSON.');}if(!x||typeof x!=='object'||Array.isArray(x))fail(400,'Нужен объект JSON.');return x;
 }
 const server=createServer(async(req,res)=>{
  const json=(status,x)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(status===204?'':JSON.stringify(x));};
  res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  try{
   const url=new URL(req.url,'http://localhost'),p=url.pathname,m=req.method;
   if(p.startsWith('/api/')){
    if(m==='GET'&&p==='/api/health')return json(200,{ok:true,app:'most',schema:1});
    if(!['GET','HEAD'].includes(m)&&req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)fail(403,'Недопустимый источник запроса.');
    const s=session(req);
    if(m==='GET'&&p==='/api/me')return json(200,{user:publicUser(s),csrf:s?.csrf||null});
    if(m==='POST'&&p==='/api/login'){
     const key=req.socket.remoteAddress,now=Date.now();for(const [k,v]of attempts)if(v.until<=now)attempts.delete(k);const count=attempts.get(key)||{n:0,until:now+60000};if(++count.n>30)fail(429,'Слишком много попыток. Подождите минуту.');attempts.set(key,count);
     const x=await body(req);if(typeof x.login!=='string'||x.login.length>254||typeof x.password!=='string'||x.password.length>128)fail(422,'Введите логин и пароль.',{login:'Введите демо-логин.',password:'Введите пароль.'});
     const user=store.get('SELECT * FROM users WHERE login=?',x.login.trim().toLowerCase()),[salt,digest]=(user?.pass_hash||'0'.repeat(32)+':'+'0'.repeat(128)).split(':');
     if(!timingSafeEqual(await derive(x.password,salt,64),Buffer.from(digest,'hex'))||!user)fail(401,'Логин или пароль не совпали.',{password:'Проверьте логин и пароль.'});
     const token=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex');store.run('DELETE FROM sessions WHERE expires<=?',now);if(s)store.run('DELETE FROM sessions WHERE token_hash=?',s.token_hash);store.run('INSERT INTO sessions VALUES(?,?,?,?)',hash(token),user.id,csrf,now+ttl);store.event(null,user.id,'login','Вход в локальный учебный стенд.');
     res.setHeader('Set-Cookie','most='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+ttl/1000);return json(200,{user:publicUser(user),csrf});
    }
    if(!s)fail(401,'Войдите в систему.');
    if(!['GET','HEAD'].includes(m)&&req.headers['x-csrf-token']!==s.csrf)fail(403,'Защитный токен недействителен. Обновите страницу.');
    if(m==='POST'&&p==='/api/logout'){await body(req);store.run('DELETE FROM sessions WHERE token_hash=?',s.token_hash);store.event(null,s.id,'logout','Выход из локального учебного стенда.');res.setHeader('Set-Cookie','most=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');return json(204);}
    if(m==='GET'&&p==='/api/refs')return json(200,store.refs());
    if(m==='GET'&&p==='/api/kpi')return json(200,store.kpi());
    if(m==='GET'&&p==='/api/overview')return json(200,store.overview(s));
    if(m==='GET'&&p==='/api/audit')return json(200,store.audit(s,url.searchParams));
    if(p==='/api/requests'){
     if(m==='GET')return json(200,store.list(s,url.searchParams));
     if(m==='POST')return json(201,store.create(s,await body(req)));
    }
    const match=/^\/api\/requests\/(\d+)(?:\/(claim|assign|status|restore|notes))?$/.exec(p);
    if(match){const [,id,action]=match;if(!action){
      if(m==='GET')return json(200,store.detail(s,id));
      if(m==='PUT')return json(200,store.edit(s,id,await body(req)));
      if(m==='DELETE')return json(200,store.archive(s,id,await body(req)));
     }else if(m==='POST'){const fn={claim:'claim',assign:'assign',status:'status',restore:'restore',notes:'note'}[action];return json(200,store[fn](s,id,await body(req)));}}
    fail(404,'API-маршрут не найден.');
   }
   if(!['GET','HEAD'].includes(m))fail(405,'Метод не поддерживается.');
   const appRoute=/^\/(?:login|queue|archive|overview|audit|guide|requests\/(?:new|\d+(?:\/edit)?))?\/?$/.test(p);
   const file=appRoute?'index.html':p.slice(1);
   if(!['index.html','app.js','list-state.js','styles.css','mark.svg'].includes(file))fail(404,'Файл не найден.');
   const content=readFileSync(resolve(root,'public',file));res.writeHead(200,{'Content-Type':({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'})[extname(file)],'Content-Length':content.length,'Cache-Control':'no-cache'});res.end(m==='HEAD'?undefined:content);
  }catch(e){if(res.headersSent){res.destroy();return;}if(!e.status)console.error(e);json(e.status||500,{error:e.status?e.message:'Внутренняя ошибка. Повторите запрос.',fields:e.fields||{}});}
 });
 server.on('close',()=>store.db.close());return {server,store};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const host=process.env.MOST_HOST||'127.0.0.1';if(!['127.0.0.1','::1'].includes(host))throw Error('Мост предназначен только для loopback.');
 const port=Number(process.env.MOST_PORT||3001);const {server}=makeApp({dbFile:process.env.MOST_DB_FILE||resolve(root,'data/most.sqlite')});
 server.listen(port,host,()=>console.log('Мост: http://'+(host==='::1'?'[::1]':host)+':'+port));
}
