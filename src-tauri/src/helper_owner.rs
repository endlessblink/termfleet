//! Cooperative creator attribution, not isolation from the same Unix user.
//! Production roots deliberately remain unconfigured; tests use synthetic files.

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

// These roots can only come from a future private host-config integration. No
// production constructor, HOME/environment fallback or caller-supplied path.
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
fn directory(path: &Path) -> Result<File, &'static str> {
    let file = OpenOptions::new().read(true).custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC)
        .open(path).map_err(|_| "admission_receipt")?;
    check_metadata(&file.metadata().map_err(|_| "admission_receipt")?, true)?;
    Ok(file)
}
fn open_at(parent: &File, name: &str, dir: bool) -> Result<File, &'static str> {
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
fn json_at(parent: &File, name: &str, limit: u64) -> Result<serde_json::Value, &'static str> {
    let file = open_at(parent, name, false)?;
    if file.metadata().map_err(|_| "admission_receipt")?.len() > limit { return Err("admission_receipt"); }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).map_err(|_| "admission_receipt")?;
    if bytes.len() as u64 > limit { return Err("admission_receipt"); }
    serde_json::from_slice(&bytes).map_err(|_| "admission_receipt")
}
impl OwnerSources {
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
