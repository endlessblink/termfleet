import type {TerminalState} from './types';
import {isDeclaredOnlyPane,presentPaneGoal} from './paneContextPresentation';
import {isSupervisedMetaProcessTask,qualityCheckUserAskLabel} from './terminalHeaderQuality';

export interface TerminalTopic {text:string; fullText:string; source:string; inferred:boolean; stale:boolean; updatedAt?:number; canAuthorize:false;}
function compactTopic(value:string) {
  const clean=value.replace(/\s+/g,' ').trim();
  if(!clean || !qualityCheckUserAskLabel(clean,{maxLength:2000}).ok || isSupervisedMetaProcessTask(clean) ||
      /\b(?:handoff from|read .*handoff|continue exactly|mcp__|TaskCreate|TaskUpdate)\b/i.test(clean) ||
      /^(?:working|running|idle|claude|codex|opencode|terminal|helper|ready|using|could not find the program)\b/i.test(clean)) return undefined;
  const purpose=clean.replace(/^(?:this session is about|we['’]re|i['’]m|i\s+|please|can you|could you|i (?:want|need) (?:you )?to|lets?|let['’]s)\s+/i,'');
  // Prefer the actual action clause when a long request has a conversational lead-in.
  const action=purpose.match(/\b(?:fix(?:ing)?|redesign(?:ing)?|build(?:ing)?|convert(?:ing)?|improv(?:ing)?|repair(?:ing)?|creat(?:ing)?|add(?:ing)?|restor(?:ing)?|ensur(?:ing)?|install(?:ing)?|updat(?:ing)?|check(?:ing)?)\b[^.!?]*/i)?.[0] ?? purpose;
  let words=action.split(/\s+/).map(word=>word.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu,'')).filter(Boolean);
  if(words.length>5) words=words.filter(word=>!/^(?:the|a|an|that|will|have)$/i.test(word));
  while(words.length && /^(?:the|a|an|to|that|is|are)$/i.test(words[0]))words.shift();
  const short=words.slice(0,5);
  while(short.length && /^(?:the|a|an|to|that|and|or|for|with|in|of|into|from|between|on|at)$/i.test(short[short.length-1]))short.pop();
  return short.length ? short.join(' ') : undefined;
}

const TRIVIAL_ACK_PROMPT = /^(?:y|yes|yes please|yes do|yes do that|do it|do that|go|go ahead|ok|okay|sure|continue|proceed|run it|try again|approve|approved|lgtm|כן|בטח|אוקיי|סבבה|תמשיך|בצע|קדימה|מעולה|תעשה את זה)[.!?\s]*$/i;

function extractScreenPromptCandidate(terminal?: TerminalState): string | undefined {
  const screen = terminal?.terminalVisibleText ?? terminal?.terminalOutput ?? '';
  if (!screen) return undefined;
  const lines = screen.replace(/\r/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const goalLine = lines[i].match(/^[•●⏺]?\s*(?:Goal|Task)\s*:\s*(.{8,})$/i);
    if (goalLine?.[1]) return goalLine[1].trim();
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    const agyPrompt = lines[i].match(/^>\s*\|\s*(.+)$/);
    const text = agyPrompt?.[1]?.trim();
    if (text && !/^(?:Type a message|Ask anything)/i.test(text) && !TRIVIAL_ACK_PROMPT.test(text) && text.split(/\s+/).length >= 2) {
      return text;
    }
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    const cliPrompt = lines[i].match(/^[❯›>]\s+(.{6,})$/);
    const text = cliPrompt?.[1]?.trim();
    if (text && !/^(?:esc to cancel|ctrl\+|cd\s|ls\b|git\s)/i.test(text) && !TRIVIAL_ACK_PROMPT.test(text)) {
      return text;
    }
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    const thought = lines[i].match(/Thought for \d+(?:\.\d+)?s\s*\(([^)]+)\)/i);
    if (thought?.[1] && !TRIVIAL_ACK_PROMPT.test(thought[1])) return thought[1];
  }
  // When the opening prompt scrolled off the top of the screen, fall back to the latest
  // meaningful agent summary/action line visible on screen.
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (/^(?:No goal yet|No task|Status unavailable|esc to cancel|\?\s+for shortcuts|accept-edits|Gemini\s+\d|Ran\s*\(|Explored\s+\d)/i.test(line)) continue;
    const bullet = line.match(/^[•●⏺✓]\s+(.{8,})$/);
    if (bullet?.[1] && !/^(?:Ran|Explored|Reading|Thinking)\b/i.test(bullet[1])) {
      return bullet[1].replace(/\s*\(ctrl\+o to expand\)\s*$/i, '').trim();
    }
  }
  return undefined;
}

/** A small, deterministic pane topic. No screen/tool/Now input and no model call. */
export function existingTerminalTopicLabel(title?:string,workspace?:string) {
  const text=title?.trim();
  return text && text!==workspace && text.split(/\s+/).length<=5 && compactTopic(text) ? text : undefined;
}

export function terminalTopic(input:{terminal?:TerminalState; manualTitle?:string; savedTitle?:string; capturedGoal?:string; now?:number}):TerminalTopic {
  const now=input.now??Date.now();
  if(input.manualTitle?.trim()) {
    const fullText=input.manualTitle.trim();
    return {text:fullText.split(/\s+/).slice(0,5).join(' '),fullText,source:'operator-label',inferred:false,stale:false,canAuthorize:false};
  }
  // TF-091: an agent pane's topic is its declared Goal, never a guess or an old tab title.
  const agentPane=input.terminal;
  const p=input.terminal;
  const screenPrompt = extractScreenPromptCandidate(p);
  if(isDeclaredOnlyPane(agentPane?.statusSummary)) {
    const goal=presentPaneGoal({manualAsk:agentPane?.mainUserAsk,summary:agentPane?.statusSummary,
      sessionId:agentPane?.providerSessionId,runId:agentPane?.activeRunId,now});
    if(goal.text) {
      return {text:compactTopic(goal.text) ?? goal.text,fullText:goal.text,source:goal.source,inferred:false,stale:goal.stale,updatedAt:goal.updatedAt,canAuthorize:false};
    }
  }
  if(input.savedTitle?.trim()) {
    const fullText=input.savedTitle.trim();
    return {text:fullText,fullText,source:'saved-label',inferred:false,stale:false,canAuthorize:false};
  }
  const summary=p?.statusSummary && (!p.providerSessionId || !p.statusSummary.sessionId || p.providerSessionId===p.statusSummary.sessionId) ? p.statusSummary : undefined;
  const goal=presentPaneGoal({manualAsk:p?.mainUserAsk,capturedGoal:input.capturedGoal,
    summary:p?.statusSummary,taskLine:p?.taskLine,sessionId:p?.providerSessionId,runId:p?.activeRunId,now});
  const candidates=[{value:goal.text,source:goal.source,at:goal.updatedAt},
    {value:summary?.mainTaskSource ? summary.mainTask : undefined,source:summary?.mainTaskSource??'captured-goal',at:summary?.updatedAt},
    {value:p?.taskLine && (!p.taskLine.expiresAt || p.taskLine.expiresAt>now) ? p.taskLine.text : undefined,source:p?.taskLine?.source??'task-line',at:p?.taskLine?.capturedAt},
    {value:p?.durableActivity?.title ?? p?.currentActivity,source:'activity',at:p?.durableActivity?.updatedAt ?? now},
    {value:screenPrompt,source:'screen-prompt',at:p?.terminalVisibleTextUpdatedAt ?? now}];
  for(const c of candidates) {
    // Rejected handoff/process chatter is never rescued by shortening it first.
    const text=c.value && compactTopic(c.value);
    if(text)return {text,fullText:c.value!,source:c.source,inferred:true,updatedAt:c.at,
      stale:!c.at || c.at>now || now-c.at>120_000,canAuthorize:false};
  }
  return {text:'Topic not yet known',fullText:'No usable pane-owned goal or task has been captured',source:'missing',inferred:false,stale:true,canAuthorize:false};
}

export const terminalTopicDetails = (topic:TerminalTopic) =>
  `${topic.inferred?'Inferred topic':topic.source==='operator-label'?'Your label':topic.source==='saved-label'?'Saved label':'Topic unknown'} · ${topic.source}${topic.stale?' · Earlier context':''}${topic.updatedAt?` · ${new Date(topic.updatedAt).toLocaleString()}`:' · Source time unknown'}\n${topic.fullText}`;
