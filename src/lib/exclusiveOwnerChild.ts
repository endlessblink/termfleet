import {CHILD_REQUEST_MAX_AGE_MS,parseRuntimePaneId,planChildLaunch} from './childTerminals';
import type {CanvasNode,Tab} from './types';
import type {ExclusiveOwnerRuntimeBinding} from './scopedRuntime';

export interface ExclusiveOwnerChildRequest {
  version:5; kind:'owner-exclusive-launch-v1'; requestId:string; botId:string;
  assignmentId:string; callerReceiptRef:string; coreSha256:string; tabId:string;
  paneId:string; projectId:string; cwd:string; createdAt:number;
}
type Workspace = {tabs:readonly Tab[];groups:readonly {id:string;projectRoot?:string}[];nodes:readonly CanvasNode[]};
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const token=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);

export function parseExclusiveOwnerChild(raw:string,now=Date.now()):
  {kind:'legacy'}|{kind:'invalid';reason:string}|{kind:'owner';request:ExclusiveOwnerChildRequest} {
  let v:unknown;try{v=JSON.parse(raw);}catch{return{kind:'legacy'};}
  if(!object(v)||(v.version!==5&&v.kind!=='owner-exclusive-launch-v1'))return{kind:'legacy'};
  const bad={kind:'invalid' as const,reason:'invalid-exclusive-owner-request'};
  if(v.version!==5||v.kind!=='owner-exclusive-launch-v1'||Object.keys(v).some(k=>!['version','kind','requestId','botId','assignmentId','callerReceiptRef','coreSha256','tabId','paneId','projectId','cwd','createdAt'].includes(k))
    ||!token(v.requestId)||v.requestId.length<8||!token(v.botId)||!token(v.assignmentId)||!token(v.projectId)
    ||!hash(v.callerReceiptRef)||!hash(v.coreSha256)||!uuid(v.tabId)||typeof v.paneId!=='string'
    ||parseRuntimePaneId(v.paneId)?.tabId!==v.tabId||typeof v.cwd!=='string'||!v.cwd.startsWith('/')||v.cwd.includes('\0')
    ||!Number.isSafeInteger(v.createdAt)||(v.createdAt as number)>now+1000||now-(v.createdAt as number)>CHILD_REQUEST_MAX_AGE_MS)return bad;
  return{kind:'owner',request:v as unknown as ExclusiveOwnerChildRequest};
}

export function pendingOwnerBinding(r:ExclusiveOwnerChildRequest):ExclusiveOwnerRuntimeBinding {
  return{kind:'owner-exclusive-v1',state:'pending',targetPaneId:r.paneId,creationRequestId:r.requestId,
    assignmentId:r.assignmentId,botId:r.botId,coreSha256:r.coreSha256};
}

export function planExclusiveOwnerProjection(r:ExclusiveOwnerChildRequest,w:Workspace){
  const pane=parseRuntimePaneId(r.paneId);
  if(!pane||pane.tabId!==r.tabId||w.tabs.some(t=>t.id===r.tabId||t.activePaneId===pane.paneId||t.terminals.some(p=>p.id===r.paneId))
    ||w.nodes.some(n=>n.terminalTabId===r.tabId||n.id===`terminal-map-${r.tabId}`))return{ok:false as const,reason:'exclusive-owner-target-present'};
  return planChildLaunch({request:{version:2,requestId:r.requestId,projectId:r.projectId,cwd:r.cwd,provider:'codex',task:'Owner request',createdAt:r.createdAt},...w,size:{width:1180,height:720}});
}

/** Exact projection check shared by live UI and durable checkpoint readback. */
export function pendingOwnerProjectionMatches(r:ExclusiveOwnerChildRequest,w:Workspace):boolean {
  const tabs=w.tabs.filter(t=>t.id===r.tabId),tab=tabs[0],pane=parseRuntimePaneId(r.paneId);
  const binding=tab?.scopedRuntime,expected=pendingOwnerBinding(r);
  if(tabs.length!==1||!tab||!pane||tab.activePaneId!==pane.paneId||tab.splitLayout.type!=='terminal'||tab.splitLayout.id!==pane.paneId
    ||tab.groupId!==r.projectId||tab.initialCwd!==r.cwd||tab.projectCwd!==r.cwd||tab.launchRequestId!==r.requestId||tab.unstarted!==true
    ||!object(binding)||Object.keys(binding).length!==Object.keys(expected).length
    ||Object.entries(expected).some(([key,value])=>binding[key]!==value)
    ||w.nodes.filter(n=>n.terminalTabId===r.tabId&&n.id===`terminal-map-${r.tabId}`).length!==1)return false;
  return planChildLaunch({request:{version:2,requestId:r.requestId,projectId:r.projectId,cwd:r.cwd,provider:'codex',task:'Owner request',createdAt:r.createdAt},
    ...w,tabs:w.tabs.filter(t=>t!==tab),nodes:w.nodes.filter(n=>n.terminalTabId!==r.tabId),size:{width:1180,height:720}}).ok;
}

export async function createExclusiveOwnerChild(r:ExclusiveOwnerChildRequest,d:{now?:()=>number;workspace:()=>Workspace;
  publishPending:(r:ExclusiveOwnerChildRequest)=>Promise<void>;checkpoint:(r:ExclusiveOwnerChildRequest)=>Promise<void>;
  invoke:(name:string,args:Record<string,unknown>)=>Promise<unknown>;publishReady:(r:ExclusiveOwnerChildRequest,b:ExclusiveOwnerRuntimeBinding)=>Promise<void>}) {
  if(parseExclusiveOwnerChild(JSON.stringify(r),d.now?.()??Date.now()).kind!=='owner')return{ok:false,reason:'invalid-exclusive-owner-request'};
  const plan=planExclusiveOwnerProjection(r,d.workspace());
  if(!plan.ok)return{ok:false,reason:plan.reason,reconciliationRequired:true};
  let receipt:unknown;
  try{
    await d.publishPending(r);
    await d.checkpoint(r);
    if(!pendingOwnerProjectionMatches(r,d.workspace()))throw Error('pending owner projection changed');
    // The native boundary alone owns the attempt. Never retry or fall back.
    receipt=await d.invoke('daemon_exclusive_owner_launch',{request:{version:1,botId:r.botId,assignmentId:r.assignmentId,callerReceiptRef:r.callerReceiptRef,coreSha256:r.coreSha256}});
    if(!object(receipt)||receipt.version!==1||!token(receipt.authorityId)||receipt.requestId!==r.requestId||receipt.assignmentId!==r.assignmentId
      ||receipt.coreSha256!==r.coreSha256||receipt.tabId!==r.tabId||receipt.paneId!==r.paneId||receipt.projectId!==r.projectId||receipt.cwd!==r.cwd
      ||!uuid(receipt.runtimeRunId)||receipt.argvSubmitted!==true||receipt.received!==false||!object(receipt.managedAgent)
      ||receipt.managedAgent.version!==1||receipt.managedAgent.provider!=='codex'||typeof receipt.managedAgent.task!=='string'||!receipt.managedAgent.task.trim()
      ||!pendingOwnerProjectionMatches(r,d.workspace()))throw Error('exclusive owner receipt or projection unverified');
    await d.publishReady(r,{...pendingOwnerBinding(r),state:'ready',authorityId:receipt.authorityId,runtimeRunId:receipt.runtimeRunId});
    return{ok:true,launched:true,received:false,childPaneId:r.paneId,launchReceipt:receipt};
  }catch(error){return{ok:false,reason:'exclusive-owner-launch-unverified',detail:String(error),childPaneId:r.paneId,reconciliationRequired:true,...(receipt!==undefined?{launchReceipt:receipt}:{})};}
}
