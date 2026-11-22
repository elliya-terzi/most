import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeList,readList,listURL,DEFAULTS} from '../public/list-state.js';
test('queue state survives URL roundtrip including Cyrillic and paging',()=>{const value=normalizeList({q:'Тест + очередь',status:'waiting',assignee:'2',sort:'due_asc',pageSize:16,page:3});const url=listURL('/queue',value);assert.deepEqual(readList(url.split('?')[1]),value);});
test('archive cannot inherit hidden queue filters',()=>{const source={status:'waiting',assignee:'me',overdue:'1',q:'DEMO',priority:'high',page:3};const archive=normalizeList(source,true);assert.equal(archive.status,'');assert.equal(archive.assignee,'');assert.equal(archive.overdue,'');assert.equal(archive.q,'DEMO');assert.equal(archive.priority,'high');assert.equal(source.status,'waiting');});
test('invalid sorts, sizes and negative pages normalize safely',()=>{const x=normalizeList({sort:'DROP TABLE',page:-3,pageSize:500,status:'archived',category:'1 OR 1=1',assignee:'x'});assert.deepEqual(x,DEFAULTS);});
test('defaults serialize to a clean URL and independent object',()=>{const a=normalizeList(),b=normalizeList();a.q='Other';assert.equal(b.q,'');assert.equal(listURL('/archive',DEFAULTS),'/archive');});
test('search is bounded and empty filters are not encoded',()=>{const x=normalizeList({q:'a'.repeat(200)}),url=listURL('/queue',x);assert.equal(x.q.length,100);assert.equal(new URLSearchParams(url.split('?')[1]).has('assignee'),false);});
