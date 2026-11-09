import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {seed} from './db/seed.mjs';
import {fail,positive,requestFields,reason,paging,permissions,transitionAllowed,STATUSES,PRIORITIES,oneOf,text} from './domain.mjs';
const projection='SELECT r.*,c.code AS client_code,c.label AS client_label,k.title AS category_title,u.display_name AS assignee_name FROM requests r JOIN clients c ON c.id=r.client_id JOIN categories k ON k.id=r.category_id LEFT JOIN users u ON u.id=r.assignee_id';
export function createStore(file){
 if(file!==':memory:')mkdirSync(dirname(file),{recursive:true});
 const db=new DatabaseSync(file);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
 db.function('fold',{deterministic:true},value=>String(value||'').toLocaleLowerCase('ru'));
 const version=db.prepare('PRAGMA user_version').get().user_version;
 if(version===0){db.exec(readFileSync(fileURLToPath(new URL('./db/001.sql',import.meta.url)),'utf8'));seed(db);}
 else if(version!==1)throw Error('Unsupported database version: '+version);
 const get=(q,...a)=>db.prepare(q).get(...a),all=(q,...a)=>db.prepare(q).all(...a),run=(q,...a)=>db.prepare(q).run(...a);
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const value=fn();db.exec('COMMIT');return value;}catch(e){db.exec('ROLLBACK');throw e;}};
 const event=(id,actor,action,why,changes={})=>run('INSERT INTO events(request_id,actor_id,action,reason,changes_json,created_at) VALUES(?,?,?,?,?,?)',id,actor,action,why,JSON.stringify(changes),Date.now());
 function item(id){const r=get(projection+' WHERE r.id=?',positive(id));if(!r)fail(404,'Обращение не найдено.');return r;}
 function view(user,r){return {...r,number:'МОСТ-'+String(r.id).padStart(4,'0'),permissions:permissions(user,r)};}
 function requireManager(user){if(user.role!=='manager')fail(403,'Этот раздел доступен только руководителю.');}
 function ensureRefs(fields){if(!get('SELECT id FROM clients WHERE id=?',fields.clientId))fail(422,'Выберите демо-клиента.',{clientId:'Клиент не найден.'});if(!get('SELECT id FROM categories WHERE id=?',fields.categoryId))fail(422,'Выберите категорию.',{categoryId:'Категория не найдена.'});}
 function due(fields,created){return created+get('SELECT target_hours FROM categories WHERE id=?',fields.categoryId).target_hours*3600000*({high:.5,normal:1,low:1.5}[fields.priority]);}
 function change(user,id,body,action,fn){
  const why=reason(body.reason),version=positive(body.version,'version');
  return tx(()=>{
   const current=item(id);if(current.version!==version)fail(409,'Обращение изменилось. Обновите карточку перед сохранением.');
   const changes=fn(current,why)||{};
   const result=run('UPDATE requests SET version=version+1,updated_at=? WHERE id=? AND version=?',Date.now(),current.id,version);
   if(!result.changes)fail(409,'Конфликт изменений. Обновите карточку.');
   event(current.id,user.id,action,why,changes);return view(user,item(current.id));
  });
 }
 return {db,get,all,run,event,requireManager,
  refs(){return {clients:all('SELECT * FROM clients ORDER BY code'),categories:all('SELECT * FROM categories ORDER BY id'),operators:all("SELECT id,display_name FROM users WHERE role='operator' ORDER BY id")};},
  list(user,params){
   const requested=paging(params),pageSize=requested.pageSize,where=[],args=[];
   const sort=params.get('sort')||'priority_due';
   const orders={priority_due:"CASE r.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,r.due_at ASC,r.id ASC",updated_desc:'r.updated_at DESC,r.id DESC',created_desc:'r.created_at DESC,r.id DESC',due_asc:'r.due_at ASC,r.id ASC',id_asc:'r.id ASC'};
   if(!Object.hasOwn(orders,sort))fail(400,'Неизвестный порядок сортировки.');
   const status=params.get('status')||'',archived=status==='archived';
   if(archived)requireManager(user);
   where.push(archived?"r.status='archived'":"r.status!='archived'");
   if(status&&!archived){oneOf(status,STATUSES,'status');where.push('r.status=?');args.push(status);}
   const priority=params.get('priority');if(priority){oneOf(priority,PRIORITIES,'priority');where.push('r.priority=?');args.push(priority);}
   const category=params.get('category');if(category){where.push('r.category_id=?');args.push(positive(category,'category'));}
   const assignee=params.get('assignee');if(assignee){if(assignee==='none')where.push('r.assignee_id IS NULL');else{where.push('r.assignee_id=?');args.push(assignee==='me'?user.id:positive(assignee,'assignee'));}}
   if(params.get('overdue')==='1'){where.push("r.status IN ('new','in_progress','waiting') AND r.due_at<?");args.push(Date.now());}
   const q=(params.get('q')||'').trim();if(q.length>100)fail(400,'Поисковый запрос слишком длинный.');
   if(q){where.push("(instr(fold(r.title),fold(?))>0 OR instr(fold(c.code),fold(?))>0 OR CAST(r.id AS TEXT)=?)");args.push(q,q,q.replace(/^МОСТ-/i,'').replace(/^0+(?=\d)/,''));}
   const clause=' WHERE '+where.join(' AND '),total=get('SELECT COUNT(*) AS n FROM requests r JOIN clients c ON c.id=r.client_id'+clause,...args).n;
   const pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(requested.page,pages);
   const items=all(projection+clause+' ORDER BY '+orders[sort]+' LIMIT ? OFFSET ?',...args,pageSize,(page-1)*pageSize).map(r=>view(user,r));
   return {items,total,page,pageSize,pages,sort};
  },
  detail(user,id){const r=item(id);if(r.status==='archived')requireManager(user);return {...view(user,r),events:all('SELECT e.*,u.display_name AS actor_name FROM events e JOIN users u ON u.id=e.actor_id WHERE request_id=? ORDER BY e.created_at DESC,e.id DESC',r.id).map(e=>({...e,changes:JSON.parse(e.changes_json),changes_json:undefined}))};},
  create(user,body){
   const fields=requestFields(body),why=reason(body.reason);ensureRefs(fields);const now=Date.now();
   return tx(()=>{const r=run("INSERT INTO requests(title,description,client_id,category_id,priority,channel,status,assignee_id,created_by,created_at,updated_at,due_at) VALUES(?,?,?,?,?,?,'new',?,?,?,?,?)",fields.title,fields.description,fields.clientId,fields.categoryId,fields.priority,fields.channel,user.role==='operator'?user.id:null,user.id,now,now,due(fields,now));const id=Number(r.lastInsertRowid);event(id,user.id,'created',why,{status:'new',priority:fields.priority});return view(user,item(id));});
  },
  edit(user,id,body){const fields=requestFields(body);ensureRefs(fields);return change(user,id,body,'edited',r=>{if(!permissions(user,r).edit)fail(403,'Редактировать можно только своё активное обращение.');const before={title:r.title,description:r.description,clientId:r.client_id,categoryId:r.category_id,priority:r.priority,channel:r.channel};if(JSON.stringify(before)===JSON.stringify(fields))fail(409,'Нет изменений для сохранения.');run('UPDATE requests SET title=?,description=?,client_id=?,category_id=?,priority=?,channel=?,due_at=? WHERE id=?',fields.title,fields.description,fields.clientId,fields.categoryId,fields.priority,fields.channel,due(fields,r.created_at),r.id);return {before,after:fields};});},
  claim(user,id,body){return change(user,id,body,'assigned',r=>{if(!permissions(user,r).claim)fail(403,'Взять можно только неназначенное новое обращение.');run("UPDATE requests SET assignee_id=?,status='in_progress' WHERE id=?",user.id,r.id);return {assignee:{from:null,to:user.id},status:{from:r.status,to:'in_progress'}};});},
  assign(user,id,body){requireManager(user);const assignee=positive(body.assigneeId,'assigneeId');if(!get("SELECT id FROM users WHERE id=? AND role='operator'",assignee))fail(422,'Назначьте оператора.',{assigneeId:'Выберите оператора.'});return change(user,id,body,'assigned',r=>{if(!permissions(user,r).assign)fail(409,'Назначение доступно только для активных обращений.');if(r.assignee_id===assignee)fail(409,'Этот оператор уже назначен.');run('UPDATE requests SET assignee_id=? WHERE id=?',assignee,r.id);return {from:r.assignee_id,to:assignee};});},
  status(user,id,body){const next=oneOf(body.status,STATUSES,'status');return change(user,id,body,'status_changed',r=>{transitionAllowed(user,r,next);const resolution=next==='resolved'?text(body.resolution,'resolution',15,2000):null;run('UPDATE requests SET status=?,resolved_at=?,resolution=? WHERE id=?',next,next==='resolved'?Date.now():null,resolution,r.id);return {from:r.status,to:next,resolution};});},
  archive(user,id,body){requireManager(user);return change(user,id,body,'archived',r=>{if(!permissions(user,r).archive)fail(409,'В архив можно отправить новое или решённое обращение. Сначала завершите активную работу.');run("UPDATE requests SET status='archived',archived_from=? WHERE id=?",r.status,r.id);return {from:r.status,to:'archived'};});},
  restore(user,id,body){requireManager(user);return change(user,id,body,'restored',r=>{if(!permissions(user,r).restore)fail(409,'Обращение не находится в архиве.');run('UPDATE requests SET status=?,archived_from=NULL WHERE id=?',r.archived_from,r.id);return {from:'archived',to:r.archived_from};});},
  note(user,id,body){return change(user,id,body,'note',r=>{if(r.status==='archived'||(user.role!=='manager'&&r.assignee_id!==user.id))fail(403,'Комментарий доступен ответственному оператору или руководителю.');return {};});},
  kpi(){
   const now=Date.now(),week=now-7*86400000;
   return get("SELECT SUM(status IN ('new','in_progress','waiting')) AS active,SUM(status='new' AND assignee_id IS NULL) AS unassigned,SUM(status IN ('new','in_progress','waiting') AND due_at<?) AS overdue,SUM(status='resolved' AND resolved_at>=?) AS resolved7,ROUND(AVG(CASE WHEN status='resolved' AND resolved_at>=? THEN (resolved_at-created_at)/3600000.0 END),1) AS avgResolutionHours FROM requests",now,week,week);
  },
  overview(user){requireManager(user);const now=Date.now();return {kpi:this.kpi(),byStatus:all("SELECT status,COUNT(*) AS count FROM requests WHERE status!='archived' GROUP BY status"),byCategory:all("SELECT k.title,COUNT(*) AS count FROM requests r JOIN categories k ON k.id=r.category_id WHERE status!='archived' GROUP BY k.id ORDER BY count DESC"),workload:all("SELECT u.id,u.display_name,COUNT(r.id) AS active,SUM(CASE WHEN r.due_at<? THEN 1 ELSE 0 END) AS overdue FROM users u LEFT JOIN requests r ON r.assignee_id=u.id AND r.status IN ('new','in_progress','waiting') WHERE u.role='operator' GROUP BY u.id",now)};},
  audit(user,params){
   requireManager(user);const requested=paging(params),pageSize=requested.pageSize,action=params.get('action');
   const allowed=['created','edited','assigned','status_changed','archived','restored','note','login','logout'];if(action)oneOf(action,allowed,'action');
   const clause=action?' WHERE e.action=?':'',args=action?[action]:[],total=get('SELECT COUNT(*) AS n FROM events e'+clause,...args).n,pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(requested.page,pages);
   return {items:all('SELECT e.*,u.display_name AS actor_name FROM events e JOIN users u ON u.id=e.actor_id'+clause+' ORDER BY e.created_at DESC,e.id DESC LIMIT ? OFFSET ?',...args,pageSize,(page-1)*pageSize).map(e=>({...e,changes:JSON.parse(e.changes_json),changes_json:undefined})),total,page,pageSize,pages};
  }
 };
}
