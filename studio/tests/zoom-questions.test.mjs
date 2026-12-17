import test from 'node:test';
import assert from 'node:assert/strict';
import {questionPayload,questionsMatch} from '../src/zoom-questions.mjs';

const form={custom_questions:[{title:'Which view?',type:'single_dropdown',required:true,options:['Agree','Disagree']},{title:'Consent wording',type:'single_radio',required:true,options:['Yes','No']}]};
test('single-session Events choice payload handles the live answers schema',()=>{
  const payload=questionPayload(form);
  assert.deepEqual(payload.custom_questions[0].answers,['Agree','Disagree']);
  const saved={custom_questions:payload.custom_questions.map(({options,...question})=>({...question,question_id:'zoom-id'}))};
  assert.equal(questionsMatch(form,saved),true);
  assert.equal(questionsMatch(form,form),true);
});
test('registration stays closed when Zoom drops an answer or weakens consent',()=>{
  const saved=questionPayload(form);
  saved.custom_questions[0].answers=['Agree'];
  assert.equal(questionsMatch(form,saved),false);
  const consent=questionPayload(form);
  consent.custom_questions[1].required=false;
  assert.equal(questionsMatch(form,consent),false);
});
