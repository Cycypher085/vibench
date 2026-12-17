import { readQuota } from './quota.ts';
import type { AgentAdapter, RequestView } from '../interface.ts';
import { invalidRequest } from '../../errors.ts';
import { type Answers, checkSubmission } from '../../domain/question-answer.ts';
import { composeReply } from '@vibench/prompts';
import { codexDecline } from '@vibench/sessions/codex';
import { deriveView, fileTraces } from './view.ts';
import { readRequest } from './requests.ts';
function answerQuestion(request:RequestView,submission:Answers):ReturnType<AgentAdapter['answerQuestion']> {
  const body=request.request;if(body.kind!=='question'||!body.questions)throw invalidRequest('无法回答这次 Codex 提问');
  checkSubmission(body.questions,submission);
  for(const q of body.questions)if(!q.allowCustom&&submission.answers.some(a=>a.question===q.id&&a.custom!==undefined))throw invalidRequest('这一题不允许自填答案');
  if(request.detached)return {type:'message',origin:'question_answer',text:composeReply({kind:'answers',agent:'codex',detached:true,questions:body.questions,answers:submission})};
  if(submission.comment!==undefined)return {type:'interrupt_then_message',origin:'question_answer',text:composeReply({kind:'answers',agent:'codex',detached:false,questions:body.questions,answers:{...submission,comment:submission.comment}})};
  if(body.questions.some(q=>!submission.answers.some(a=>a.question===q.id)))throw invalidRequest('请回答全部题目，或者填写整体想法');
  return {type:'respond',response:{answers:Object.fromEntries(body.questions.map(q=>[q.id,{answers:[composeReply({kind:'answer',question:q,answer:submission.answers.find(a=>a.question===q.id)!})]}]))}};
}
export const codexAdapter:AgentAdapter={
  readQuota,
  agent:'codex',capabilities:{planMode:true,questions:true,side:false},readRequest,deriveView,answerQuestion,fileTraces,
  revisePlan(request,review){return {type:'message',origin:'plan_review',text:composeReply({kind:'revision',agent:'codex',native:request.request.native,detached:request.detached===true,review})};},
  declineRequest(request,reason){return {type:'respond',response:codexDecline(request,reason)};},
};
