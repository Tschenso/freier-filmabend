import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRTLFreePage,rtlSelectionEvidence,rtlUnavailable,RTL_FREE_PAGE} from '../src/free_catalog.mjs';
const date='2026-12-02T06:00:00.000Z';
const ep={title:'Sendung',extraDetails:'Show | Reality',highlight:'Staffel 1 • Folge 2',action:{target:{type:'layout',value_layout:{type:'video',id:'clip_123',seo:'folge-2'}}}};
const movie={title:'Gratisfilm',extraDetails:'Film | Drama',action:{target:{type:'layout',value_layout:{type:'program',id:'123',seo:'gratisfilm'}}}};
function html(...cards){
 const blocks=[{content:{items:cards.map(itemContent=>({itemContent}))}}];
 const redux={layout:{layouts:{main:{folder:{193:{blocks}}}}}};
 return 'Kostenlose Inhalte root.__dehydratedState = '+JSON.stringify({__reduxState:JSON.stringify(redux)});
}
test('only recognized episode carousels confirm an empty film selection',()=>{
 const source=html({title:'Wir schenken dir die beste Reality kostenlos und ohne Abo'},ep);
 assert.equal(parseRTLFreePage(source,RTL_FREE_PAGE,date).length,0);
 assert.equal(rtlSelectionEvidence(source,RTL_FREE_PAGE),'official-free-selection-episodes-only');
});
test('unknown, empty, missing and film-shaped responses do not confirm absence',()=>{
 for(const source of [html(),html({}),html(ep,{title:'Undokumentierter Titel'}),html(ep,movie),html(ep,{...movie,action:null}),'HTTP error']) assert.throws(()=>rtlSelectionEvidence(source,RTL_FREE_PAGE));
 assert.throws(()=>rtlSelectionEvidence(html(ep),'https://example.test/'));
});
test('explicit free film parsing remains unchanged',()=>{
 assert.equal(parseRTLFreePage(html(movie),RTL_FREE_PAGE,date)[0].title,'Gratisfilm');
});
test('fallback evidence must be unique, source-specific and fresh',()=>{
 const s={provider:'rtl',url:RTL_FREE_PAGE,accepted:0,availability:'temporarily-unavailable',evidence:'official-free-selection-episodes-only',sha256:'a'.repeat(64),fetchedAt:date};
 for(const sources of [[{...s,sha256:'bogus'}],[{...s,url:'https://example.test'}],[{...s,fetchedAt:'2026-12-01'}],[s,s],[]]) assert.equal(rtlUnavailable({sources,fetchedAt:date}),false);
 assert.equal(rtlUnavailable({sources:[s],fetchedAt:date}),true);
});
