export const STATUSES=['new','in_progress','waiting','resolved','archived'];
export const PRIORITIES=['low','normal','high'];
export const CHANNELS=['web','office','phone'];
export const LABELS={new:'Новое',in_progress:'В работе',waiting:'Ожидание',resolved:'Решено',archived:'В архиве'};
export class AppError extends Error{
 constructor(status,message,fields={}){super(message);this.status=status;this.fields=fields;}
}
export const fail=(status,message,fields)=>{throw new AppError(status,message,fields);};
export function text(value,label,min=1,max=500){
 if(typeof value!=='string'||value.trim().length<min||value.trim().length>max)fail(422,'Проверьте поля формы',{[label]:'От '+min+' до '+max+' символов.'});
 return value.trim();
}
export const reason=value=>text(value,'reason',8,500);
export function positive(value,label='id'){
 const n=Number(value);if(!Number.isSafeInteger(n)||n<1)fail(422,'Некорректное значение',{[label]:'Выберите допустимое значение.'});return n;
}
export function oneOf(value,allowed,label){
 if(!allowed.includes(value))fail(422,'Проверьте поля формы',{[label]:'Выберите значение из списка.'});return value;
}
export function requestFields(body){
 return {title:text(body.title,'title',5,120),description:text(body.description,'description',15,2000),clientId:positive(body.clientId,'clientId'),categoryId:positive(body.categoryId,'categoryId'),priority:oneOf(body.priority,PRIORITIES,'priority'),channel:oneOf(body.channel,CHANNELS,'channel')};
}
export function permissions(user,item){
 const manager=user.role==='manager',own=item.assignee_id===user.id,active=['new','in_progress','waiting'].includes(item.status);
 return {edit:active&&(manager||own),claim:!manager&&!item.assignee_id&&item.status==='new',assign:manager&&active,transition:manager||own,archive:manager&&['new','resolved'].includes(item.status),restore:manager&&item.status==='archived'};
}
export function transitionAllowed(user,item,next){
 const rights=permissions(user,item);if(!rights.transition)fail(403,'Изменять состояние может ответственный оператор или руководитель.');
 const graph={new:['in_progress'],in_progress:['waiting','resolved'],waiting:['in_progress','resolved'],resolved:user.role==='manager'?['in_progress']:[],archived:[]};
 if(!graph[item.status]?.includes(next))fail(409,'Этот переход недоступен для текущего состояния.');
 if(!item.assignee_id)fail(409,'Сначала назначьте ответственного или возьмите обращение в работу.');
 return next;
}
export function paging(params){
 const page=Number(params.get('page')||1),pageSize=Number(params.get('pageSize')||8);
 if(!Number.isSafeInteger(page)||page<1||page>10000||![8,16,32].includes(pageSize))fail(400,'Некорректная страница или размер страницы.');
 return {page,pageSize};
}
