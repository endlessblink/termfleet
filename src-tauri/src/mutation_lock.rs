//! Cooperative canonical-source exclusion shared with the host bridge.
//! Locks belong to one open file description. Never unlink or replace their
//! inode, reap a stale owner, or retry a protected effect after contention.

use std::fs::{File, OpenOptions};
use std::path::Path;

#[cfg(unix)]
use std::os::unix::{
    fs::{MetadataExt, OpenOptionsExt},
    io::AsRawFd,
};

pub(crate) struct MutationLock {
    file: File,
    path: std::path::PathBuf,
    #[cfg(unix)]
    identity: (u64, u64),
}

impl MutationLock {
    #[cfg(unix)]
    pub(crate) fn acquire(source: &Path) -> Result<Self, String> {
        let mut name = source.as_os_str().to_os_string();
        name.push(".mutation.lock");
        let path = std::path::PathBuf::from(name);
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC)
            .open(&path)
            .map_err(|error| format!("Mutation lock open refused: {error}"))?;
        let metadata = file.metadata().map_err(|error| error.to_string())?;
        if !private(&metadata) {
            return Err("Mutation lock is not a private owned regular file".into());
        }
        // Nonblocking only. The caller must hold ensure_lock before taking the
        // source locks in bot, chat, ledger, workspace, provider order. No
        // canonical writer may wait for ensure_lock while holding a source lock.
        if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
            return Err(format!(
                "Mutation lock unavailable: {}",
                std::io::Error::last_os_error()
            ));
        }
        let held = Self {
            file,
            path,
            identity: (metadata.dev(), metadata.ino()),
        };
        held.validate()?;
        Ok(held)
    }

    #[cfg(not(unix))]
    pub(crate) fn acquire(_source: &Path) -> Result<Self, String> {
        Err("Canonical source mutation locks are unavailable on this platform".into())
    }

    #[cfg(unix)]
    pub(crate) fn validate(&self) -> Result<(), String> {
        let opened = self.file.metadata().map_err(|error| error.to_string())?;
        let current = std::fs::symlink_metadata(&self.path).map_err(|error| error.to_string())?;
        if !private(&opened)
            || !private(&current)
            || (opened.dev(), opened.ino()) != self.identity
            || (current.dev(), current.ino()) != self.identity
        {
            return Err("Mutation lock identity changed before the operation".into());
        }
        Ok(())
    }
}

#[cfg(unix)]
fn private(metadata: &std::fs::Metadata) -> bool {
    metadata.is_file()
        && metadata.uid() == unsafe { libc::geteuid() }
        && metadata.nlink() == 1
        && metadata.mode() & 0o777 == 0o600
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};

    #[test]
    fn refuses_unsafe_source_lock_and_replaced_identity() {
        let root =
            std::env::temp_dir().join(format!("tf-native-mutation-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let source = root.join("source");
        let lock = root.join("source.mutation.lock");
        std::fs::write(root.join("target"), b"").unwrap();
        symlink(root.join("target"), &lock).unwrap();
        assert!(MutationLock::acquire(&source).is_err());
        std::fs::remove_file(&lock).unwrap();
        std::fs::write(&lock, b"").unwrap();
        std::fs::set_permissions(&lock, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(MutationLock::acquire(&source).is_err());
        std::fs::set_permissions(&lock, std::fs::Permissions::from_mode(0o600)).unwrap();
        std::fs::hard_link(&lock, root.join("alias")).unwrap();
        assert!(MutationLock::acquire(&source).is_err());
        std::fs::remove_file(root.join("alias")).unwrap();
        let held = MutationLock::acquire(&source).unwrap();
        assert!(MutationLock::acquire(&source).is_err());
        std::fs::rename(&lock, root.join("old")).unwrap();
        std::fs::write(&lock, b"").unwrap();
        std::fs::set_permissions(&lock, std::fs::Permissions::from_mode(0o600)).unwrap();
        assert!(held.validate().is_err());
        drop(held);
        assert!(MutationLock::acquire(&source).is_ok());
        std::fs::remove_dir_all(root).unwrap();
    }
}
