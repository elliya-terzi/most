import {randomBytes,scryptSync} from 'node:crypto';
export function passwordHash(password){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(password,salt,64).toString('hex');}
export function seed(db,now=Date.now()){
 const users=[['operator@most.test','Оператор 01','operator'],['operator2@most.test','Оператор 02','operator'],['manager@most.test','Руководитель стенда','manager']];
 db.exec('BEGIN');
 try{
  const u=db.prepare('INSERT INTO users(login,display_name,pass_hash,role) VALUES(?,?,?,?)');
  users.forEach(x=>u.run(x[0],x[1],passwordHash('Most-demo-2026!'),x[2]));
  const c=db.prepare('INSERT INTO clients(code,label) VALUES(?,?)');
  for(let i=1;i<=24;i++){const code='DEMO-'+String(i).padStart(4,'0');c.run(code,'Клиент '+code);}
  const categories=[['access','Доступ к демо-кабинету',24],['interface','Работа интерфейса',48],['information','Справочная информация',24],['feedback','Обратная связь',72]];
  const cat=db.prepare('INSERT INTO categories(code,title,target_hours) VALUES(?,?,?)');categories.forEach(x=>cat.run(...x));
  const titles=['Не открывается демо-профиль','Не обновляется статус учебной заявки','Нужна инструкция к разделу помощи','Ошибка отображения уведомлений','Предложение по навигации стенда','Не сохраняется настройка языка','Некорректный текст подсказки','Запрос справки о возможностях стенда','Недоступен макет страницы','Обратная связь по учебному интерфейсу'];
  const create=db.prepare('INSERT INTO requests(title,description,client_id,category_id,priority,channel,status,assignee_id,created_by,created_at,updated_at,due_at,resolved_at,resolution,archived_from) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const event=db.prepare('INSERT INTO events(request_id,actor_id,action,reason,changes_json,created_at) VALUES(?,?,?,?,?,?)');
  for(let i=0;i<42;i++){
   const status=['new','in_progress','waiting','resolved','new','in_progress','resolved','archived'][i%8],created=now-(i+2)*4*3600000;
   const assigned=status==='new'&&i%3===0?null:i%2+1,resolved=['resolved','archived'].includes(status),last=resolved?created+3*3600000:created+3600000;
   const description='Полностью вымышленный сценарий '+(i+1)+'. Требуется проверить работу учебного интерфейса и сообщить результат в журнале стенда. Настоящие банковские сведения не используются.';
   const r=create.run(titles[i%titles.length],description,i%24+1,i%4+1,['normal','high','low'][i%3],['web','office','phone'][i%3],status,assigned,1,created,last,created+[24,48,24,72][i%4]*3600000,resolved?last:null,resolved?'Работа учебного интерфейса проверена, демонстрационная проблема устранена.':null,status==='archived'?'resolved':null);
   event.run(r.lastInsertRowid,1,'created','Начальная вымышленная запись демо-стенда.',JSON.stringify({status:'new'}),created);
   if(status!=='new')event.run(r.lastInsertRowid,status==='archived'?3:assigned,'status_changed','Состояние задано сценарием вымышленной демонстрации.',JSON.stringify({from:'new',to:status}),last);
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
