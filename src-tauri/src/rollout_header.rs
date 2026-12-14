//! The first record of a Codex rollout file, read within a deadline (input admission, `verify_managed_codex_input`).
//!
//! Reads in chunks from the verifier's own open file description, so nothing the provider reads is consumed. Only the
//! bytes before the first newline are returned, so a later record is never parsed. Reading one byte per syscall made a
//! valid 22 KiB header (real Codex session metadata) cost ~45k syscalls. Under full-suite or busy-machine load that
//! overran the 150 ms admission deadline and turned the right answer into `agent_input_session_unknown` (PCCI.7).

use std::io::Read;
use std::time::Instant;

/// Upper bound on a first record. A larger one is not a session header the verifier will trust.
pub(super) const MAX_HEADER: usize = 256 * 1024;
const CHUNK: usize = 16 * 1024;

/// `Ok(Some(bytes))`: the first record, without its newline. `Ok(None)`: no newline within `MAX_HEADER` bytes, or the
/// file ended first. `Err(())`: a read failed or the deadline passed.
pub(super) fn first_record(file: &mut impl Read, deadline: Instant) -> Result<Option<Vec<u8>>, ()> {
    let mut header = Vec::new();
    let mut chunk = [0u8; CHUNK];
    while header.len() < MAX_HEADER {
        if Instant::now() > deadline { return Err(()); }
        let want = CHUNK.min(MAX_HEADER - header.len());
        let n = file.read(&mut chunk[..want]).map_err(|_| ())?;
        if n == 0 { return Ok(None); }
        if let Some(end) = chunk[..n].iter().position(|&b| b == b'\n') {
            header.extend_from_slice(&chunk[..end]);
            return Ok(Some(header));
        }
        header.extend_from_slice(&chunk[..n]);
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn later() -> Instant { Instant::now() + Duration::from_secs(5) }

    #[test]
    fn returns_only_the_first_record() {
        let text = format!("{}\nnot session metadata\n", "x".repeat(22 * 1024));
        assert_eq!(first_record(&mut text.as_bytes(), later()), Ok(Some(vec![b'x'; 22 * 1024])));
    }

    #[test]
    fn a_header_at_the_bound_or_without_newline_is_not_trusted() {
        let at_bound = "x".repeat(MAX_HEADER);
        assert_eq!(first_record(&mut format!("{at_bound}\n").as_bytes(), later()), Ok(None));
        let just_under = "x".repeat(MAX_HEADER - 1);
        assert_eq!(first_record(&mut format!("{just_under}\n").as_bytes(), later()), Ok(Some(just_under.into_bytes())));
        assert_eq!(first_record(&mut "no newline".as_bytes(), later()), Ok(None));
    }

    #[test]
    fn a_passed_deadline_refuses() {
        let past = Instant::now() - Duration::from_millis(1);
        assert_eq!(first_record(&mut "x\n".as_bytes(), past), Err(()));
    }

    /// The old reader's cost: one syscall per byte. A pipe-backed file shows the count is now per chunk.
    #[test]
    fn a_long_header_takes_a_handful_of_reads() {
        struct Counting<'a> { inner: &'a [u8], reads: usize }
        impl Read for Counting<'_> {
            fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> { self.reads += 1; self.inner.read(buf) }
        }
        let text = format!("{}\nlater\n", "x".repeat(22 * 1024));
        let mut file = Counting { inner: text.as_bytes(), reads: 0 };
        assert!(first_record(&mut file, later()).unwrap().is_some());
        assert!(file.reads <= 3, "reads: {}", file.reads);
    }
}
