//! First-owner ordinary Codex creation. This is separate from scoped creation.
//! Canonical host files supply the envelope; transport carries selectors only.
use serde::{Deserialize,Serialize};
use std::path::Path;
use std::io::Read;
use std::os::unix::fs::{MetadataExt,OpenOptionsExt};
use super::helper_owner::{directory,open_at,json_at,CapturedOwner};

#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ExclusiveOwnerSnapshotRequest {pub version:u16,pub caller_receipt_ref:String}

fn now_ms()->u64{std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(u64::MAX,|v|v.as_millis().try_into().unwrap_or(u64::MAX))}

impl super::PtyManager {
    /// Fresh host selection only. No reservation or process effect occurs here.
    pub fn exclusive_owner_snapshot(&self,request:ExclusiveOwnerSnapshotRequest)->Result<serde_json::Value,String>{
        if request.version!=1{return Err("admission_version".into());}
        let sources=self.owner_sources.as_ref().ok_or("exclusive_source_unconfigured")?;
        let profile=self.owner_report_launch_source.as_ref().ok_or("exclusive_source_unconfigured")?;
        let capture=sources.capture_exclusive_launch_at(&request.caller_receipt_ref,now_ms)?;
        Ok(serde_json::json!({"version":1,"authorityId":self.admission_authority_id,"capture":capture,
            "profile":{"version":1,"kind":"termcontrol","callerReceiptsDir":sources.issuer,"botRecordsDir":sources.bots,
                "ownerReportLaunch":{"version":1,"kind":"owner-report-exclusive-launch-v1","requirementsLedgerPath":profile.requirements_ledger_path,
                    "workspacePath":profile.workspace_path,"providerStatePath":profile.provider_state_path}}}))
    }
}

#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ExclusiveOwnerLaunchRequest {
    pub version:u16,pub bot_id:String,pub assignment_id:String,pub caller_receipt_ref:String,pub core_sha256:String,
}

// Field order is the cross-language contract. Every nullable field is explicit.
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct LaunchEnvelope {
    pub version:u16,pub kind:String,pub authority_id:String,pub caller_receipt_ref:String,
    pub bot_id:String,pub generation_id:String,pub issuing_turn_id:String,pub caller_session_id:String,
    pub owner_authority_revision:u64,pub claim_id:String,pub owner_message_id:String,pub request_ids:Vec<String>,
    pub request_id:String,pub tab_id:String,pub pane_id:String,pub project_id:String,pub checkout:String,pub task:String,
    pub delivery_id:String,pub framed_sha256:String,pub claim_json:String,pub helper_stop_json:String,pub report_stop_id:Option<String>,
    pub question_row_sha256s:Vec<String>,pub owner_row_sha256:String,pub request_event_sha256s:Vec<String>,pub created_at:u64,pub expires_at:u64,
}

impl LaunchEnvelope {
    pub(super) fn parse(raw:&str)->Result<Self,&'static str>{
        if raw.len()>256*1024{return Err("exclusive_envelope_invalid");}
        let envelope:Self=serde_json::from_str(raw).map_err(|_|"exclusive_envelope_invalid")?;
        if serde_json::to_string(&envelope).map_err(|_|"exclusive_envelope_invalid")?!=raw{return Err("exclusive_envelope_order");}
        let uuid=|v:&str|uuid::Uuid::parse_str(v).is_ok_and(|id|!id.is_nil()&&id.to_string()==v);
        let text=|v:&str,bound:usize|!v.is_empty()&&v.len()<=bound&&!v.chars().any(|c|c=='\0');
        if envelope.version!=1||envelope.kind!="owner-report-exclusive-launch-v1"
            ||![&envelope.authority_id,&envelope.generation_id,&envelope.issuing_turn_id,&envelope.caller_session_id,&envelope.claim_id,&envelope.request_id,&envelope.tab_id].iter().all(|v|uuid(v))
            ||envelope.bot_id.len()!=12||!envelope.bot_id.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
            ||!super::helper_owner::digest(&envelope.caller_receipt_ref)||!super::helper_owner::digest(&envelope.framed_sha256)||!super::helper_owner::digest(&envelope.owner_row_sha256)
            ||!text(&envelope.owner_message_id,512)||!text(&envelope.pane_id,128)||!text(&envelope.project_id,120)
            ||envelope.request_ids.is_empty()||envelope.request_ids.len()>100
            ||envelope.request_ids.iter().any(|id|!id.starts_with("R-")||id.len()<=2||!id[2..].bytes().all(|b|b.is_ascii_digit()))
            ||envelope.request_ids.iter().collect::<std::collections::HashSet<_>>().len()!=envelope.request_ids.len()
            ||envelope.request_event_sha256s.is_empty()||envelope.request_event_sha256s.len()>8192||envelope.request_event_sha256s.iter().any(|v|!super::helper_owner::digest(v))
            ||envelope.question_row_sha256s.len()>8192||envelope.question_row_sha256s.iter().any(|v|!super::helper_owner::digest(v))
            ||!text(&envelope.task,128*1024)||envelope.task.trim().is_empty()||envelope.task.starts_with('-')
            ||crate::handoff_native::sha256(envelope.task.as_bytes())!=envelope.framed_sha256
            ||!envelope.delivery_id.starts_with("D-")||envelope.delivery_id.len()!=10||!envelope.delivery_id[2..].bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
            ||envelope.owner_authority_revision>9_007_199_254_740_991||envelope.created_at==0||envelope.expires_at<=envelope.created_at||envelope.expires_at>9_007_199_254_740_991
            ||envelope.claim_json.len()>128*1024||envelope.helper_stop_json.len()>64*1024
            ||envelope.report_stop_id.as_ref().is_some_and(|v|!text(v,512)) {return Err("exclusive_envelope_invalid");}
        let pane_prefix=format!("terminal-{}-",envelope.tab_id);
        if !envelope.pane_id.strip_prefix(&pane_prefix).is_some_and(uuid)
            || !std::path::Path::new(&envelope.checkout).is_absolute()||envelope.checkout.len()>4096||envelope.checkout.chars().any(char::is_control)
            ||envelope.checkout.split('/').any(|v|matches!(v,"."|"..")) {return Err("exclusive_envelope_invalid");}
        Ok(envelope)
    }
}

fn selected_bytes(path:&Path,limit:u64)->Result<Vec<u8>,String>{
    if !path.is_absolute()||path.parent().is_none_or(|p|std::fs::canonicalize(p).ok().as_deref()!=Some(p)){return Err("exclusive_source_invalid".into());}
    let file=std::fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC).open(path).map_err(|_|"exclusive_source_invalid")?;
    let stat=file.metadata().map_err(|_|"exclusive_source_invalid")?;
    if !stat.is_file()||stat.uid()!=unsafe{libc::geteuid()}||stat.nlink()!=1||stat.mode()&0o022!=0||stat.len()>limit{return Err("exclusive_source_invalid".into());}
    let mut bytes=Vec::new();file.take(limit+1).read_to_end(&mut bytes).map_err(|_|"exclusive_source_invalid")?;
    if bytes.len()as u64>limit{return Err("exclusive_source_invalid".into());}Ok(bytes)
}
fn json_lines(bytes:&[u8])->Result<Vec<(&[u8],serde_json::Value)>,String>{
    if !bytes.is_empty()&&bytes.last()!=Some(&10){return Err("exclusive_source_partial".into());}
    bytes.split(|b|*b==10).filter(|line|!line.is_empty()).map(|line|{
        if line.len()>4*1024*1024{return Err("exclusive_source_invalid".into());}
        serde_json::from_slice(line).map(|row|(line,row)).map_err(|_|"exclusive_source_invalid".into())
    }).collect()
}

// Match the host's nontransitive brief relation, not a whole-ledger hash. The
// canonical fold itself remains owned by TermControl; this is its narrow source
// selection fence. Unknown selected event bytes still invalidate the envelope.
fn request_sources(rows:&[(&[u8],serde_json::Value)],e:&LaunchEnvelope)->Result<Vec<String>,String>{
    let mut scopes=std::collections::HashMap::<String,(Option<String>,std::collections::HashSet<String>)>::new();
    for(_,row)in rows{
        let Some(id)=row["id"].as_str()else{continue;};
        if row["e"]=="capture"{
            let project=row["project"].as_str().map(String::from);
            let topics=row["topics"].as_array().map(|v|v.iter().filter_map(|v|v.as_str().map(String::from)).collect()).unwrap_or_default();
            scopes.insert(id.into(),(project,topics));
        }else if row["e"]=="topic"{if let Some((_,topics))=scopes.get_mut(id){
            if row["replace"]==true{topics.clear();}
            if let Some(values)=row["topics"].as_array(){for value in values{topics.insert(value.as_str().ok_or("exclusive_request_source")?.into());}}
        }}
    }
    let mut projects=std::collections::HashSet::new();let mut named_topics=std::collections::HashSet::new();
    for id in &e.request_ids{let(project,topics)=scopes.get(id).ok_or("exclusive_request_source")?;projects.insert(project.clone().ok_or("exclusive_request_source")?);named_topics.extend(topics.iter().cloned());}
    let mut expanded:std::collections::HashSet<String>=e.request_ids.iter().cloned().collect();
    for(id,(project,topics))in &scopes{if project.as_ref().is_some_and(|project|projects.contains(project))&&topics.iter().any(|t|named_topics.contains(t)){expanded.insert(id.clone());}}
    let selected_topics:std::collections::HashSet<_>=expanded.iter().filter_map(|id|scopes.get(id)).flat_map(|(_,topics)|topics.iter().cloned()).collect();
    let own_by=format!("bot:{}:owner-dispatch:{}",e.bot_id,e.claim_id);
    let mut hashes=Vec::new();
    for(raw,row)in rows{
        let named=row["id"].as_str().is_some_and(|id|e.request_ids.iter().any(|v|v==id));
        if row["e"]=="assign"&&named&&row["by"]==own_by&&row["pane"]==e.pane_id&&row["delivery"]==e.delivery_id{continue;}
        if row["id"].as_str().is_some_and(|id|expanded.contains(id))
            ||matches!(row["e"].as_str(),Some("topic-meta"|"topic-alias"))&&row["topic"].as_str().is_some_and(|t|selected_topics.contains(t))
            ||row["e"]=="archive-stale"{hashes.push(crate::handoff_native::sha256(raw));}
    }
    if hashes.is_empty()||hashes.len()>8192{return Err("exclusive_request_source".into());}Ok(hashes)
}
fn question_sources(rows:&[(&[u8],serde_json::Value)])->Vec<String>{
    let truthy=|value:&serde_json::Value|match value{serde_json::Value::Null=>false,serde_json::Value::Bool(v)=>*v,serde_json::Value::Number(v)=>v.as_f64()!=Some(0.0),serde_json::Value::String(v)=>!v.is_empty(),_=>true};
    let questions:std::collections::HashSet<&str>=rows.iter().filter(|(_,row)|row["role"]=="bot"&&truthy(&row["question"])).filter_map(|(_,row)|row["id"].as_str()).collect();
    rows.iter().filter(|(_,row)|row["role"]=="bot"&&truthy(&row["question"])
        ||row["role"]=="question-resolution"&&row["questionId"].as_str().is_some_and(|id|questions.contains(id))
        ||row["role"]=="operator"&&row["answerTo"].as_str().is_some_and(|id|questions.contains(id))||row["role"]=="terminal-ask")
        .map(|(raw,_)|crate::handoff_native::sha256(raw)).collect()
}

pub(super) struct ExclusiveLaunchGuard {
    pub envelope:LaunchEnvelope,pub capture:CapturedOwner,locks:Vec<crate::mutation_lock::MutationLock>,
}
impl ExclusiveLaunchGuard {
    pub(super) fn validate_locks(&self)->Result<(),String>{for lock in &self.locks{lock.validate()?;}Ok(())}
    pub(super) fn validate_effect(&self,manager:&super::PtyManager)->Result<(),String>{
        self.validate_locks()?;
        if self.envelope.expires_at<=now_ms(){return Err("exclusive_authority_expired".into());}
        let current=manager.owner_sources.as_ref().ok_or("exclusive_source_unconfigured")?.capture_exclusive_launch_at(&self.envelope.caller_receipt_ref,now_ms)?;
        if current.owner_id!=self.capture.owner_id||current.generation_id!=self.capture.generation_id||current.issuing_turn_id!=self.capture.issuing_turn_id
            ||current.caller_receipt_ref!=self.capture.caller_receipt_ref||current.provider!=self.capture.provider||current.session_id!=self.capture.session_id{return Err("exclusive_caller_changed".into());}
        self.validate_locks()
    }
}

impl super::PtyManager {
    fn read_exclusive_envelope(&self,request:&ExclusiveOwnerLaunchRequest)->Result<LaunchEnvelope,String>{
        if request.version!=1||request.bot_id.len()!=12||!request.bot_id.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
            ||!super::helper_owner::digest(&request.core_sha256)||!super::helper_owner::digest(&request.caller_receipt_ref){return Err("exclusive_request_invalid".into());}
        let sources=self.owner_sources.as_ref().ok_or("exclusive_source_unconfigured")?;
        let bot=json_at(&open_at(&directory(&sources.bots)?,&request.bot_id,true)?,"bot.json",4*1024*1024)?;
        let record=&bot["ownerAssignments"][&request.assignment_id];let intent=&record["reportIntent"];let core=&intent["core"];
        let raw_core=intent["coreJson"].as_str().ok_or("exclusive_intent_invalid")?;
        if intent["version"]!=2||intent["kind"]!="owner-report-exclusive-launch-v2"||intent["coreSha256"]!=request.core_sha256
            ||raw_core.len()>512*1024||crate::handoff_native::sha256(raw_core.as_bytes())!=request.core_sha256
            ||serde_json::from_str::<serde_json::Value>(raw_core).map_err(|_|"exclusive_intent_invalid")?!=*core
            ||record["dispatch"]["state"]!="launch-attempted" {return Err("exclusive_intent_invalid".into());}
        let raw=core["launchEnvelopeJson"].as_str().ok_or("exclusive_intent_invalid")?;
        if core["launchEnvelopeSha256"]!=crate::handoff_native::sha256(raw.as_bytes()){return Err("exclusive_envelope_invalid".into());}
        let e=LaunchEnvelope::parse(raw)?;
        if e.bot_id!=request.bot_id||e.claim_id!=request.assignment_id||e.caller_receipt_ref!=request.caller_receipt_ref
            ||e.authority_id!=self.admission_authority_id||record["dispatch"]["attemptId"]!=e.request_id{return Err("exclusive_binding".into());}
        let a=&core["assignment"];
        for(key,expected)in [("botId",e.bot_id.as_str()),("claimId",&e.claim_id),("generationId",&e.generation_id),("issuingTurnId",&e.issuing_turn_id),("ownerMessageId",&e.owner_message_id),("paneId",&e.pane_id),("deliveryId",&e.delivery_id),("framedSha256",&e.framed_sha256)]{
            if a[key]!=expected{return Err("exclusive_binding".into());}
        }
        if a["provider"]!="codex"||a["requestIds"]!=serde_json::json!(e.request_ids)||core["callerSessionId"]!=e.caller_session_id{return Err("exclusive_binding".into());}
        Ok(e)
    }

    // Called only after ensure_lock. Nonblocking fixed-inode locks remain held
    // through the actual spawn; canonical writers never wait on ensure_lock.
    pub(super) fn validate_exclusive_launch(&self,request:&ExclusiveOwnerLaunchRequest)->Result<ExclusiveLaunchGuard,String>{
        let sources=self.owner_sources.as_ref().ok_or("exclusive_source_unconfigured")?;
        let profile=self.owner_report_launch_source.as_ref().ok_or("exclusive_source_unconfigured")?;
        if profile.provider_state_path!=sources.bots.join("provider-state.json"){return Err("exclusive_source_mismatch".into());}
        let bot_path=sources.bots.join(format!("{}.bot-write",request.bot_id));let bot_folder=sources.bots.join(&request.bot_id);
        // The chat may be the old file or the record; the lock is the one its writers hold, checked again once held.
        let bot_dir=open_at(&directory(&sources.bots)?,&request.bot_id,true)?;
        let chat_path=super::bot_chat::lock_source(&bot_dir,&bot_folder)?;
        let mut locks=Vec::new();for source in [&bot_path,&chat_path,&profile.requirements_ledger_path,&profile.workspace_path,&profile.provider_state_path]{locks.push(crate::mutation_lock::MutationLock::acquire(source)?);}
        if super::bot_chat::lock_source(&bot_dir,&bot_folder)?!=chat_path{return Err("exclusive_chat_changed".into());}
        let envelope=self.read_exclusive_envelope(request)?;
        let capture=sources.capture_exclusive_launch_at(&request.caller_receipt_ref,now_ms)?;
        if capture.owner_id!=envelope.bot_id||capture.generation_id!=envelope.generation_id||capture.issuing_turn_id!=envelope.issuing_turn_id||capture.session_id!=envelope.caller_session_id{return Err("exclusive_caller_changed".into());}
        let bot=json_at(&open_at(&directory(&sources.bots)?,&request.bot_id,true)?,"bot.json",4*1024*1024)?;
        let claim:serde_json::Value=serde_json::from_str(&envelope.claim_json).map_err(|_|"exclusive_claim_invalid")?;
        let stop:serde_json::Value=serde_json::from_str(&envelope.helper_stop_json).map_err(|_|"exclusive_stop_invalid")?;
        if bot["ownerTaskReturn"]!=claim||bot["ownerAuthorityRevision"].as_u64().unwrap_or(0)!=envelope.owner_authority_revision
            ||bot["helperStop"]!=stop||bot["coordinationReportStopId"]!=serde_json::json!(envelope.report_stop_id)
            ||envelope.expires_at<=now_ms()||envelope.created_at>now_ms(){return Err("exclusive_authority_changed".into());}
        let chats=if chat_path.ends_with("chat.jsonl"){selected_bytes(&chat_path,64*1024*1024)?}else{super::bot_chat::bytes(&bot_dir,64*1024*1024)?};let rows=json_lines(&chats)?;
        let owner:Vec<_>=rows.iter().filter(|(_,row)|row["id"]==envelope.owner_message_id).collect();
        if owner.len()!=1||crate::handoff_native::sha256(owner[0].0)!=envelope.owner_row_sha256||question_sources(&rows)!=envelope.question_row_sha256s{return Err("exclusive_chat_changed".into());}
        let ledger=selected_bytes(&profile.requirements_ledger_path,64*1024*1024)?;
        if request_sources(&json_lines(&ledger)?,&envelope)?!=envelope.request_event_sha256s{return Err("exclusive_requests_changed".into());}
        if std::fs::canonicalize(&envelope.checkout).ok().as_deref()!=Some(Path::new(&envelope.checkout))||!Path::new(&envelope.checkout).is_dir(){return Err("exclusive_project_changed".into());}
        let workspace:serde_json::Value=serde_json::from_slice(&selected_bytes(&profile.workspace_path,64*1024*1024)?).map_err(|_|"exclusive_workspace_invalid")?;
        let groups=workspace["groups"].as_array().ok_or("exclusive_project_changed")?;
        let matches:Vec<_>=groups.iter().filter(|g|g["id"]==envelope.project_id).collect();
        if matches.len()!=1||matches[0]["projectRoot"]!=envelope.checkout||groups.iter().filter(|g|g["projectRoot"]==envelope.checkout).count()!=1{return Err("exclusive_project_changed".into());}
        validate_pending_card(&workspace,&envelope.tab_id,&envelope.pane_id,&envelope.project_id,&envelope.checkout,&envelope.request_id,&envelope.claim_id,&envelope.bot_id,&request.core_sha256)?;
        let guard=ExclusiveLaunchGuard{envelope,capture,locks};guard.validate_locks()?;Ok(guard)
    }
}

#[cfg(test)]
mod tests {
    fn envelope()->super::LaunchEnvelope {
        let raw=serde_json::json!({"version":1,"kind":"owner-report-exclusive-launch-v1","authorityId":"11111111-1111-4111-8111-111111111111","callerReceiptRef":"a".repeat(64),"botId":"123456abcdef","generationId":"22222222-2222-4222-8222-222222222222","issuingTurnId":"33333333-3333-4333-8333-333333333333","callerSessionId":"44444444-4444-4444-8444-444444444444","ownerAuthorityRevision":0,"claimId":"55555555-5555-4555-8555-555555555555","ownerMessageId":"owner","requestIds":["R-1"],"requestId":"66666666-6666-4666-8666-666666666666","tabId":"77777777-7777-4777-8777-777777777777","paneId":"terminal-77777777-7777-4777-8777-777777777777-88888888-8888-4888-8888-888888888888","projectId":"project","checkout":"/tmp","task":"Do the exact work","deliveryId":"D-1234abcd","framedSha256":crate::handoff_native::sha256(b"Do the exact work"),"claimJson":"{}","helperStopJson":"null","reportStopId":null,"questionRowSha256s":[],"ownerRowSha256":"b".repeat(64),"requestEventSha256s":["c".repeat(64)],"createdAt":1,"expiresAt":9000});
        serde_json::from_value(raw).unwrap()
    }
    #[test]
    fn exclusive_envelope_requires_order_bound_task_safe_integers_and_exact_fields(){
        let e=envelope();let raw=serde_json::to_string(&e).unwrap();assert_eq!(super::LaunchEnvelope::parse(&raw).unwrap(),e);
        let mut changed=e.clone();changed.task.push('!');assert!(super::LaunchEnvelope::parse(&serde_json::to_string(&changed).unwrap()).is_err());
        changed=e.clone();changed.owner_authority_revision=9_007_199_254_740_992;assert!(super::LaunchEnvelope::parse(&serde_json::to_string(&changed).unwrap()).is_err());
        let mut fields:serde_json::Value=serde_json::from_str(&raw).unwrap();fields["proof"]=true.into();assert!(super::LaunchEnvelope::parse(&fields.to_string()).is_err());
        fields.as_object_mut().unwrap().remove("proof");assert!(super::LaunchEnvelope::parse(&fields.to_string()).is_err(),"sorted JSON cannot change ordered contract");
        fields.as_object_mut().unwrap().remove("reportStopId");assert!(super::LaunchEnvelope::parse(&fields.to_string()).is_err(),"null must be explicit");
    }
    #[test]
    fn exclusive_pending_card_exact_binding_and_ready_reuse_are_checked(){
        let e=envelope();let leaf=e.pane_id.strip_prefix(&format!("terminal-{}-",e.tab_id)).unwrap();
        let tab=serde_json::json!({"id":e.tab_id,"activePaneId":leaf,"splitLayout":{"id":leaf,"type":"terminal"},"groupId":e.project_id,"initialCwd":e.checkout,"projectCwd":e.checkout,"launchRequestId":e.request_id,"unstarted":true,"scopedRuntime":{"kind":"owner-exclusive-v1","state":"pending","targetPaneId":e.pane_id,"creationRequestId":e.request_id,"assignmentId":e.claim_id,"botId":e.bot_id,"coreSha256":"core"}});
        let validate=|w:&serde_json::Value|super::validate_pending_card(w,&e.tab_id,&e.pane_id,&e.project_id,&e.checkout,&e.request_id,&e.claim_id,&e.bot_id,"core");
        let w=serde_json::json!({"tabs":[tab.clone()]});assert!(validate(&w).is_ok());
        for key in ["state","targetPaneId","creationRequestId","assignmentId","botId","coreSha256"]{let mut w=w.clone();w["tabs"][0]["scopedRuntime"][key]="changed".into();assert!(validate(&w).is_err(),"{key}");}
        let mut duplicate=w.clone();duplicate["tabs"].as_array_mut().unwrap().push(tab);assert!(validate(&duplicate).is_err());
    }
    #[test]
    fn exclusive_question_sources_match_raw_truthy_question_rows_without_requiring_id(){
        let raw=b"{\"role\":\"bot\",\"question\":{}}\n{\"role\":\"bot\",\"id\":\"falsey\",\"question\":0}\n";
        let rows=super::json_lines(raw).unwrap();assert_eq!(super::question_sources(&rows),vec![crate::handoff_native::sha256(rows[0].0)]);
    }
    #[test]
    fn exclusive_request_source_ignores_only_exact_own_assignment_and_unrelated_progress(){
        let e=envelope();
        let selected=|events:Vec<serde_json::Value>|{let raw=events.iter().map(|v|serde_json::to_string(v).unwrap()+"\n").collect::<String>();super::request_sources(&super::json_lines(raw.as_bytes()).unwrap(),&e).unwrap()};
        let base=vec![serde_json::json!({"e":"capture","id":"R-1","project":"project","topics":["topic"]}),serde_json::json!({"e":"capture","id":"R-2","project":"project","topics":["other"]})];
        let expected=selected(base.clone());
        let mut unrelated=base.clone();unrelated.push(serde_json::json!({"e":"capture","id":"R-3","topics":["other"]}));assert_eq!(selected(unrelated),expected,"unrelated capture without project must not revoke");
        let own=serde_json::json!({"e":"assign","id":"R-1","by":format!("bot:{}:owner-dispatch:{}",e.bot_id,e.claim_id),"pane":e.pane_id,"delivery":e.delivery_id});
        let mut events=base.clone();events.push(own.clone());assert_eq!(selected(events),expected);
        let mut events=base.clone();events.push(serde_json::json!({"e":"status","id":"R-2","status":"done"}));assert_eq!(selected(events),expected);
        for key in ["by","pane","delivery"]{let mut changed=own.clone();changed[key]="wrong".into();let mut events=base.clone();events.push(changed);assert_ne!(selected(events),expected,"{key}");}
        let mut events=base.clone();events.push(serde_json::json!({"e":"topic","id":"R-2","topics":["topic"]}));assert_ne!(selected(events),expected,"newly related scope must revoke");
        let mut events=base.clone();events.push(serde_json::json!({"e":"topic-meta","topic":"topic","label":"changed"}));assert_ne!(selected(events),expected);
    }
    #[test]
    fn exclusive_native_attempt_cannot_be_replayed_after_outcome_unknown(){
        let root=std::env::temp_dir().join(format!("tf-exclusive-consume-{}",uuid::Uuid::new_v4()));std::fs::create_dir(&root).unwrap();
        let manager=super::super::PtyManager::with_persistence_dir(root.clone());let e=envelope();
        let request=super::ExclusiveOwnerLaunchRequest{version:1,bot_id:e.bot_id.clone(),assignment_id:e.claim_id.clone(),caller_receipt_ref:e.caller_receipt_ref.clone(),core_sha256:"d".repeat(64)};
        let capture=super::CapturedOwner{owner_id:e.bot_id.clone(),generation_id:e.generation_id.clone(),issuing_turn_id:e.issuing_turn_id.clone(),caller_receipt_ref:e.caller_receipt_ref.clone(),provider:"codex".into(),session_id:e.caller_session_id.clone(),captured_at_ms:1};
        let guard=super::ExclusiveLaunchGuard{envelope:e,capture,locks:vec![]};assert!(manager.consume_exclusive_launch(&request,&guard).is_ok());
        assert_eq!(manager.consume_exclusive_launch(&request,&guard).unwrap_err(),"exclusive_attempt_consumed");
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn exclusive_visible_card_must_exist_before_launch() {
        let workspace=serde_json::json!({"tabs":[]});
        assert!(super::validate_pending_card(&workspace,"tab","pane","project","/tmp","request","assignment","bot","core").is_err());
    }
}
fn validate_pending_card(workspace:&serde_json::Value,tab:&str,pane:&str,project:&str,cwd:&str,request:&str,assignment:&str,bot:&str,core:&str)->Result<(),String>{
    let tabs=workspace["tabs"].as_array().ok_or("exclusive_pending_card_missing")?;
    let matches:Vec<_>=tabs.iter().filter(|t|t["id"]==tab).collect();
    let leaf=pane.strip_prefix(&format!("terminal-{tab}-")).ok_or("exclusive_pending_card_changed")?;
    let expected=serde_json::json!({"kind":"owner-exclusive-v1","state":"pending","targetPaneId":pane,"creationRequestId":request,"assignmentId":assignment,"botId":bot,"coreSha256":core});
    if matches.len()!=1 {return Err("exclusive_pending_card_missing".into());}
    let t=matches[0];
    if t["activePaneId"]!=leaf||t["splitLayout"]!=serde_json::json!({"id":leaf,"type":"terminal"})||t["groupId"]!=project
        ||t["initialCwd"]!=cwd||t["projectCwd"]!=cwd||t["launchRequestId"]!=request||t["unstarted"]!=true||t["scopedRuntime"]!=expected
        ||tabs.iter().filter(|other|other["scopedRuntime"]["targetPaneId"]==pane).count()!=1 {return Err("exclusive_pending_card_changed".into());}
    Ok(())
}

impl super::PtyManager {
    pub(super) fn consume_exclusive_launch(&self,request:&ExclusiveOwnerLaunchRequest,guard:&ExclusiveLaunchGuard)->Result<(),String>{
        let e=&guard.envelope;
        let mut registry=self.ptys.lock().map_err(|_|"admission_unavailable")?;
        if registry.contains_key(&e.pane_id)||registry.owners.values().any(|owner|owner.work.contains_key(&e.request_id)){return Err("exclusive_attempt_consumed".into());}
        let dir=self.persist_dir.as_ref().ok_or("exclusive_persistence_required")?;
        for path in [super::meta_path(dir,&e.pane_id),super::scrollback_path(dir,&e.pane_id),super::history_path(dir,&e.pane_id),super::lifecycle_path(dir,&e.pane_id)] {
            if !matches!(std::fs::symlink_metadata(path),Err(error) if error.kind()==std::io::ErrorKind::NotFound){return Err("exclusive_target_owned".into());}
        }
        let key=(guard.capture.owner_id.clone(),guard.capture.generation_id.clone());
        if !registry.owners.contains_key(&key)&&registry.owners.len()>=super::OWNER_IDENTITY_LIMIT{return Err("admission_capacity".into());}
        let owner=registry.owners.entry(key).or_default();
        let state=owner.admission.reserve(&e.request_id)?;
        let receipt=super::OwnerAdmissionReceipt{version:1,authority_id:self.admission_authority_id.clone(),capture:guard.capture.clone(),owner_revision:state.revision,pending:state.pending,state:state.state,automatic_close_enabled:false,work_id:Some(e.request_id.clone()),owner_reservation_id:state.reservation_id};
        owner.work.insert(e.request_id.clone(),super::helper_owner::OwnerWork{intent:super::helper_owner::OwnerIntent{kind:"createHelper".into(),source_id:e.claim_id.clone(),sha256:request.core_sha256.clone()},receipt});
        // This reservation is deliberately retained on every later error/lost ACK.
        Ok(())
    }
    pub fn exclusive_owner_launch(&self,request:ExclusiveOwnerLaunchRequest)->Result<serde_json::Value,String>{
        let e=self.read_exclusive_envelope(&request)?;
        let _operation=self.ordinary_operation()?;self.deny_protected_effect(&e.pane_id)?;
        let launch=super::ManagedAgentLaunch{version:1,provider:"codex".into(),task:e.task.clone(),model:None,effort:None,resume:None,#[cfg(test)]test_program:None};
        let(id,reused)=self.ensure_with_sink_mode(super::DetachedPtyEventSink,Some(e.pane_id.clone()),Some(e.checkout.clone()),None,Some(80),Some(24),None,None,Some(&launch),None,Some(&request))?;
        let registry=self.ptys.lock().map_err(|_|"exclusive_outcome_unknown")?;
        let entry=registry.get(&id).ok_or("exclusive_outcome_unknown")?;
        if reused||entry.managed_agent.as_ref()!=Some(&launch){return Err("exclusive_outcome_unknown".into());}
        Ok(serde_json::json!({"version":1,"authorityId":self.admission_authority_id,"requestId":e.request_id,"assignmentId":e.claim_id,"coreSha256":request.core_sha256,
            "tabId":e.tab_id,"paneId":id,"projectId":e.project_id,"cwd":e.checkout,"runtimeRunId":entry.runtime_run_id,
            "managedAgent":{"version":1,"provider":"codex","task":e.task},"argvSubmitted":true,"received":false}))
    }
}
