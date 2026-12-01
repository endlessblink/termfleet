# Narrow cleanup of synthetic owner receipts

Status: inspection access required; no live-log cleanup has run.

A private restart test accidentally used the default owner-words receipt store in three failed cases. A follow-up audit found two more possible receipts from an existing dead-grant fixture. The private restart fixture has since been corrected to use a private receipt directory, with an assertion before sending; the constructor default is being corrected too. No real model was called. These five test receipts must not remain valid statements attributed to Noam.

## Exact inspection scope

- File: `/home/endlessblink/.config/termcontrol/owner-words.jsonl` only.
- Match timestamp at or after `2026-12-01T23:07:50.536Z` and before `2026-12-01T23:14:00Z`, plus either bot name `Recovery probe` / exact text `Calculate six times seven.` (three entries), or bot name `Deadcancelled` or `Deadblocked` / exact text `hello` (one each).
- Expect exactly five matching synthetic entries. Stop if the count, shape, or identity is ambiguous. The additional suite's archive was written at `2026-12-01T23:10:55.972Z` after 28.98 seconds; its fixture source confirms the two owner sends.
- Report only their IDs, bot IDs, timestamps, and count. Never output other conversation text, signatures, or the signing key. Never access `owner-words.key`.

## Proposed cleanup

After exact IDs are established, invalidate only those five receipts. Preserve every unrelated row and any concurrent append. The existing receipt module has no revocation operation and its writer does not share a mutation lock, so do not rewrite or truncate the whole log. The bounded same-length invalidation utility changes only the synthetic signature field names, with identity/content/inode checks before each write, fsync, and exact read-back. Stop on a changed inode or unexpected record; retain a sanitized cleanup receipt. No terminal or service restart is part of this cleanup.

The only intended change is that verification of these synthetic IDs no longer treats them as words Noam typed. Ordinary owner receipts remain byte-for-byte unchanged.

## Access gate

The lean-ctx file-access guard refused direct access within the protected TermControl configuration directory and requires the user to grant the path. Do not bypass that guard with a different reader or relax access to the entire directory.

Exact-file grant requested:

```bash
lean-ctx allow-path /home/endlessblink/.config/termcontrol/owner-words.jsonl
```
