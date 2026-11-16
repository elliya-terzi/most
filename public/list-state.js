export const SORTS={priority_due:'Сначала важные, затем по сроку',updated_desc:'Сначала обновлённые',created_desc:'Сначала созданные',due_asc:'Ближайший срок',id_asc:'По номеру'};
export const DEFAULTS={q:'',status:'',priority:'',category:'',assignee:'',overdue:'',sort:'priority_due',pageSize:8,page:1};
export function normalizeList(raw={},archive=false){
 const value={...DEFAULTS};
 value.q=String(raw.q||'').trim().slice(0,100);
 if(!archive&&['new','in_progress','waiting','resolved'].includes(raw.status))value.status=raw.status;
 if(['low','normal','high'].includes(raw.priority))value.priority=raw.priority;
 if(/^[1-9]\d*$/.test(String(raw.category||'')))value.category=String(raw.category);
 if(!archive&&(/^[1-9]\d*$/.test(String(raw.assignee||''))||['me','none'].includes(raw.assignee)))value.assignee=String(raw.assignee);
 if(!archive&&String(raw.overdue)==='1')value.overdue='1';
 if(Object.hasOwn(SORTS,raw.sort))value.sort=raw.sort;
 if([8,16,32].includes(Number(raw.pageSize)))value.pageSize=Number(raw.pageSize);
 if(Number.isInteger(Number(raw.page))&&Number(raw.page)>=1&&Number(raw.page)<=10000)value.page=Number(raw.page);
 return value;
}
export function listQuery(value,archive=false){
 const clean=normalizeList(value,archive),params=new URLSearchParams();
 for(const [k,v]of Object.entries(clean))if(v!==''&&v!==DEFAULTS[k])params.set(k,String(v));
 return params.toString();
}
export function listURL(path,value){const q=listQuery(value,path==='/archive');return path+(q?'?'+q:'');}
export function readList(search,archive=false){return normalizeList(Object.fromEntries(new URLSearchParams(search)),archive);}
