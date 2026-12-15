//! Cooperative creator attribution, not isolation from the same Unix user.
//! Roots come only from selected host config; tests use synthetic files.

use serde::{Deserialize, Serialize};
use std::fs::{File, OpenOptions};
use std::io::Read;
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OwnerIntent { pub kind: String, pub source_id: String, pub sha256: String }
impl OwnerIntent {
    pub(super) fn validate(&self) -> Result<(), &'static str> {
        if !matches!(self.kind.as_str(), "createHelper" | "ownerWork" | "delivery")
            || !super::valid_admission_id(&self.source_id, 128) || !digest(&self.sha256) { return Err("admission_invalid"); }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OwnerSnapshotRequest { pub version: u16, pub caller_receipt_ref: String }

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OwnerReserveRequest {
    pub version: u16, pub caller_receipt_ref: String, pub authority_id: String,
    pub work_id: String, pub intent: OwnerIntent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScopedHelperPolicy {
    pub version: u16, pub kind: String, pub checkout: String, pub writable_roots: Vec<String>,
    pub network: bool, pub plugins: bool, pub hooks: bool, pub mcp: bool,
    pub delegation: bool, pub post_exit_shell: bool,
    pub prompt: String, pub delivery_id: String, pub owner_ref: String,
    pub request_ids: Vec<String>, pub assignment_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrepareHelperCreationRequest {
    pub version: u16, pub authority_id: String, pub caller_receipt_ref: String,
    pub creation_request_id: String, pub target_pane_id: String, pub scope_policy: ScopedHelperPolicy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpawnPreparedHelperRequest {
    pub version: u16, pub authority_id: String, pub creation_request_id: String, pub reservation_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelperCreationReceipt {
    pub version: u16, pub authority_id: String, pub creation_request_id: String,
    pub reservation_id: String, pub target_pane_id: String,
    #[serde(flatten)]
    pub capture: CapturedOwner,
    pub policy_sha256: String, pub launch_policy_digest: String,
    pub checkout: String, pub prompt_sha256: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grant_binding_sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime_run_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub argv_submitted: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_observation: Option<serde_json::Value>,
    pub state: String, pub launch_available: bool, pub scope_enforced: bool,
    pub automatic_close_enabled: bool,
}

pub(super) struct HelperCreation {
    pub request: PrepareHelperCreationRequest,
    pub receipt: HelperCreationReceipt,
    pub spawn_attempted: bool,
}

// Private native transport descriptor. No JSON command/argv or enforcement
// boolean can construct this. Production entry remains refused until the entire
// Codex configuration source/MCP confinement boundary is proven.
pub(super) struct ScopedProcessLaunch {
    pub creation_request_id:String,pub reservation_id:String,pub target_pane_id:String,pub runtime_run_id:String,
    pub executable:PathBuf,pub checkout:String,pub home:PathBuf,pub codex_home:PathBuf,pub prompt:String,
}
impl ScopedProcessLaunch {
    pub(super) fn argv(&self)->Vec<String>{
        // Approval policy belongs to the outer CLI parser, not exec's parser.
        let mut argv=vec!["--ask-for-approval".into(),"never".into(),"exec".into(),"--ignore-user-config".into(),"--ignore-rules".into(),"--strict-config".into(),
            "--json".into(),"--sandbox".into(),"workspace-write".into(),"--cd".into(),self.checkout.clone()];
        for feature in ["hooks","plugins","multi_agent","apps","browser_use","computer_use","image_generation"]{
            argv.extend(["--disable".into(),feature.into()]);
        }
        for setting in ["sandbox_workspace_write.network_access=false".to_string(),
            "sandbox_workspace_write.exclude_slash_tmp=true".into(),"sandbox_workspace_write.exclude_tmpdir_env_var=true".into(),
            format!("sandbox_workspace_write.writable_roots={}",serde_json::to_string(&[&self.checkout]).expect("path serialization")),
            "web_search=\"disabled\"".into(),"shell_environment_policy.inherit=\"none\"".into()]{argv.extend(["-c".into(),setting]);}
        argv.extend(["--".into(),self.prompt.clone()]);argv
    }
}

// Field order is the canonical authenticated intake binding order used by the
// host JS writer. Generic Value object serialization would sort its keys and
// break (or misstate) that cross-language integrity comparison.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HostBaseScope {
    version:u16,kind:String,checkout:String,writable_roots:Vec<String>,network:bool,
    plugins:bool,hooks:bool,mcp:bool,delegation:bool,post_exit_shell:bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HostRequestRevision {id:String,msg_id:String,status:String,status_at:Option<u64>,latest_assignment:Option<serde_json::Value>}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HostProject {id:String,checkout:String}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HostScopeBinding {
    version:u16,kind:String,origin:String,authorization_label:String,bot_id:String,generation_id:String,
    owner_ref:String,owner_text_sha256:String,request_ids:Vec<String>,request_revisions:Vec<HostRequestRevision>,
    project:HostProject,scope:HostBaseScope,authorization_granted:bool,execution_allowed:bool,execution_enforced:bool,
}
#[derive(Debug)]
pub(super) struct HostScopeAdmission {pub project_id:String,pub binding_sha256:String}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FreshScopeItem {
    id:String,msg_id:String,status:&'static str,locked:bool,status_at:Option<u64>,updated_at:u64,
    latest_assignment:Option<()>,open:Vec<()>,evidence_sha256:String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FreshOriginalOwner {id:String,text_sha256:String}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FreshScopeSnapshot {
    bot_id:String,generation_id:String,owner_message_id:String,original_owner:FreshOriginalOwner,
    items:Vec<FreshScopeItem>,target:Option<()>,scope_grant_binding:String,
}

pub(super) fn bounded_bytes_at(parent:&File,name:&str,limit:u64)->Result<Vec<u8>, &'static str>{
    let file = open_at(parent,name,false)?;
    if file.metadata().map_err(|_|"scoped_source_invalid")?.len()>limit{return Err("scoped_source_invalid");}
    let mut bytes=Vec::new();file.take(limit+1).read_to_end(&mut bytes).map_err(|_|"scoped_source_invalid")?;
    if bytes.len() as u64>limit{return Err("scoped_source_invalid");} Ok(bytes)
}
fn strict_jsonl(bytes:&[u8])->Result<Vec<serde_json::Value>, &'static str>{
    if !bytes.is_empty() && bytes.last()!=Some(&b'\n'){return Err("scoped_source_invalid");}
    bytes.split(|b|*b==b'\n').filter(|line|!line.is_empty()).map(|line|
        serde_json::from_slice(line).map_err(|_|"scoped_source_invalid")).collect()
}
fn canonical_directory(path:&Path)->Result<File,&'static str>{
    if std::fs::canonicalize(path).ok().as_deref()!=Some(path){return Err("scoped_source_invalid");}
    directory(path)
}

impl ScopedHelperPolicy {
    pub(super) fn validate(&self, host: &crate::user_config::ScopedHelperSource) -> Result<String, &'static str> {
        if self.version != 1 || self.kind != "scoped-local-coding-v1" || self.network || self.plugins || self.hooks
            || self.mcp || self.delegation || self.post_exit_shell || self.prompt.trim().is_empty()
            || self.prompt.len() > 64 * 1024 || !super::valid_admission_id(&self.delivery_id,128)
            || !super::valid_admission_id(&self.owner_ref,128) || self.request_ids.is_empty()
            || self.request_ids.len() > 128 || self.request_ids.iter().any(|id| !super::valid_admission_id(id,128))
            || self.request_ids.iter().collect::<std::collections::HashSet<_>>().len() != self.request_ids.len()
            || !digest(&self.assignment_sha256) { return Err("scoped_policy_invalid"); }
        let checkout = Path::new(&self.checkout);
        if !checkout.is_absolute() || std::fs::canonicalize(checkout).ok().as_deref() != Some(checkout)
            || !checkout.is_dir() || self.writable_roots != [self.checkout.clone()]
            || !host.workspace_roots.iter().any(|root| root.is_absolute()
                && std::fs::canonicalize(root).ok().as_ref() == Some(root) && checkout.starts_with(root)) {
            return Err("scoped_policy_root");
        }
        let executable = &host.executable;
        let meta = std::fs::symlink_metadata(executable).map_err(|_| "scoped_profile_invalid")?;
        if !executable.is_absolute() || std::fs::canonicalize(executable).ok().as_ref() != Some(executable)
            || !meta.is_file() || meta.mode() & 0o022 != 0 || meta.mode() & 0o111 == 0
            || (meta.uid() != 0 && meta.uid() != unsafe { libc::geteuid() }) { return Err("scoped_profile_invalid"); }
        // Correlation for the selected profile only, never a claim of enforced
        // flags or executable bytes. Launch remains unavailable in this slice.
        let bytes = serde_json::to_vec(&serde_json::json!({"version":1,"kind":self.kind,"executable":executable,
            "checkout":self.checkout,"writableRoots":self.writable_roots,"launchAvailable":false}))
            .map_err(|_| "scoped_profile_invalid")?;
        Ok(crate::handoff_native::sha256(&bytes))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedOwner {
    pub owner_id: String, pub generation_id: String, pub issuing_turn_id: String,
    pub caller_receipt_ref: String, pub provider: String, pub session_id: String,
    pub captured_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerAdmissionReceipt {
    pub version: u16, pub authority_id: String,
    #[serde(flatten)]
    pub capture: CapturedOwner,
    pub owner_revision: String, pub pending: usize, pub state: String,
    pub automatic_close_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub work_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner_reservation_id: Option<String>,
}

pub(super) struct OwnerWork { pub intent: OwnerIntent, pub receipt: OwnerAdmissionReceipt }
#[derive(Default)]
pub(super) struct OwnerEntry {
    pub admission: super::AdmissionState,
    pub work: std::collections::HashMap<String, OwnerWork>,
}

pub(super) fn digest(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
fn canonical_uuid(value: &str) -> bool {
    uuid::Uuid::parse_str(value).is_ok_and(|id| id.to_string() == value && !id.is_nil())
}
fn field<'a>(record: &'a serde_json::Value, key: &str) -> Result<&'a str, &'static str> {
    record[key].as_str().ok_or("admission_receipt")
}

// Roots come only from the selected private host config, with no source-root
// HOME/environment fallback or caller-supplied path.
pub(super) struct OwnerSources { pub issuer: PathBuf, pub bots: PathBuf }

fn check_metadata(metadata: &std::fs::Metadata, directory: bool) -> Result<(), &'static str> {
    // SAFETY: geteuid has no failure mode and reads no credentials or token data.
    let uid = unsafe { libc::geteuid() };
    if metadata.uid() != uid || metadata.mode() & 0o777 != if directory { 0o700 } else { 0o600 }
        || if directory { !metadata.is_dir() } else { !metadata.is_file() || metadata.nlink() != 1 } {
        return Err("admission_receipt");
    }
    Ok(())
}
pub(super) fn directory(path: &Path) -> Result<File, &'static str> {
    let file = OpenOptions::new().read(true).custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC)
        .open(path).map_err(|_| "admission_receipt")?;
    check_metadata(&file.metadata().map_err(|_| "admission_receipt")?, true)?;
    Ok(file)
}
pub(super) fn open_at(parent: &File, name: &str, dir: bool) -> Result<File, &'static str> {
    let name = std::ffi::CString::new(name).map_err(|_| "admission_receipt")?;
    // Inspect special files without blocking on an attacker-controlled FIFO.
    let flags = libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_CLOEXEC | libc::O_NONBLOCK | if dir { libc::O_DIRECTORY } else { 0 };
    // SAFETY: parent owns its fd, name is NUL-terminated, returned fd is owned
    // exactly once. All relative names are fixed or validated single components.
    let fd = unsafe { libc::openat(parent.as_raw_fd(), name.as_ptr(), flags) };
    if fd < 0 { return Err("admission_receipt"); }
    let file = unsafe { File::from_raw_fd(fd) };
    check_metadata(&file.metadata().map_err(|_| "admission_receipt")?, dir)?;
    Ok(file)
}
pub(super) fn json_at(parent: &File, name: &str, limit: u64) -> Result<serde_json::Value, &'static str> {
    let file = open_at(parent, name, false)?;
    if file.metadata().map_err(|_| "admission_receipt")?.len() > limit { return Err("admission_receipt"); }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).map_err(|_| "admission_receipt")?;
    if bytes.len() as u64 > limit { return Err("admission_receipt"); }
    serde_json::from_slice(&bytes).map_err(|_| "admission_receipt")
}
impl OwnerSources {
    // Separate from version-2 scoped attribution; first-owner launch must not
    // broaden the existing scoped reader's authority contract.
    pub(super) fn capture_exclusive_launch_at(&self, reference: &str, mut now: impl FnMut() -> u64) -> Result<CapturedOwner, &'static str> {
        if !digest(reference) { return Err("admission_receipt"); }
        let issuer=directory(&self.issuer)?;let bots=directory(&self.bots)?;
        let filename=format!("{reference}.json");let record=json_at(&issuer,&filename,16_384)?;
        let owner=field(&record,"id")?;
        if owner.len()!=12 || !owner.bytes().all(|c|c.is_ascii_digit()||(b'a'..=b'f').contains(&c)) { return Err("admission_receipt"); }
        let bot_dir=open_at(&bots,owner,true)?;
        let mut current=json_at(&bot_dir,"bot.json",4*1024*1024)?;
        // Same selected canonical overlay as readBotJson. Usage and other bots
        // are deliberately outside the selected execution-authority projection.
        let providers=json_at(&bots,"provider-state.json",4*1024*1024)?;
        if let Some(fields)=providers["bots"][owner].as_object(){
            for key in ["provider","active","fallback","model","effort","sessions","providerSwitch","lastProviderSwitch","handover","codexBrief"] {
                let map=current.as_object_mut().ok_or("admission_receipt")?;
                match fields.get(key){Some(value)=>{map.insert(key.into(),value.clone());},None=>{map.remove(key);}}
            }
        }
        let captured_at_ms=now();let generation=field(&record,"generationId")?;let turn=field(&record,"issuingTurnId")?;
        let scope=&record["workflowScope"];let claim=&current["ownerTaskReturn"];let grant=&claim["helperReturn"];let inflight=&current["inflight"];
        let session=grant["sessionId"].as_str().ok_or("admission_session")?;
        let expiry=record["expiresAt"].as_u64().ok_or("admission_receipt")?;
        let grant_expiry=grant["expiresAt"].as_u64().ok_or("admission_receipt")?;
        let safe=|n:u64|n<=9_007_199_254_740_991;
        let ids=scope["requestIds"].as_array().ok_or("admission_scope")?;
        if record["version"]!=4 || record["provider"]!="codex" || !canonical_uuid(generation)||!canonical_uuid(turn)||!canonical_uuid(session)
            || record["botFolder"].as_str()!=self.bots.join(owner).to_str() || field(&record,"name")?.trim().is_empty()
            || !safe(captured_at_ms)||!safe(expiry)||!safe(grant_expiry)||expiry<=captured_at_ms||grant_expiry<=captured_at_ms
            || current["id"]!=owner||current["generationId"]!=generation {return Err("admission_generation");}
        if scope.as_object().is_none_or(|v|v.len()!=4)||scope["kind"]!="owner-request-v1"
            || !canonical_uuid(field(scope,"claimId")?)||field(scope,"originMessageId")?.is_empty()
            || ids.is_empty()||ids.len()>100||ids.iter().any(|v|v.as_str().is_none_or(|id| !id.starts_with("R-")||id.len()<=2||!id[2..].bytes().all(|c|c.is_ascii_digit())))
            || ids.iter().collect::<std::collections::HashSet<_>>().len()!=ids.len()
            || inflight["issuingTurnId"]!=turn||inflight["workflowScope"]!=*scope
            || !inflight["returnEventId"].is_null()||!inflight["ownerAssignmentId"].is_null()
            || claim["version"]!=1||claim["taskAssignmentVersion"]!=1||claim["claimId"]!=scope["claimId"]
            || claim["messageId"]!=scope["originMessageId"]||claim["generationId"]!=generation||claim["requestIds"]!=scope["requestIds"]
            || claim["state"]!="executing"||grant["version"]!=1||grant["state"]!="granted"||grant["provider"]!="codex"
            || grant["originMessageId"]!=scope["originMessageId"]||grant["generationId"]!=generation||grant["issuingTurnId"]!=turn
            || !claim["ownerBatch"].is_null()||!claim["questionContinuation"].is_null()
            || current["questionTaskBudgets"].as_object().is_some_and(|budgets|!budgets.is_empty()) {return Err("admission_scope");}
        // The only receipt mutation inferred here is the same monotonic first
        // session binding as resolveBotCaller. Never derive a return-turn grant.
        if !record["sessionId"].is_null() && record["sessionId"]!=session {return Err("admission_session");}
        let snapshot=&grant["providerSnapshot"];
        if snapshot.as_object().is_none_or(|v|v.len()!=3)||!matches!(snapshot["configuredProvider"].as_str(),Some("codex"|"claude"))
            ||snapshot["activeProvider"]!="codex"||current["provider"]!=snapshot["configuredProvider"]||current["active"]!="codex"
            ||current["fallback"]!=snapshot["fallback"]||current["sessions"]["codex"]!=session
            || !(snapshot["fallback"].is_null()||matches!(snapshot["fallback"].as_str(),Some("codex"|"claude"))&&snapshot["fallback"]!=snapshot["configuredProvider"])
            || current["paused"]==true||!current["providerSwitch"].is_null() {return Err("admission_provider");}
        let bytes=super::bot_chat::bytes(&bot_dir,64*1024*1024).map_err(|_|"admission_receipt")?;
        let rows=strict_jsonl(&bytes)?;let original:Vec<_>=rows.iter().filter(|r|r["id"]==scope["originMessageId"]).collect();
        if original.len()!=1||original[0]["role"]!="operator"||!original[0]["from"].is_null()||original[0]["deleted"]==true
            ||rows.iter().rev().find(|r|r["role"]=="operator").is_none_or(|r|r["id"]!=scope["originMessageId"])
            ||expiry<=now()||grant_expiry<=now(){return Err("admission_owner");}
        // Caller holds the cooperative source locks through the eventual effect;
        // a fresh linked read still fences receipt revocation/generation change.
        if json_at(&issuer,&filename,16_384)?!=record
            ||json_at(&open_at(&bots,owner,true)?,"bot.json",4*1024*1024)?["generationId"]!=generation {return Err("admission_generation");}
        Ok(CapturedOwner{owner_id:owner.into(),generation_id:generation.into(),issuing_turn_id:turn.into(),caller_receipt_ref:reference.into(),provider:"codex".into(),session_id:session.into(),captured_at_ms})
    }
    pub(super) fn capture_current_turn(&self, reference: &str) -> Result<CapturedOwner, &'static str> {
        let capture = self.capture(reference)?;
        let bots = directory(&self.bots)?;
        let bot = open_at(&bots, &capture.owner_id, true)?;
        let current = json_at(&bot, "bot.json", 1024 * 1024)?;
        if current["id"] != capture.owner_id || current["generationId"] != capture.generation_id {
            return Err("admission_generation");
        }
        if current["inflight"]["issuingTurnId"] != capture.issuing_turn_id { return Err("admission_turn"); }
        Ok(capture)
    }
    pub fn capture(&self, reference: &str) -> Result<CapturedOwner, &'static str> {
        self.capture_at(reference, || std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .map_or(u64::MAX, |t| t.as_millis().try_into().unwrap_or(u64::MAX)))
    }

    fn capture_at(&self, reference: &str, mut now: impl FnMut() -> u64) -> Result<CapturedOwner, &'static str> {
        if !digest(reference) { return Err("admission_receipt"); }
        let issuer = directory(&self.issuer)?;
        let bots = directory(&self.bots)?;
        let filename = format!("{reference}.json");
        // Probe only locates the canonical bot. It does not authorize capture.
        let probe = json_at(&issuer, &filename, 16_384)?;
        let owner = field(&probe, "id")?;
        if owner.len() != 12 || !owner.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) { return Err("admission_receipt"); }
        let bot_dir = open_at(&bots, owner, true)?;
        let before = json_at(&bot_dir, "bot.json", 65_536)?;
        // Capture is the linked, unexpired open of this canonical receipt path,
        // NOT completion of a read from a descriptor that may since be unlinked.
        let captured_at_ms = now();
        let record = json_at(&issuer, &filename, 16_384)?;
        let after = json_at(&open_at(&bots, owner, true)?, "bot.json", 65_536)?;
        let generation = field(&record, "generationId")?;
        if !canonical_uuid(generation) || before["id"] != owner || after["id"] != owner
            || before["generationId"] != generation || after["generationId"] != generation { return Err("admission_generation"); }
        // Requires immutable, never-reused canonical generation/receipt identity.
        // This verifies captured attribution, not active-turn or settlement proof.
        let turn = field(&record, "issuingTurnId")?;
        let provider = field(&record, "provider")?;
        let session = field(&record, "sessionId")?;
        let expiry = record["expiresAt"].as_u64().ok_or("admission_receipt")?;
        if record["version"] != 2 || field(&record, "id")? != owner || !canonical_uuid(turn) || !canonical_uuid(session)
            || !matches!(provider, "codex" | "claude") || expiry <= captured_at_ms || expiry <= now()
            || expiry > 9_007_199_254_740_991 || captured_at_ms > 9_007_199_254_740_991
            || record["botFolder"].as_str() != self.bots.join(owner).to_str()
            || record["name"].as_str().is_none_or(|n| n.trim().is_empty() || n.len() > 1024) { return Err("admission_receipt"); }
        Ok(CapturedOwner { owner_id: owner.into(), generation_id: generation.into(), issuing_turn_id: turn.into(),
            caller_receipt_ref: reference.into(), provider: provider.into(), session_id: session.into(), captured_at_ms })
    }
}

impl super::PtyManager {
    pub(super) fn validate_scoped_host_authority(&self,policy:&ScopedHelperPolicy,capture:&CapturedOwner)
        ->Result<HostScopeAdmission,&'static str>{
        let host=self.scoped_helper_source.as_ref().ok_or("scoped_source_unconfigured")?;
        policy.validate(host)?;
        let sources=self.owner_sources.as_ref().ok_or("admission_source_unconfigured")?;
        let current=sources.capture_current_turn(&capture.caller_receipt_ref)?;
        if current.owner_id!=capture.owner_id||current.generation_id!=capture.generation_id
            ||current.issuing_turn_id!=capture.issuing_turn_id||current.provider!=capture.provider||current.session_id!=capture.session_id{
            return Err("admission_binding");
        }
        let grant_root=host.scope_authorization_root.as_ref().ok_or("scoped_authorization_unconfigured")?;
        let ledger_path=host.requirements_ledger_path.as_ref().ok_or("scoped_authorization_unconfigured")?;
        let checkout=Path::new(&policy.checkout);
        if grant_root.starts_with(checkout)||checkout.starts_with(grant_root)||grant_root.starts_with(&sources.bots)
            ||ledger_path.starts_with(checkout)||ledger_path.starts_with(&sources.bots){return Err("scoped_source_invalid");}
        let grants=canonical_directory(grant_root)?;
        let selector=serde_json::to_vec(&[capture.owner_id.as_str(),policy.owner_ref.as_str()]).map_err(|_|"scoped_grant_invalid")?;
        let name=format!("{}.json",crate::handoff_native::sha256(&selector));
        let raw=json_at(&grants,&name,256*1024)?;
        let binding:HostScopeBinding=serde_json::from_value(raw.clone()).map_err(|_|"scoped_grant_invalid")?;
        let encoded=serde_json::to_vec(&binding).map_err(|_|"scoped_grant_invalid")?;
        let binding_sha256=crate::handoff_native::sha256(&encoded);
        let allowed:serde_json::Value=serde_json::from_slice(&encoded).map_err(|_|"scoped_grant_invalid")?;
        if raw.as_object().is_none_or(|object| object.len()!=17 || object.keys().any(|key|
            key!="bindingSha256"&&key!="at"&&allowed.get(key).is_none()))
            ||raw["bindingSha256"]!=binding_sha256||raw["at"].as_u64().is_none_or(|at|at>9_007_199_254_740_991)
            ||binding.version!=1||binding.kind!="original-assignment-scope-v1"
            ||!binding.authorization_granted||binding.execution_allowed||binding.execution_enforced
            ||!matches!(binding.origin.as_str(),"authenticated-app"|"controlled-e2e")
            ||binding.authorization_label!=if binding.origin=="controlled-e2e"{"Authorized controlled test request"}else{"Authenticated operator local coding request"}
            ||binding.bot_id!=capture.owner_id||binding.generation_id!=capture.generation_id
            ||binding.owner_ref!=policy.owner_ref||binding.request_ids!=policy.request_ids
            ||!super::valid_admission_id(&binding.project.id,128)||binding.project.checkout!=policy.checkout
            ||binding.scope!=(HostBaseScope{version:policy.version,kind:policy.kind.clone(),checkout:policy.checkout.clone(),
                writable_roots:policy.writable_roots.clone(),network:policy.network,plugins:policy.plugins,hooks:policy.hooks,
                mcp:policy.mcp,delegation:policy.delegation,post_exit_shell:policy.post_exit_shell})
            ||binding.request_revisions.len()!=policy.request_ids.len()
            ||binding.request_revisions.iter().zip(&policy.request_ids).any(|(revision,id)|revision.id!=*id
                ||revision.msg_id!=policy.owner_ref||revision.status!="new"||revision.status_at.is_some()||revision.latest_assignment.is_some()){
            return Err("scoped_grant_invalid");
        }
        let bots=directory(&sources.bots)?;let bot=open_at(&bots,&capture.owner_id,true)?;
        let messages=strict_jsonl(&super::bot_chat::bytes(&bot,8*1024*1024)?)?;
        let latest=messages.iter().rev().find(|message|message["role"]=="operator").ok_or("scoped_owner_changed")?;
        let owner_text=latest["text"].as_str().ok_or("scoped_owner_changed")?;
        let owner_text_sha256=crate::handoff_native::sha256(&serde_json::to_vec(owner_text).map_err(|_|"scoped_owner_changed")?);
        if latest["id"]!=policy.owner_ref||latest["deleted"]==true||owner_text.trim().is_empty()
            ||binding.owner_text_sha256!=owner_text_sha256{return Err("scoped_owner_changed");}
        let ledger_dir=canonical_directory(ledger_path.parent().ok_or("scoped_source_invalid")?)?;
        let ledger_name=ledger_path.file_name().and_then(|name|name.to_str()).ok_or("scoped_source_invalid")?;
        let events=strict_jsonl(&bounded_bytes_at(&ledger_dir,ledger_name,32*1024*1024)?)?;
        let mut items=Vec::new();
        for id in &policy.request_ids {
            let relevant:Vec<_>=events.iter().filter(|event|event["id"]==*id).collect();
            if relevant.len()!=1{return Err("scoped_assignment_changed");}
            let event=relevant[0];
            let at=event["at"].as_u64().filter(|at|*at<=9_007_199_254_740_991).ok_or("scoped_assignment_changed")?;
            if event["v"]!=1||event["e"]!="capture"||event["msgId"]!=policy.owner_ref
                ||event["source"]!=format!("bot:{}",capture.owner_id){return Err("scoped_assignment_changed");}
            items.push(FreshScopeItem{id:id.clone(),msg_id:policy.owner_ref.clone(),status:"new",locked:false,
                status_at:None,updated_at:at,latest_assignment:None,open:vec![],evidence_sha256:crate::handoff_native::sha256(b"[]")});
        }
        let snapshot=FreshScopeSnapshot {bot_id:capture.owner_id.clone(),generation_id:capture.generation_id.clone(),
            owner_message_id:policy.owner_ref.clone(),original_owner:FreshOriginalOwner{id:policy.owner_ref.clone(),text_sha256:owner_text_sha256},
            items,target:None,scope_grant_binding:binding_sha256.clone()};
        if crate::handoff_native::sha256(&serde_json::to_vec(&snapshot).map_err(|_|"scoped_assignment_changed")?)!=policy.assignment_sha256 {
            return Err("scoped_assignment_changed");
        }
        Ok(HostScopeAdmission{project_id:binding.project.id,binding_sha256})
    }

    fn scoped_marker(&self, id: &str) -> Option<PathBuf> {
        self.persist_dir.as_ref().map(|dir| dir.join(format!("scoped-helper-{id}.json")))
    }

    pub(super) fn scoped_helper_target_reserved(&self, id: &str) -> bool {
        match self.ptys.lock() {
            Ok(registry) if registry.helper_creations.values().any(|creation| creation.receipt.target_pane_id == id) => return true,
            Err(_) => return true,
            _ => {},
        }
        self.persist_dir.as_ref().is_some_and(|dir|[dir.join(format!("scoped-helper-{id}.json")),
            dir.join(format!("scoped-attempt-{id}.json"))].iter().any(|path|!matches!(std::fs::symlink_metadata(path),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound)))
    }

    pub fn prepare_helper_creation(&self, request: PrepareHelperCreationRequest) -> Result<HelperCreationReceipt, String> {
        if request.version != 1 { return Err("admission_version".into()); }
        if request.authority_id != self.admission_authority_id { return Err("admission_authority".into()); }
        if !digest(&request.caller_receipt_ref) || !super::valid_admission_id(&request.creation_request_id,96)
            || !super::valid_admission_id(&request.target_pane_id,128) { return Err("admission_invalid".into()); }
        let _operation = self.ordinary_operation()?;
        let _creation = self.ensure_lock.lock().map_err(|_| "admission_unavailable")?;
        {
            let registry = self.ptys.lock().map_err(|_| "admission_unavailable")?;
            if let Some(previous) = registry.helper_creations.get(&request.creation_request_id) {
                if previous.request != request { return Err("admission_binding".into()); }
                // Historical acknowledgement only. This cannot authorize spawn.
                return Ok(previous.receipt.clone());
            }
        }
        let profile = self.scoped_helper_source.as_ref().ok_or("scoped_source_unconfigured")?;
        let launch_policy_digest = request.scope_policy.validate(profile)?;
        let policy_sha256 = crate::handoff_native::sha256(&serde_json::to_vec(&request.scope_policy)
            .map_err(|_| "scoped_policy_invalid")?);
        let marker = self.scoped_marker(&request.target_pane_id).ok_or("scoped_persistence_unavailable")?;
        let mut validation = self.begin_owner_validation()?;
        let sources = self.owner_sources.as_ref().ok_or("admission_source_unconfigured")?;
        let capture = sources.capture_current_turn(&request.caller_receipt_ref)?;
        let host_authority = if profile.scope_authorization_root.is_some() || profile.requirements_ledger_path.is_some() {
            Some(self.validate_scoped_host_authority(&request.scope_policy,&capture)?)
        } else { None };
        let mut registry = self.ptys.lock().map_err(|_| "admission_unavailable")?;
        if registry.helper_creations.len() >= 128 { return Err("admission_capacity".into()); }
        let dir = self.persist_dir.as_ref().ok_or("scoped_persistence_unavailable")?;
        let retained = [super::meta_path(dir,&request.target_pane_id), super::scrollback_path(dir,&request.target_pane_id),
            super::history_path(dir,&request.target_pane_id),super::lifecycle_path(dir,&request.target_pane_id),marker.clone()];
        if registry.contains_key(&request.target_pane_id) || retained.iter().any(|path|
            !matches!(std::fs::symlink_metadata(path), Err(error) if error.kind() == std::io::ErrorKind::NotFound)) {
            return Err("scoped_target_owned".into());
        }
        let key = (capture.owner_id.clone(),capture.generation_id.clone());
        if !registry.owners.contains_key(&key) && registry.owners.len() >= super::OWNER_IDENTITY_LIMIT {
            return Err("admission_capacity".into());
        }
        let work_id = format!("helper-create:{}",request.creation_request_id);
        if registry.owners.values().any(|owner| owner.work.contains_key(&work_id)) { return Err("admission_binding".into()); }
        let receipt = HelperCreationReceipt { version:1,authority_id:self.admission_authority_id.clone(),
            creation_request_id:request.creation_request_id.clone(),reservation_id:uuid::Uuid::new_v4().to_string(),
            target_pane_id:request.target_pane_id.clone(),capture,policy_sha256,launch_policy_digest,
            checkout:request.scope_policy.checkout.clone(),prompt_sha256:crate::handoff_native::sha256(request.scope_policy.prompt.as_bytes()),
            project_id:host_authority.as_ref().map(|authority|authority.project_id.clone()),
            grant_binding_sha256:host_authority.as_ref().map(|authority|authority.binding_sha256.clone()),
            runtime_run_id:None,argv_submitted:None,provider_observation:None,
            state:"prepared".into(),launch_available:false,scope_enforced:false,automatic_close_enabled:false };
        // Durable non-replay marker precedes any future target effect. Failure or
        // restart leaves the target unknown and unavailable, never a retry grant.
        let bytes = serde_json::to_vec(&receipt).map_err(|_| "scoped_persistence_unavailable")?;
        let mut file = OpenOptions::new().write(true).create_new(true).mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_CLOEXEC).open(&marker).map_err(|_| "scoped_persistence_unavailable")?;
        use std::io::Write;
        file.write_all(&bytes).and_then(|_| file.sync_all())
            .and_then(|_| File::open(dir)?.sync_all()).map_err(|_| "scoped_persistence_unavailable")?;
        // Re-read current generation and turn immediately before publishing the
        // reservation. A changed producer leaves only an unknown durable marker.
        let final_capture = sources.capture_current_turn(&request.caller_receipt_ref)?;
        if final_capture.owner_id != receipt.capture.owner_id || final_capture.generation_id != receipt.capture.generation_id
            || final_capture.issuing_turn_id != receipt.capture.issuing_turn_id { return Err("admission_binding".into()); }
        if let Some(admission)=host_authority {
            if self.validate_scoped_host_authority(&request.scope_policy,&final_capture)?.binding_sha256!=admission.binding_sha256 {
                return Err("scoped_grant_invalid".into());
            }
        }
        let owner = registry.owners.entry(key).or_default();
        let state = owner.admission.reserve(&work_id)?;
        let owner_receipt = OwnerAdmissionReceipt {version:1,authority_id:self.admission_authority_id.clone(),capture:receipt.capture.clone(),
            owner_revision:state.revision,pending:state.pending,state:state.state,automatic_close_enabled:false,
            work_id:Some(work_id.clone()),owner_reservation_id:state.reservation_id};
        owner.work.insert(work_id,OwnerWork { intent:OwnerIntent {kind:"createHelper".into(),
            source_id:request.creation_request_id.clone(),sha256:receipt.policy_sha256.clone()},receipt:owner_receipt });
        registry.helper_creations.insert(request.creation_request_id.clone(),HelperCreation {request,receipt:receipt.clone(),spawn_attempted:false});
        registry.owner_validations.remove(&validation.slot); validation.active = false;
        Ok(receipt)
    }

    pub fn spawn_prepared_helper(&self, request: SpawnPreparedHelperRequest) -> Result<HelperCreationReceipt, String> {
        if request.version != 1 { return Err("admission_version".into()); }
        if request.authority_id != self.admission_authority_id { return Err("admission_authority".into()); }
        let registry = self.ptys.lock().map_err(|_| "admission_unavailable")?;
        let prepared = registry.helper_creations.get(&request.creation_request_id).ok_or("scoped_creation_unknown")?;
        if prepared.receipt.reservation_id != request.reservation_id { return Err("admission_binding".into()); }
        // Fixed profile isolation, semantic owner scope, provider enrollment and
        // all admission producers remain unproven. Never fall back to ensure.
        Err("scoped_launch_unavailable".into())
    }

    /// Read-only historical creation plus sanitized observations from exactly
    /// its native-owned stdout pipe. No config, input, adoption or spawn effect.
    pub fn read_helper_creation(&self, request: SpawnPreparedHelperRequest) -> Result<HelperCreationReceipt, String> {
        if request.version!=1{return Err("admission_version".into());}
        if request.authority_id!=self.admission_authority_id{return Err("admission_authority".into());}
        let registry=self.ptys.lock().map_err(|_|"admission_unavailable")?;
        let row=registry.helper_creations.get(&request.creation_request_id).ok_or("scoped_creation_unknown")?;
        if row.receipt.reservation_id!=request.reservation_id{return Err("admission_binding".into());}
        let mut receipt=row.receipt.clone();
        if let Some(entry)=registry.get(&receipt.target_pane_id){
            if receipt.runtime_run_id.as_deref()!=Some(&entry.runtime_run_id){return Err("admission_binding".into());}
            if let Some(observer)=entry.scoped_provider_observer.as_ref(){
                let observation=observer.try_lock().map_err(|_|"scoped_observation_busy")?.snapshot();
                receipt.provider_observation=Some(serde_json::to_value(observation).map_err(|_|"scoped_observation_invalid")?);
            }
        }
        Ok(receipt)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    struct Fixture { root: std::path::PathBuf, sources: OwnerSources, reference: String }
    impl Fixture {
        fn manager(&self) -> super::super::PtyManager {
            // Only synthetic fixtures can inject roots. Production has no setter.
            let mut manager = super::super::PtyManager::new();
            manager.owner_sources = Some(OwnerSources { issuer: self.sources.issuer.clone(), bots: self.sources.bots.clone() });
            let path = self.sources.issuer.join(format!("{}.json", self.reference));
            let mut receipt: serde_json::Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
            receipt["expiresAt"] = serde_json::json!(9_007_199_254_740_990_u64);
            self.write_receipt(receipt);
            manager
        }
        fn reserve(&self, manager: &super::super::PtyManager, work: &str) -> OwnerReserveRequest {
            OwnerReserveRequest { version: 1, caller_receipt_ref: self.reference.clone(),
                authority_id: manager.admission_authority_id.clone(), work_id: work.into(),
                intent: OwnerIntent { kind: "createHelper".into(), source_id: "child-request-1".into(), sha256: "a".repeat(64) } }
        }
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("tf-owner-{}", uuid::Uuid::new_v4()));
            let issuer = root.join("issuer"); let bots = root.join("bots");
            for dir in [&root, &issuer, &bots, &bots.join("abcdef123456")] {
                std::fs::create_dir_all(dir).unwrap();
                std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)).unwrap();
            }
            let reference = "a".repeat(64);
            let result = Self { root, sources: OwnerSources { issuer, bots }, reference };
            result.write_bot("11111111-1111-4111-8111-111111111111");
            result.write_receipt(serde_json::json!({"version":2,"id":"abcdef123456","name":"fixture","provider":"codex",
                "botFolder":result.sources.bots.join("abcdef123456"),"sessionId":"22222222-2222-4222-8222-222222222222",
                "generationId":"11111111-1111-4111-8111-111111111111","issuingTurnId":"33333333-3333-4333-8333-333333333333","expiresAt":2000}));
            result
        }
        fn write_receipt(&self, value: serde_json::Value) {
            let path = self.sources.issuer.join(format!("{}.json", self.reference));
            std::fs::write(&path, value.to_string()).unwrap();
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        fn write_bot(&self, generation: &str) {
            let path = self.sources.bots.join("abcdef123456/bot.json");
            std::fs::write(&path, serde_json::json!({"id":"abcdef123456","generationId":generation}).to_string()).unwrap();
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
    }
    impl Drop for Fixture { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.root); } }

    fn exclusive_owner_fixture(f: &Fixture) -> (serde_json::Value, serde_json::Value) {
        let generation="11111111-1111-4111-8111-111111111111";
        let turn="33333333-3333-4333-8333-333333333333";
        let session="22222222-2222-4222-8222-222222222222";
        let scope=serde_json::json!({"kind":"owner-request-v1","claimId":"44444444-4444-4444-8444-444444444444","originMessageId":"owner-message-1","requestIds":["R-1"]});
        let provider=serde_json::json!({"configuredProvider":"claude","activeProvider":"codex","fallback":"codex"});
        let bot=serde_json::json!({"id":"abcdef123456","generationId":generation,"provider":"claude","active":"codex","fallback":"codex","sessions":{"codex":session},
            "inflight":{"issuingTurnId":turn,"workflowScope":scope},"ownerAuthorityRevision":0,
            "ownerTaskReturn":{"version":1,"taskAssignmentVersion":1,"claimId":scope["claimId"],"messageId":"owner-message-1","requestIds":["R-1"],"generationId":generation,"state":"executing",
                "helperReturn":{"version":1,"state":"granted","originMessageId":"owner-message-1","generationId":generation,"provider":"codex","providerSnapshot":provider,"sessionId":session,"issuingTurnId":turn,"expiresAt":2000}}});
        let receipt=serde_json::json!({"version":4,"id":"abcdef123456","name":"fixture","provider":"codex","botFolder":f.sources.bots.join("abcdef123456"),
            "sessionId":null,"generationId":generation,"issuingTurnId":turn,"expiresAt":2000,"workflowScope":scope});
        let chat=f.sources.bots.join("abcdef123456/chat.jsonl");
        std::fs::write(&chat,"{\"id\":\"owner-message-1\",\"role\":\"operator\",\"text\":\"Original request\"}\n").unwrap();
        std::fs::set_permissions(chat,std::fs::Permissions::from_mode(0o600)).unwrap();
        (bot,receipt)
    }
    fn write_exclusive_bot(f:&Fixture,bot:&serde_json::Value){
        let path=f.sources.bots.join("abcdef123456/bot.json");
        std::fs::write(&path,bot.to_string()).unwrap();
        std::fs::set_permissions(path,std::fs::Permissions::from_mode(0o600)).unwrap();
        let path=f.sources.bots.join("provider-state.json");
        std::fs::write(&path,serde_json::json!({"version":1,"bots":{"abcdef123456":{"provider":bot["provider"],"active":bot["active"],"fallback":bot["fallback"],"sessions":bot["sessions"]}}}).to_string()).unwrap();
        std::fs::set_permissions(path,std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    #[test]
    fn exclusive_launch_v4_original_null_receipt_uses_exact_current_granted_session() {
        let f=Fixture::new();let(bot,receipt)=exclusive_owner_fixture(&f);write_exclusive_bot(&f,&bot);f.write_receipt(receipt.clone());
        let capture=f.sources.capture_exclusive_launch_at(&f.reference,||1000).expect("original null receipt must bind only the exact current host-granted first-owner session");
        assert_eq!(capture.session_id,"22222222-2222-4222-8222-222222222222");
        assert_eq!(f.sources.capture_at(&f.reference,||1000).unwrap_err(),"admission_receipt","scoped version-2 attribution stays unchanged");
        let mut bound=receipt;bound["sessionId"]=serde_json::json!(capture.session_id);
        f.write_receipt(bound);assert!(f.sources.capture_exclusive_launch_at(&f.reference,||1000).is_ok());
    }
    #[test]
    fn exclusive_launch_v4_rejects_stale_turn_claim_session_provider_and_owner() {
        let f=Fixture::new();let(bot,receipt)=exclusive_owner_fixture(&f);f.write_receipt(receipt.clone());
        for pointer in ["/inflight/issuingTurnId","/ownerTaskReturn/claimId","/ownerTaskReturn/helperReturn/issuingTurnId","/ownerTaskReturn/helperReturn/state","/sessions/codex","/active"] {
            let mut changed=bot.clone();*changed.pointer_mut(pointer).unwrap()=serde_json::json!("changed");write_exclusive_bot(&f,&changed);
            assert!(f.sources.capture_exclusive_launch_at(&f.reference,||1000).is_err(),"stale {pointer} must refuse");
        }
        write_exclusive_bot(&f,&bot);
        let mut wrong=receipt;wrong["sessionId"]=serde_json::json!("55555555-5555-4555-8555-555555555555");f.write_receipt(wrong);
        assert!(f.sources.capture_exclusive_launch_at(&f.reference,||1000).is_err());
        let(_,receipt)=exclusive_owner_fixture(&f);f.write_receipt(receipt);
        std::fs::write(f.sources.bots.join("abcdef123456/chat.jsonl"),"{\"id\":\"later-owner\",\"role\":\"operator\"}\n").unwrap();
        assert!(f.sources.capture_exclusive_launch_at(&f.reference,||1000).is_err());
    }
    #[test]
    fn exclusive_launch_profile_is_selected_without_changing_scoped_v2_attribution() {
        let f=Fixture::new();let config_path=f.root.join("config.json");
        let raw=serde_json::json!({"helperOwnerSource":{"version":1,"kind":"termcontrol","callerReceiptsDir":f.sources.issuer,"botRecordsDir":f.sources.bots,
            "ownerReportLaunch":{"version":1,"kind":"owner-report-exclusive-launch-v1","requirementsLedgerPath":f.root.join("ledger.jsonl"),"workspacePath":f.root.join("workspace.json"),"providerStatePath":f.sources.bots.join("provider-state.json")}}});
        std::fs::write(&config_path,raw.to_string()).unwrap();std::fs::set_permissions(&config_path,std::fs::Permissions::from_mode(0o600)).unwrap();
        let config=crate::user_config::load_test_daemon_owner_config(&config_path);
        let manager=super::super::PtyManager::from_host_config(super::super::PtyManager::new(),&config);
        assert!(manager.owner_sources.is_some(),"trusted explicit first-owner profile must not discard the existing source reader");
        assert_eq!(manager.owner_sources.as_ref().unwrap().capture_at(&f.reference,||1000).unwrap().owner_id,"abcdef123456");
        assert!(manager.scoped_helper_source.is_none());
    }

    #[test]
    fn exclusive_current_sources_and_pending_card_guard_real_files_before_consumption(){exclusive_guard(false);}

    // The same guard, every assertion, for a bot whose chat was moved onto the record by the bridge's own code.
    #[test]
    #[ignore = "needs node 22: cargo test -- --ignored moved_bot"]
    fn moved_bot_exclusive_guard_reads_the_record(){exclusive_guard(true);}

    fn exclusive_guard(moved:bool){
        let f=Fixture::new();let(mut bot,mut receipt)=exclusive_owner_fixture(&f);let mut manager=f.manager();
        let at=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64;
        receipt["expiresAt"]=(at+60000).into();bot["ownerTaskReturn"]["helperReturn"]["expiresAt"]=(at+60000).into();f.write_receipt(receipt);
        let ledger=f.root.join("ledger.jsonl");let workspace=f.root.join("workspace.json");
        let raw=b"{\"e\":\"capture\",\"id\":\"R-1\",\"project\":\"project\",\"topics\":[\"topic\"]}\n";
        std::fs::write(&ledger,raw).unwrap();std::fs::set_permissions(&ledger,std::fs::Permissions::from_mode(0o600)).unwrap();
        manager.owner_report_launch_source=Some(crate::user_config::OwnerReportLaunchSource{requirements_ledger_path:ledger.clone(),workspace_path:workspace.clone(),provider_state_path:f.sources.bots.join("provider-state.json")});
        let tab="77777777-7777-4777-8777-777777777777";let leaf="88888888-8888-4888-8888-888888888888";let pane=format!("terminal-{tab}-{leaf}");let request_id="66666666-6666-4666-8666-666666666666";
        let task="Exact private work";let claim=bot["ownerTaskReturn"].clone();
        let owner=std::fs::read(f.sources.bots.join("abcdef123456/chat.jsonl")).unwrap();
        let value=serde_json::json!({"version":1,"kind":"owner-report-exclusive-launch-v1","authorityId":manager.admission_authority_id,"callerReceiptRef":f.reference,"botId":bot["id"],"generationId":bot["generationId"],"issuingTurnId":bot["inflight"]["issuingTurnId"],"callerSessionId":bot["sessions"]["codex"],"ownerAuthorityRevision":0,"claimId":claim["claimId"],"ownerMessageId":claim["messageId"],"requestIds":["R-1"],"requestId":request_id,"tabId":tab,"paneId":pane,"projectId":"project","checkout":f.root,"task":task,"deliveryId":"D-1234abcd","framedSha256":crate::handoff_native::sha256(task.as_bytes()),"claimJson":claim.to_string(),"helperStopJson":"null","reportStopId":null,"questionRowSha256s":[],"ownerRowSha256":crate::handoff_native::sha256(&owner[..owner.len()-1]),"requestEventSha256s":[crate::handoff_native::sha256(&raw[..raw.len()-1])],"createdAt":at,"expiresAt":at+30000});
        let e:super::super::owner_exclusive_launch::LaunchEnvelope=serde_json::from_value(value).unwrap();let envelope=serde_json::to_string(&e).unwrap();
        let a=serde_json::json!({"botId":e.bot_id,"claimId":e.claim_id,"generationId":e.generation_id,"issuingTurnId":e.issuing_turn_id,"ownerMessageId":e.owner_message_id,"paneId":e.pane_id,"deliveryId":e.delivery_id,"framedSha256":e.framed_sha256,"provider":"codex","requestIds":e.request_ids});
        let core=serde_json::json!({"assignment":a,"callerSessionId":e.caller_session_id,"launchEnvelopeJson":envelope,"launchEnvelopeSha256":crate::handoff_native::sha256(envelope.as_bytes())});let core_json=core.to_string();let digest=crate::handoff_native::sha256(core_json.as_bytes());
        bot["ownerAssignments"]=serde_json::json!({e.claim_id.clone():{"reportIntent":{"version":2,"kind":"owner-report-exclusive-launch-v2","core":core,"coreJson":core_json,"coreSha256":digest},"dispatch":{"state":"launch-attempted","attemptId":request_id}}});write_exclusive_bot(&f,&bot);
        let w=serde_json::json!({"groups":[{"id":"project","projectRoot":f.root}],"tabs":[{"id":tab,"activePaneId":leaf,"splitLayout":{"id":leaf,"type":"terminal"},"groupId":"project","initialCwd":f.root,"projectCwd":f.root,"launchRequestId":request_id,"unstarted":true,"scopedRuntime":{"kind":"owner-exclusive-v1","state":"pending","targetPaneId":pane,"creationRequestId":request_id,"assignmentId":e.claim_id,"botId":e.bot_id,"coreSha256":digest}}]});std::fs::write(&workspace,w.to_string()).unwrap();std::fs::set_permissions(&workspace,std::fs::Permissions::from_mode(0o600)).unwrap();
        let request=super::super::ExclusiveOwnerLaunchRequest{version:1,bot_id:e.bot_id.clone(),assignment_id:e.claim_id.clone(),caller_receipt_ref:f.reference.clone(),core_sha256:digest};
        let folder=f.sources.bots.join("abcdef123456");
        if moved{
            super::super::bot_chat::tests::node("move",&folder,"");
            assert!(!folder.join("chat.jsonl").exists(),"the old file is no longer there to be read");
            // A decoy that the old reader would have refused on, and a line still waiting in the inbox.
            std::fs::write(folder.join("chat.jsonl"),"{\"id\":\"decoy\",\"role\":\"operator\"}\n").unwrap();
            super::super::bot_chat::tests::node("say",&folder,"{\"id\":\"step\",\"role\":\"activity\",\"text\":\"a step\"}");
        }
        assert!(manager.validate_exclusive_launch(&request).is_ok(),"actual canonical files must satisfy positive guard");
        let mut changed=w.clone();changed["tabs"][0]["scopedRuntime"]["state"]="ready".into();std::fs::write(&workspace,changed.to_string()).unwrap();assert!(manager.validate_exclusive_launch(&request).is_err());std::fs::write(&workspace,w.to_string()).unwrap();
        std::fs::write(&ledger,[raw.as_slice(),b"{\"e\":\"status\",\"id\":\"R-1\",\"status\":\"dropped\"}\n"].concat()).unwrap();assert!(manager.validate_exclusive_launch(&request).is_err());std::fs::write(&ledger,raw).unwrap();
        let mut changed=bot.clone();changed["ownerAuthorityRevision"]=1.into();write_exclusive_bot(&f,&changed);assert!(manager.validate_exclusive_launch(&request).is_err());write_exclusive_bot(&f,&bot);
        if moved{
            // His later message, also while it still waits in the inbox, withdraws the launch; deleting it does not bring it back to a guess.
            let keep=f.root.join("kept");std::fs::create_dir(&keep).unwrap();
            super::super::bot_chat::tests::copy(&folder.join("record"),&keep.join("record"));
            super::super::bot_chat::tests::node("say",&folder,"{\"id\":\"later\",\"at\":9,\"role\":\"operator\",\"text\":\"later words\"}");
            assert!(manager.validate_exclusive_launch(&request).is_err(),"a later owner message refuses");
            super::super::bot_chat::tests::node("settle",&folder,"");
            assert!(manager.validate_exclusive_launch(&request).is_err(),"and still refuses once stored");
            std::fs::remove_dir_all(folder.join("record")).unwrap();super::super::bot_chat::tests::copy(&keep.join("record"),&folder.join("record"));
        }
        let guard=manager.validate_exclusive_launch(&request).unwrap();assert!(guard.validate_effect(&manager).is_ok());
        if moved{assert!(!super::super::bot_chat::tests::try_node("say",&folder,"{\"id\":\"blocked\",\"role\":\"activity\"}"),"the guard holds the lock every writer of this chat needs");}
        let mut revoked:serde_json::Value=serde_json::from_slice(&std::fs::read(f.sources.issuer.join(format!("{}.json",f.reference))).unwrap()).unwrap();revoked["expiresAt"]=1.into();f.write_receipt(revoked);
        assert!(guard.validate_effect(&manager).is_err(),"receipt revocation/expiry after guard capture must refuse before spawn");
        assert!(manager.list_sessions().is_empty(),"guard proves no runtime effect");
    }

    /// A trusted helper executable owned by the test's own user (mode 0755). Not /usr/bin/true itself: inside a user
    /// namespace (bubblewrap: the PC runner, the private test harness) root-owned files show the overflow uid, and
    /// validate() rightly refuses an executable owned by anyone else.
    fn own_executable(f: &Fixture) -> std::path::PathBuf {
        let path = f.root.join("trusted-helper-cli");
        if !path.exists() {
            std::fs::copy("/usr/bin/true", &path).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        std::fs::canonicalize(&path).unwrap()
    }

    fn creation_fixture(f: &Fixture) -> (super::super::PtyManager, PrepareHelperCreationRequest) {
        let mut manager = f.manager();
        let storage = f.root.join("sessions");
        std::fs::create_dir(&storage).unwrap();
        manager.persist_dir = Some(storage);
        manager.scoped_helper_source = Some(crate::user_config::ScopedHelperSource {
            executable: own_executable(f),
            workspace_roots: vec![f.root.clone()],
            scope_authorization_root: None, requirements_ledger_path: None,
        });
        let request = serde_json::from_value(serde_json::json!({
            "version":1,"authorityId":manager.admission_authority_id,"callerReceiptRef":f.reference,
            "creationRequestId":"creation-1","targetPaneId":"helper-pane-1",
            "scopePolicy":{"version":1,"kind":"scoped-local-coding-v1","checkout":f.root,
                "writableRoots":[f.root],"network":false,"plugins":false,"hooks":false,"mcp":false,
                "delegation":false,"postExitShell":false,"prompt":"synthetic task","deliveryId":"delivery-1",
                "ownerRef":"owner-words-1","requestIds":["request-1"],"assignmentSha256":"b".repeat(64)}
        })).unwrap();
        (manager, request)
    }

    fn current_creation_turn(f: &Fixture, turn: &str) {
        let path = f.sources.bots.join("abcdef123456/bot.json");
        let mut value: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        value["inflight"] = serde_json::json!({"issuingTurnId":turn});
        std::fs::write(path, value.to_string()).unwrap();
    }

    #[test]
    fn helper_creation_requires_current_turn_and_never_claims_enforcement_or_delivery() {
        let f = Fixture::new(); let (manager, request) = creation_fixture(&f);
        assert_eq!(manager.prepare_helper_creation(request.clone()).unwrap_err(), "admission_turn");
        current_creation_turn(&f, "44444444-4444-4444-8444-444444444444");
        assert_eq!(manager.prepare_helper_creation(request.clone()).unwrap_err(), "admission_turn");
        current_creation_turn(&f, "33333333-3333-4333-8333-333333333333");
        let receipt = manager.prepare_helper_creation(request.clone()).unwrap();
        assert_eq!(receipt.capture.owner_id, "abcdef123456");
        assert_eq!(manager.write(&request.target_pane_id,"late manager input\n").unwrap_err(),"scoped_input_denied");
        assert!(!receipt.launch_available && !receipt.scope_enforced && !receipt.automatic_close_enabled);
        let wire = serde_json::to_value(&receipt).unwrap();
        for absent in ["runtimeRunId", "providerSessionId", "delivery", "prompt"] { assert!(wire.get(absent).is_none()); }
        assert_eq!(manager.spawn_prepared_helper(SpawnPreparedHelperRequest { version:1,
            authority_id:request.authority_id,creation_request_id:request.creation_request_id,
            reservation_id:receipt.reservation_id }).unwrap_err(), "scoped_launch_unavailable");
        assert!(manager.list_sessions().is_empty());
    }

    #[test]
    fn helper_creation_is_immutable_and_restart_unknown_blocks_generic_ensure() {
        let f = Fixture::new(); let (manager, request) = creation_fixture(&f);
        current_creation_turn(&f, "33333333-3333-4333-8333-333333333333");
        let receipt = manager.prepare_helper_creation(request.clone()).unwrap();
        current_creation_turn(&f, "44444444-4444-4444-8444-444444444444");
        assert_eq!(manager.prepare_helper_creation(request.clone()).unwrap(), receipt);
        let mut changed = request.clone(); changed.scope_policy.prompt.push_str(" changed");
        assert_eq!(manager.prepare_helper_creation(changed).unwrap_err(), "admission_binding");
        let marker = manager.persist_dir.as_ref().unwrap().join("scoped-helper-helper-pane-1.json");
        assert!(!std::fs::read_to_string(&marker).unwrap().contains("synthetic task"));
        assert_eq!(manager.ensure_detached(Some(request.target_pane_id.clone()),None,Some("/usr/bin/true".into()),None,None).unwrap_err(), "scoped_helper_reserved");
        let mut restarted = f.manager(); restarted.persist_dir = manager.persist_dir.clone();
        assert_eq!(restarted.prepare_helper_creation(request.clone()).unwrap_err(), "admission_authority");
        assert_eq!(restarted.ensure_detached(Some(request.target_pane_id),None,Some("/usr/bin/true".into()),None,None).unwrap_err(), "scoped_helper_reserved");
    }

    #[test]
    fn helper_creation_rejects_scope_expansion_unknown_profile_and_retained_targets() {
        let f = Fixture::new(); let (mut manager, request) = creation_fixture(&f);
        current_creation_turn(&f, "33333333-3333-4333-8333-333333333333");
        let mut changed = request.clone(); changed.scope_policy.network = true;
        assert_eq!(manager.prepare_helper_creation(changed).unwrap_err(), "scoped_policy_invalid");
        let mut changed = request.clone(); changed.scope_policy.checkout = "/tmp".into();
        changed.scope_policy.writable_roots = vec!["/tmp".into()];
        assert_eq!(manager.prepare_helper_creation(changed).unwrap_err(), "scoped_policy_root");
        let source = manager.scoped_helper_source.take();
        assert_eq!(manager.prepare_helper_creation(request.clone()).unwrap_err(), "scoped_source_unconfigured");
        manager.scoped_helper_source = source;
        std::fs::write(super::super::meta_path(manager.persist_dir.as_ref().unwrap(),&request.target_pane_id), "{}").unwrap();
        assert_eq!(manager.prepare_helper_creation(request).unwrap_err(), "scoped_target_owned");
    }

    #[test]
    fn helper_creation_restart_cannot_rebind_and_uncertain_marker_cannot_replay() {
        let f = Fixture::new(); let (manager, request) = creation_fixture(&f);
        current_creation_turn(&f, "33333333-3333-4333-8333-333333333333");
        let receipt = manager.prepare_helper_creation(request.clone()).unwrap();
        let mut restarted = f.manager();
        restarted.persist_dir = manager.persist_dir.clone();
        restarted.scoped_helper_source = manager.scoped_helper_source.clone();
        let mut after = request.clone(); after.authority_id = restarted.admission_authority_id.clone();
        assert_eq!(restarted.prepare_helper_creation(after).unwrap_err(), "scoped_target_owned");
        assert_eq!(restarted.spawn_prepared_helper(SpawnPreparedHelperRequest {version:1,
            authority_id:restarted.admission_authority_id.clone(),creation_request_id:request.creation_request_id.clone(),
            reservation_id:receipt.reservation_id}).unwrap_err(),"scoped_creation_unknown");
        let mut second = request.clone(); second.creation_request_id = "creation-2".into();
        assert_eq!(manager.prepare_helper_creation(second).unwrap_err(), "scoped_target_owned");
        let mut uncertain = request; uncertain.creation_request_id = "creation-3".into(); uncertain.target_pane_id = "unknown-pane".into();
        std::fs::write(manager.scoped_marker("unknown-pane").unwrap(), "partial interrupted write").unwrap();
        assert_eq!(manager.prepare_helper_creation(uncertain).unwrap_err(), "scoped_target_owned");
        assert!(manager.list_sessions().is_empty());
    }

    /// Real installs point at a root-owned helper (/usr/bin/...): validate() must keep accepting uid 0. Inside a user
    /// namespace root shows as the overflow uid, so this check can only run where /usr/bin/true really is root's.
    #[test]
    fn helper_creation_accepts_a_root_owned_executable() {
        let real = std::fs::canonicalize("/usr/bin/true").unwrap();
        if std::fs::metadata(&real).unwrap().uid() != 0 {
            eprintln!("root shows as another uid here (user namespace): the root-owned case cannot be observed");
            return;
        }
        let f = Fixture::new(); let (mut manager, request) = creation_fixture(&f);
        current_creation_turn(&f, "33333333-3333-4333-8333-333333333333");
        manager.scoped_helper_source.as_mut().unwrap().executable = real;
        assert!(manager.prepare_helper_creation(request).is_ok(), "a root-owned trusted helper must be accepted");
    }

    #[test]
    fn helper_creation_profile_paths_and_scope_fields_are_strict() {
        let f = Fixture::new(); let (mut manager, request) = creation_fixture(&f);
        current_creation_turn(&f, "33333333-3333-4333-8333-333333333333");
        let link = f.root.join("checkout-link"); std::os::unix::fs::symlink(&f.root,&link).unwrap();
        let mut bad = request.clone(); bad.scope_policy.checkout = link.to_string_lossy().into();
        bad.scope_policy.writable_roots = vec![bad.scope_policy.checkout.clone()];
        assert_eq!(manager.prepare_helper_creation(bad).unwrap_err(), "scoped_policy_root");
        let mut bad = request.clone(); bad.scope_policy.request_ids.push("request-1".into());
        assert_eq!(manager.prepare_helper_creation(bad).unwrap_err(), "scoped_policy_invalid");
        let executable = f.root.join("untrusted-executable");
        std::fs::write(&executable,"synthetic fixture only").unwrap();
        std::fs::set_permissions(&executable,std::fs::Permissions::from_mode(0o777)).unwrap();
        manager.scoped_helper_source.as_mut().unwrap().executable = executable;
        assert_eq!(manager.prepare_helper_creation(request.clone()).unwrap_err(), "scoped_profile_invalid");
        let mut wire = serde_json::to_value(request).unwrap(); wire["scopePolicy"]["command"] = serde_json::json!("claimed shell");
        assert!(serde_json::from_value::<PrepareHelperCreationRequest>(wire).is_err());
        assert!(manager.list_sessions().is_empty());
    }

    #[test]
    fn helper_creation_selected_host_config_reaches_native_preparation_only() {
        let f = Fixture::new(); let (_, mut request) = creation_fixture(&f);
        current_creation_turn(&f, "33333333-3333-4333-8333-333333333333");
        let config_path = f.root.join("host-config.json");
        std::fs::write(&config_path,serde_json::json!({"helperOwnerSource":{"version":1,"kind":"termcontrol",
            "callerReceiptsDir":f.sources.issuer,"botRecordsDir":f.sources.bots,
            "scopedSpawn":{"version":1,"kind":"scoped-local-coding-v1",
                "executable":own_executable(&f),"workspaceRoots":[f.root]}}}).to_string()).unwrap();
        std::fs::set_permissions(&config_path,std::fs::Permissions::from_mode(0o600)).unwrap();
        let config = crate::user_config::load_test_daemon_owner_config(&config_path);
        let manager = super::super::PtyManager::from_host_config(
            super::super::PtyManager::with_persistence_dir(f.root.join("host-sessions")),&config);
        request.authority_id = manager.admission_authority_id.clone();
        let mut wire = serde_json::to_value(&request).unwrap(); wire["type"] = serde_json::json!("prepareHelperCreation");
        let parsed: crate::daemon::DaemonRequest = serde_json::from_value(wire.clone()).unwrap();
        assert_eq!(serde_json::to_value(parsed).unwrap(),wire);
        let receipt = manager.prepare_helper_creation(request).unwrap();
        assert!(!receipt.scope_enforced && !receipt.launch_available);
        assert!(manager.list_sessions().is_empty());
    }

    #[test]
    fn helper_creation_memory_binding_survives_missing_marker_without_spawning() {
        let f = Fixture::new(); let (manager, request) = creation_fixture(&f);
        current_creation_turn(&f, "33333333-3333-4333-8333-333333333333");
        manager.prepare_helper_creation(request.clone()).unwrap();
        std::fs::remove_file(manager.scoped_marker(&request.target_pane_id).unwrap()).unwrap();
        assert!(manager.scoped_helper_target_reserved(&request.target_pane_id));
        assert!(manager.list_sessions().is_empty());
    }

    fn grant_fixture(f: &Fixture) -> (super::super::PtyManager, PrepareHelperCreationRequest, PathBuf) {
        let (mut manager,mut request) = creation_fixture(f);
        let checkout = f.root.join("checkout"); let grants = f.root.join("grants"); let ledger = f.root.join("requirements");
        for path in [&checkout,&grants,&ledger] { std::fs::create_dir(path).unwrap();
            std::fs::set_permissions(path,std::fs::Permissions::from_mode(0o700)).unwrap(); }
        request.scope_policy.checkout = checkout.to_string_lossy().into();
        request.scope_policy.writable_roots = vec![request.scope_policy.checkout.clone()];
        request.scope_policy.prompt = "original synthetic task".into();
        let source = manager.scoped_helper_source.as_mut().unwrap();
        source.scope_authorization_root = Some(grants.clone()); source.requirements_ledger_path = Some(ledger.join("ledger.jsonl"));
        current_creation_turn(f, "33333333-3333-4333-8333-333333333333");
        let text = serde_json::to_string(&request.scope_policy.prompt).unwrap();
        let text_hash = crate::handoff_native::sha256(text.as_bytes());
        let checkout_wire = serde_json::to_string(&request.scope_policy.checkout).unwrap();
        let scope = format!(r#"{{"version":1,"kind":"scoped-local-coding-v1","checkout":{checkout_wire},"writableRoots":[{checkout_wire}],"network":false,"plugins":false,"hooks":false,"mcp":false,"delegation":false,"postExitShell":false}}"#);
        let binding = format!(r#"{{"version":1,"kind":"original-assignment-scope-v1","origin":"controlled-e2e","authorizationLabel":"Authorized controlled test request","botId":"abcdef123456","generationId":"11111111-1111-4111-8111-111111111111","ownerRef":"owner-words-1","ownerTextSha256":"{text_hash}","requestIds":["request-1"],"requestRevisions":[{{"id":"request-1","msgId":"owner-words-1","status":"new","statusAt":null,"latestAssignment":null}}],"project":{{"id":"fixture-project","checkout":{checkout_wire}}},"scope":{scope},"authorizationGranted":true,"executionAllowed":false,"executionEnforced":false}}"#);
        let binding_hash = crate::handoff_native::sha256(binding.as_bytes());
        let name = crate::handoff_native::sha256(br#"["abcdef123456","owner-words-1"]"#);
        let grant_path = grants.join(format!("{name}.json"));
        std::fs::write(&grant_path,format!("{},\"bindingSha256\":\"{binding_hash}\",\"at\":1000}}",binding.trim_end_matches('}'))).unwrap();
        std::fs::set_permissions(&grant_path,std::fs::Permissions::from_mode(0o600)).unwrap();
        let chat = f.sources.bots.join("abcdef123456/chat.jsonl");
        std::fs::write(&chat,format!(r#"{{"id":"owner-words-1","role":"operator","text":{text}}}
"#)).unwrap(); std::fs::set_permissions(&chat,std::fs::Permissions::from_mode(0o600)).unwrap();
        let ledger_path = ledger.join("ledger.jsonl");
        std::fs::write(&ledger_path,"{\"v\":1,\"e\":\"capture\",\"id\":\"request-1\",\"msgId\":\"owner-words-1\",\"source\":\"bot:abcdef123456\",\"at\":1000}\n").unwrap();
        std::fs::set_permissions(&ledger_path,std::fs::Permissions::from_mode(0o600)).unwrap();
        let evidence_hash = crate::handoff_native::sha256(b"[]");
        let snapshot = format!(r#"{{"botId":"abcdef123456","generationId":"11111111-1111-4111-8111-111111111111","ownerMessageId":"owner-words-1","originalOwner":{{"id":"owner-words-1","textSha256":"{text_hash}"}},"items":[{{"id":"request-1","msgId":"owner-words-1","status":"new","locked":false,"statusAt":null,"updatedAt":1000,"latestAssignment":null,"open":[],"evidenceSha256":"{evidence_hash}"}}],"target":null,"scopeGrantBinding":"{binding_hash}"}}"#);
        request.scope_policy.assignment_sha256 = crate::handoff_native::sha256(snapshot.as_bytes());
        (manager,request,grant_path)
    }

    #[test]
    fn helper_scope_native_reader_matches_original_host_grant_and_refuses_later_assignment_or_owner() {
        let f = Fixture::new(); let (manager,request,_) = grant_fixture(&f);
        let capture = manager.owner_sources.as_ref().unwrap().capture_current_turn(&request.caller_receipt_ref).unwrap();
        let admission = manager.validate_scoped_host_authority(&request.scope_policy,&capture).unwrap();
        assert_eq!(admission.project_id,"fixture-project");
        let receipt=manager.prepare_helper_creation(request.clone()).unwrap();
        assert_eq!(receipt.project_id.as_deref(),Some("fixture-project"));
        assert_eq!(receipt.checkout,request.scope_policy.checkout);
        assert_eq!(receipt.prompt_sha256,crate::handoff_native::sha256(request.scope_policy.prompt.as_bytes()));
        let chat = f.sources.bots.join("abcdef123456/chat.jsonl");
        let original_chat = std::fs::read_to_string(&chat).unwrap();
        std::fs::write(&chat,original_chat.replace("original synthetic task","changed original request")).unwrap();
        assert_eq!(manager.validate_scoped_host_authority(&request.scope_policy,&capture).unwrap_err(),"scoped_owner_changed");
        std::fs::write(&chat,original_chat).unwrap();
        let ledger = manager.scoped_helper_source.as_ref().unwrap().requirements_ledger_path.as_ref().unwrap();
        use std::io::Write;
        let mut file = OpenOptions::new().append(true).open(ledger).unwrap();
        writeln!(file,"{{\"v\":1,\"e\":\"assign\",\"id\":\"request-1\",\"pane\":\"other\",\"at\":1001}}").unwrap();
        assert_eq!(manager.validate_scoped_host_authority(&request.scope_policy,&capture).unwrap_err(),"scoped_assignment_changed");
    }

    #[test]
    fn helper_scope_native_reader_rejects_forged_grant_flags_digest_and_symlinks() {
        let f = Fixture::new(); let (manager,request,path) = grant_fixture(&f);
        let capture = manager.owner_sources.as_ref().unwrap().capture_current_turn(&request.caller_receipt_ref).unwrap();
        let original = std::fs::read_to_string(&path).unwrap();
        std::fs::write(&path,original.replace("\"authorizationGranted\":true","\"authorizationGranted\":false")).unwrap();
        assert!(manager.validate_scoped_host_authority(&request.scope_policy,&capture).is_err());
        std::fs::write(&path,original.replace("Authorized controlled test request","forged label")).unwrap();
        assert!(manager.validate_scoped_host_authority(&request.scope_policy,&capture).is_err());
        let target = f.root.join("grant-target.json"); std::fs::rename(&path,&target).unwrap();
        std::os::unix::fs::symlink(&target,&path).unwrap();
        assert!(manager.validate_scoped_host_authority(&request.scope_policy,&capture).is_err());
    }

    #[test]
    fn helper_scope_native_reader_rechecks_current_creator_before_using_captured_identity() {
        let f=Fixture::new();let(manager,request,_)=grant_fixture(&f);
        let capture=manager.owner_sources.as_ref().unwrap().capture_current_turn(&request.caller_receipt_ref).unwrap();
        f.write_bot("44444444-4444-4444-8444-444444444444");
        assert_eq!(manager.validate_scoped_host_authority(&request.scope_policy,&capture).unwrap_err(),"admission_generation");
    }

    #[test]
    fn helper_scoped_direct_process_clears_environment_closes_stdin_and_keeps_stderr_out_of_observer() {
        let f=Fixture::new();let(mut manager,request,_)=grant_fixture(&f);
        let fake=f.root.join("fake-local-cli");
        std::fs::write(&fake,r#"#!/usr/bin/python3
import json,os,sys
record={'argv':sys.argv[1:],'cwd':os.getcwd(),'envKeys':sorted(os.environ.keys()),'home':os.environ.get('HOME'),'stdinClosed':sys.stdin.read(1)==''}
with open('observed.json','w') as stream: json.dump(record,stream)
sys.stderr.write('local fixture stderr only\n')
"#).unwrap();
        std::fs::set_permissions(&fake,std::fs::Permissions::from_mode(0o700)).unwrap();
        manager.scoped_helper_source.as_mut().unwrap().executable=fake.clone();
        let receipt=manager.prepare_helper_creation(request.clone()).unwrap();
        let home=f.root.join("runtime-home");std::fs::create_dir(&home).unwrap();
        let codex_home=f.root.join("codex-home");std::fs::create_dir(&codex_home).unwrap();
        let launch=ScopedProcessLaunch {creation_request_id:request.creation_request_id.clone(),reservation_id:receipt.reservation_id,
            target_pane_id:request.target_pane_id.clone(),runtime_run_id:uuid::Uuid::new_v4().to_string(),
            executable:fake,checkout:request.scope_policy.checkout.clone(),home,codex_home,
            prompt:request.scope_policy.prompt.clone()};
        let created=manager.start_scoped_process(&launch).unwrap();
        assert_eq!(manager.start_scoped_process(&launch).unwrap(),created);
        assert_eq!(manager.session_events().iter().filter(|event|event.id==request.target_pane_id&&event.kind=="spawned").count(),1);
        // "scoped_observation_busy" is the read's transient answer while the stdout observer thread holds its lock
        // (try_lock under the registry lock, never a wait); a caller asks again. Seen on the PC runner's loaded full
        // run (14.12, 1 of 404) when the read landed while the observer was busy.
        let read=SpawnPreparedHelperRequest {version:1,authority_id:request.authority_id.clone(),
            creation_request_id:request.creation_request_id.clone(),reservation_id:created.reservation_id.clone()};
        let busy_until=std::time::Instant::now()+std::time::Duration::from_secs(5);
        let observed_receipt=loop{
            match manager.read_helper_creation(read.clone()){
                Err(error) if error=="scoped_observation_busy"&&std::time::Instant::now()<busy_until=>std::thread::sleep(std::time::Duration::from_millis(2)),
                other=>break other.unwrap(),
            }
        };
        assert_eq!(observed_receipt.provider_observation.as_ref().unwrap()["session_id"],serde_json::Value::Null);
        assert_eq!(observed_receipt.provider_observation.as_ref().unwrap()["prompt_received"],"unknown");
        let observed=Path::new(&request.scope_policy.checkout).join("observed.json");
        let until=std::time::Instant::now()+std::time::Duration::from_secs(5);
        while !observed.exists()&&std::time::Instant::now()<until{std::thread::sleep(std::time::Duration::from_millis(5));}
        let record:serde_json::Value=serde_json::from_slice(&std::fs::read(observed).unwrap()).unwrap();
        assert_eq!(record["cwd"],request.scope_policy.checkout);assert_eq!(record["stdinClosed"],true);
        assert_eq!(record["argv"],serde_json::to_value(launch.argv()).unwrap());
        let expected=std::collections::HashSet::<String>::from_iter(["HOME","CODEX_HOME","PATH","TERM","COLORTERM","LANG","LC_CTYPE",
            "TERMFLEET_PANE_ID","TERMFLEET_STATUS_RUN_ID"].iter().map(|value|value.to_string()));
        let keys:std::collections::HashSet<String>=record["envKeys"].as_array().unwrap().iter().map(|value|value.as_str().unwrap().to_string()).collect();
        assert_eq!(keys,expected);
        while !manager.snapshot(&request.target_pane_id).unwrap().contains("local fixture stderr only")&&std::time::Instant::now()<until{
            std::thread::sleep(std::time::Duration::from_millis(5));}
        let registry=manager.ptys.lock().unwrap();let entry=registry.get(&request.target_pane_id).unwrap();
        assert_eq!(entry.runtime_run_id,launch.runtime_run_id);
        let observation=entry.scoped_provider_observer.as_ref().unwrap().lock().unwrap().snapshot();
        assert_eq!(observation.events_observed,0);assert!(observation.session_id.is_none()&&observation.refusal.is_none());
        drop(registry);
        assert_eq!(manager.write(&request.target_pane_id,"new instructions\n").unwrap_err(),"scoped_input_denied");
        manager.kill(&request.target_pane_id).unwrap();
        assert_eq!(manager.ensure_detached(Some(request.target_pane_id),None,Some("/usr/bin/true".into()),None,None).unwrap_err(),"scoped_helper_reserved");
    }

    #[test]
    fn helper_scoped_direct_process_uncertain_attempt_is_durable_and_never_replayed() {
        let f=Fixture::new();let(mut manager,request,_)=grant_fixture(&f);
        let executable=f.root.join("broken-fixture-cli");
        std::fs::write(&executable,"#!/nonexistent-synthetic-interpreter\n").unwrap();
        std::fs::set_permissions(&executable,std::fs::Permissions::from_mode(0o700)).unwrap();
        manager.scoped_helper_source.as_mut().unwrap().executable=executable.clone();
        let prepared=manager.prepare_helper_creation(request.clone()).unwrap();
        let launch=ScopedProcessLaunch{creation_request_id:request.creation_request_id.clone(),reservation_id:prepared.reservation_id,
            target_pane_id:request.target_pane_id.clone(),runtime_run_id:uuid::Uuid::new_v4().to_string(),executable,
            checkout:request.scope_policy.checkout.clone(),home:f.root.join("unused-home"),codex_home:f.root.join("unused-codex-home"),
            prompt:request.scope_policy.prompt.clone()};
        assert!(manager.start_scoped_process(&launch).is_err());
        assert_eq!(manager.start_scoped_process(&launch).unwrap_err(),"scoped_creation_unknown");
        assert!(manager.list_sessions().is_empty());
        let attempt=manager.persist_dir.as_ref().unwrap().join(format!("scoped-attempt-{}.json",request.target_pane_id));
        assert!(attempt.is_file());
        std::fs::remove_file(manager.scoped_marker(&request.target_pane_id).unwrap()).unwrap();
        let mut restarted=f.manager();restarted.persist_dir=manager.persist_dir.clone();
        assert_eq!(restarted.ensure_detached(Some(request.target_pane_id),None,Some("/usr/bin/true".into()),None,None).unwrap_err(),"scoped_helper_reserved");
    }

    #[test]
    fn owner_capture_derives_identity_and_rejects_legacy_expiry_and_generation() {
        let f = Fixture::new();
        let captured = f.sources.capture_at(&f.reference, || 1000).unwrap();
        assert_eq!(captured.owner_id, "abcdef123456");
        assert_eq!(captured.generation_id, "11111111-1111-4111-8111-111111111111");
        assert_eq!(captured.issuing_turn_id, "33333333-3333-4333-8333-333333333333");
        assert_eq!(f.sources.capture_at(&f.reference, || 2000).unwrap_err(), "admission_receipt");
        f.write_bot("44444444-4444-4444-8444-444444444444");
        assert_eq!(f.sources.capture_at(&f.reference, || 1000).unwrap_err(), "admission_generation");
        f.write_receipt(serde_json::json!({"version":1}));
        assert_eq!(f.sources.capture_at(&f.reference, || 1000).unwrap_err(), "admission_receipt");
    }

    #[test]
    fn owner_capture_never_accepts_paths_symlinks_or_unsafe_files() {
        let f = Fixture::new();
        for bad in ["", "../receipt", &"b".repeat(65)] { assert_eq!(f.sources.capture_at(bad, || 1000).unwrap_err(), "admission_receipt"); }
        let receipt = f.sources.issuer.join(format!("{}.json", f.reference));
        let original = f.sources.issuer.join("original");
        std::fs::rename(&receipt, &original).unwrap();
        std::os::unix::fs::symlink(&original, &receipt).unwrap();
        assert_eq!(f.sources.capture_at(&f.reference, || 1000).unwrap_err(), "admission_receipt");
        std::fs::remove_file(&receipt).unwrap();
        std::fs::hard_link(&original, &receipt).unwrap();
        assert_eq!(f.sources.capture_at(&f.reference, || 1000).unwrap_err(), "admission_receipt");
        std::fs::remove_file(&original).unwrap();
        std::fs::set_permissions(&receipt, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(f.sources.capture_at(&f.reference, || 1000).unwrap_err(), "admission_receipt");
    }

    #[test]
    fn owner_intent_is_bounded_and_descriptor_identity_is_exact() {
        let intent = OwnerIntent { kind: "createHelper".into(), source_id: "child-request-1".into(), sha256: "a".repeat(64) };
        assert!(intent.validate().is_ok());
        let mut invalid = intent.clone(); invalid.sha256 = "not-a-digest".into();
        assert_eq!(invalid.validate().unwrap_err(), "admission_invalid");
        invalid = intent; invalid.source_id = "x".repeat(129);
        assert_eq!(invalid.validate().unwrap_err(), "admission_invalid");
    }

    #[test]
    fn owner_reservation_retry_retains_exact_obligation_after_source_disappears() {
        let f = Fixture::new(); let manager = f.manager();
        let snapshot = manager.owner_admission_snapshot(OwnerSnapshotRequest { version: 1, caller_receipt_ref: f.reference.clone() }).unwrap();
        assert_eq!(snapshot.owner_revision, "0"); assert!(!snapshot.automatic_close_enabled);
        let request = f.reserve(&manager, "work-1");
        let receipt = manager.reserve_owner_work(request.clone()).unwrap();
        assert_eq!(receipt.pending, 1); assert_eq!(receipt.owner_revision, "1");
        assert_eq!(receipt.capture.owner_id, "abcdef123456");
        std::fs::remove_file(f.sources.issuer.join(format!("{}.json", f.reference))).unwrap();
        assert_eq!(manager.reserve_owner_work(request.clone()).unwrap(), receipt);
        let mut different = request.clone(); different.intent.sha256 = "b".repeat(64);
        assert_eq!(manager.reserve_owner_work(different).unwrap_err(), "admission_binding");
        let mut other_receipt = request.clone(); other_receipt.caller_receipt_ref = "b".repeat(64);
        assert_eq!(manager.reserve_owner_work(other_receipt).unwrap_err(), "admission_binding");
        let mut stale = request; stale.authority_id = uuid::Uuid::new_v4().to_string();
        assert_eq!(manager.reserve_owner_work(stale).unwrap_err(), "admission_authority");
        assert_eq!(manager.reserve_owner_work(f.reserve(&manager, "new-work")).unwrap_err(), "admission_receipt");
        let registry = manager.ptys.lock().unwrap();
        assert!(registry.owner_validations.is_empty()); assert!(registry.sessions.is_empty());
        assert_eq!(registry.owners.values().next().unwrap().work.len(), 1);
    }

    #[test]
    fn owner_validation_capacity_close_fence_and_unwind_share_registry() {
        let manager = super::super::PtyManager::new();
        let slots: Vec<_> = (0..super::super::OWNER_VALIDATION_LIMIT).map(|_| manager.begin_owner_validation().unwrap()).collect();
        assert!(matches!(manager.begin_owner_validation(), Err(e) if e == "admission_validation_capacity"));
        assert_eq!(manager.conditional_close_session(1, "fixture", &manager.admission_authority_id, "run", "0", "opaque").unwrap_err(), "admission_pending");
        drop(slots);
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _slot = manager.begin_owner_validation().unwrap();
            panic!("synthetic verifier unwind");
        }));
        assert!(manager.ptys.lock().unwrap().owner_validations.is_empty());
        assert_eq!(manager.owner_admission_snapshot(OwnerSnapshotRequest { version: 1, caller_receipt_ref: "a".repeat(64) }).unwrap_err(), "admission_source_unconfigured");
        assert!(manager.ptys.lock().unwrap().owner_validations.is_empty());
    }

    #[test]
    fn owner_reservation_concurrency_and_capacity_never_evict_or_duplicate() {
        let f = Fixture::new(); let manager = f.manager(); let request = f.reserve(&manager, "same-work");
        std::thread::scope(|scope| {
            let handles: Vec<_> = (0..8).map(|_| scope.spawn(|| manager.reserve_owner_work(request.clone()).unwrap())).collect();
            let receipts: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
            assert!(receipts.iter().all(|r| r == &receipts[0]));
        });
        let key = ("abcdef123456".into(), "11111111-1111-4111-8111-111111111111".into());
        {
            let mut registry = manager.ptys.lock().unwrap();
            let owner = registry.owners.get_mut(&key).unwrap();
            assert_eq!(owner.work.len(), 1);
            for n in 1..super::super::ADMISSION_HISTORY_LIMIT { owner.admission.reserve(&format!("fixture-{n}")).unwrap(); }
        }
        assert_eq!(manager.reserve_owner_work(f.reserve(&manager, "capacity-work")).unwrap_err(), "admission_capacity");
        assert!(manager.reserve_owner_work(request).is_ok());
        {
            let mut registry = manager.ptys.lock().unwrap();
            let owner = registry.owners.get_mut(&key).unwrap();
            assert_eq!(owner.admission.pending(), super::super::ADMISSION_HISTORY_LIMIT);
            assert_eq!(owner.work.len(), 1);
            owner.admission.revision = u64::MAX;
        }
        // Capacity remains fail closed; neither overflow nor retry resets history.
        assert_eq!(manager.reserve_owner_work(f.reserve(&manager, "still-full")).unwrap_err(), "admission_capacity");
        assert!(manager.ptys.lock().unwrap().owner_validations.is_empty());
    }

    #[test]
    fn owner_capture_checks_generation_again_outside_global_registry_lock() {
        let f = Fixture::new(); let manager = f.manager();
        let _validation = manager.begin_owner_validation().unwrap();
        let mut clock_calls = 0;
        let result = f.sources.capture_at(&f.reference, || {
            assert!(manager.ptys.try_lock().is_ok());
            clock_calls += 1;
            if clock_calls == 1 { f.write_bot("44444444-4444-4444-8444-444444444444"); }
            1000
        });
        assert_eq!(result.unwrap_err(), "admission_generation");
    }

    #[test]
    fn owner_capacity_and_revision_overflow_leave_no_accepted_work() {
        let f = Fixture::new(); let manager = f.manager();
        manager.owner_admission_snapshot(OwnerSnapshotRequest { version: 1, caller_receipt_ref: f.reference.clone() }).unwrap();
        {
            let mut registry = manager.ptys.lock().unwrap();
            registry.owners.values_mut().next().unwrap().admission.revision = u64::MAX;
        }
        assert_eq!(manager.reserve_owner_work(f.reserve(&manager, "overflow")).unwrap_err(), "admission_overflow");
        {
            let mut registry = manager.ptys.lock().unwrap();
            assert!(registry.owners.values().next().unwrap().work.is_empty());
            registry.owners.clear();
            // A synthetic full registry; production never clears or evicts it.
            for n in 0..super::super::OWNER_IDENTITY_LIMIT {
                registry.owners.insert((format!("fixture-{n}"), uuid::Uuid::new_v4().to_string()), OwnerEntry::default());
            }
        }
        assert_eq!(manager.reserve_owner_work(f.reserve(&manager, "full-owner-registry")).unwrap_err(), "admission_capacity");
        let registry = manager.ptys.lock().unwrap();
        assert_eq!(registry.owners.len(), super::super::OWNER_IDENTITY_LIMIT);
        assert!(registry.owner_validations.is_empty()); assert!(registry.sessions.is_empty());
    }

    #[test]
    fn owner_capture_rejects_missing_turn_wrong_root_and_special_file() {
        let f = Fixture::new();
        let path = f.sources.issuer.join(format!("{}.json", f.reference));
        let original: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        for (key, value) in [("issuingTurnId", serde_json::Value::Null), ("sessionId", serde_json::json!("not-uuid")),
            ("botFolder", serde_json::json!("/other/source/abcdef123456"))] {
            let mut invalid = original.clone(); invalid[key] = value; f.write_receipt(invalid);
            assert_eq!(f.sources.capture_at(&f.reference, || 1000).unwrap_err(), "admission_receipt");
        }
        std::fs::remove_file(&path).unwrap();
        let cpath = std::ffi::CString::new(path.as_os_str().as_encoded_bytes()).unwrap();
        // SAFETY: a synthetic unique temporary pathname, no live FIFO or daemon.
        assert_eq!(unsafe { libc::mkfifo(cpath.as_ptr(), 0o600) }, 0);
        assert_eq!(f.sources.capture_at(&f.reference, || 1000).unwrap_err(), "admission_receipt");
    }

    #[test]
    fn owner_startup_configures_only_trusted_explicit_roots_without_enabling_close() {
        let f = Fixture::new();
        let config_path = f.root.join("config.json");
        let raw = serde_json::json!({"helperOwnerSource":{"version":1,"kind":"termcontrol",
            "callerReceiptsDir":f.sources.issuer,"botRecordsDir":f.sources.bots}}).to_string();
        std::fs::write(&config_path, &raw).unwrap();
        std::fs::set_permissions(&config_path, std::fs::Permissions::from_mode(0o600)).unwrap();
        let config = crate::user_config::load_test_daemon_owner_config(&config_path);
        // Exercise the exact private startup conversion with a nonpersistent
        // manager; never initialize/prune the operator's real session directory.
        let manager = super::super::PtyManager::from_host_config(super::super::PtyManager::new(), &config);
        let sources = manager.owner_sources.as_ref().unwrap();
        assert_eq!(sources.issuer, f.sources.issuer); assert_eq!(sources.bots, f.sources.bots);
        assert!(manager.ptys.lock().unwrap().sessions.is_empty());
        assert_eq!(manager.conditional_close_session(1, "fixture", &manager.admission_authority_id, "run", "0", "opaque").unwrap_err(), "admission_disabled");
        let direct: crate::user_config::UserConfig = serde_json::from_str(&raw).unwrap();
        let unconfigured = super::super::PtyManager::from_host_config(super::super::PtyManager::new(), &direct);
        assert!(unconfigured.owner_sources.is_none(), "direct serde cannot certify source");
        std::fs::set_permissions(&config_path, std::fs::Permissions::from_mode(0o666)).unwrap();
        let invalid = crate::user_config::load_test_daemon_owner_config(&config_path);
        let unconfigured = super::super::PtyManager::from_host_config(super::super::PtyManager::new(), &invalid);
        assert!(unconfigured.owner_sources.is_none());
        assert!(super::super::PtyManager::new().owner_sources.is_none());
    }
}
