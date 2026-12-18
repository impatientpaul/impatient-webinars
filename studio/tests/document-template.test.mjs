import test from 'node:test';
import assert from 'node:assert/strict';
import {documentTab,editRequests,templateStructure,templateDate,pollCues,pollAgendaIndex,agendaTable} from '../src/document-template.mjs';

const tab={tabId:'t.0',namedStyles:{styles:[{namedStyleType:'NORMAL_TEXT',textStyle:{fontSize:{magnitude:11,unit:'PT'},weightedFontFamily:{fontFamily:'Arial'}}}]}};
const paragraph=(text,start=10)=>({startIndex:start,endIndex:start+text.length+1,paragraph:{elements:[{textRun:{content:text+'\n',textStyle:{bold:true}}}],paragraphStyle:{namedStyleType:'NORMAL_TEXT',lineSpacing:125,pageBreakBefore:false}}});
const agenda=[{minutes:5,section:'Introduction',lead:'Host',purpose:'Welcome'},{minutes:18,section:'Evidence',lead:'All',purpose:'Evidence prompts'},{minutes:18,section:'Investment',lead:'All',purpose:'Investment prompts'},{minutes:17,section:'Action',lead:'All',purpose:'Action prompts'},{minutes:2,section:'Close',lead:'Host',purpose:'Thanks'}];

test('native tab response formats share the same structure',()=>{
 const body={content:[paragraph('Title')]};
 assert.deepEqual(documentTab({tabs:[{tabId:'t.0',body}]}),documentTab({tabs:[{tabProperties:{tabId:'t.0'},documentTab:{body}}]}));
});
test('unexpected document layout is rejected before content can be overwritten',()=>{
 assert.throws(()=>templateStructure({tabs:[{tabId:'t.0',body:{content:[paragraph('Unrelated document')]}}]},'agenda'),/no longer matches/);
});
test('a section edit cannot delete surrounding paragraphs or the final newline',()=>{
 const prototype=paragraph('Old title'),r=editRequests({key:'title',start:10,end:19,elements:[prototype],paragraphs:[{text:'New event title',prototype}]},tab,tab);
 assert.deepEqual(r[0],{deleteContentRange:{range:{startIndex:10,endIndex:19,tabId:'t.0'}}});
 assert.equal(r[1].insertText.location.index,10);
 assert.ok(!r.some(x=>x.updateDocumentStyle||x.deleteTableRow));
 assert.equal(r.find(x=>x.updateTextStyle).updateTextStyle.textStyle.fontSize.magnitude,11);
});
test('exporting unchanged content does not modify its formatting',()=>{
 const prototype=paragraph('Same text');assert.deepEqual(editRequests({key:'title',start:10,end:19,elements:[prototype],paragraphs:[{text:'Same text',prototype}]},tab,tab),[]);
});
test('table paragraph requests exclude unsupported page-break settings',()=>{
 const prototype=paragraph('Old');const r=editRequests({key:'row-4-1',start:10,end:13,elements:[prototype],paragraphs:[{text:'New',prototype}]},tab,tab);
 for(const x of r.filter(x=>x.updateParagraphStyle)){assert.equal(x.updateParagraphStyle.paragraphStyle.pageBreakBefore,undefined);assert.ok(!x.updateParagraphStyle.fields.includes('pageBreakBefore'));}
});
test('document dates retain the manual template’s long ordinal format in London',()=>{
 assert.equal(templateDate('2026-11-05T15:00:00Z'),'5th November 2026');
 assert.equal(templateDate('2027-01-21T15:00:00Z'),'21st January 2027');
 assert.equal(templateDate('2027-01-11T15:00:00Z'),'11th January 2027');
});
test('related polls form one running-order cue and next steps stays before closing',()=>{
 const polls=[{displayNumber:'1a',groupTitle:'Evidence',agendaIndex:1},{displayNumber:'1b',groupTitle:'Evidence',agendaIndex:1},{title:'Next steps',cue:'Before the close'}];
 assert.deepEqual(pollCues(polls,agenda,1),['Poll 1a + 1b: Evidence']);
 assert.equal(pollAgendaIndex(polls[2],agenda),3);
 assert.equal(pollAgendaIndex({title:'Opening',cue:'Welcome'},agenda),0);
});
test('running order preserves check-in and opening rows and uses the actual host',()=>{
 const w={data:{title:'Test panel',date:'2027-01-21T15:00',start:'2027-01-21T15:00:00Z',speakers:[],host:{name:'Jane Doe'},questions:[]}};
 const rows=agendaTable(w,{draftPack:{agenda},polls:[]});
 assert.equal(rows[1][0],'-0.15');assert.equal(rows[2][1],'Open ‘doors’ to webinar');assert.equal(rows[3][0],'0.02');assert.equal(rows.at(-1)[0],'0.58');assert.equal(rows[2][2],'Jane Doe');assert.equal(rows.at(-1)[2],'Jane Doe');
});
