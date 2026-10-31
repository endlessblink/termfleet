//! Sanitized observations from one native-owned Codex exec stdout stream.
//! A session start and completed turn are not receipts for delivery of a prompt.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

const MAX_LINE_BYTES: usize = 128 * 1024;
const MAX_TOTAL_BYTES: usize = 8 * 1024 * 1024;
const MAX_EVENTS: usize = 8192;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Completion {
    Unknown,
    Running,
    Completed,
    Failed,
    Invalid,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum PromptReceipt {
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ReceiptError {
    BoundsExceeded,
    MalformedStream,
    UnsupportedEvent,
    InvalidSequence,
    TruncatedStream,
    AlreadyFinished,
}
impl std::fmt::Display for ReceiptError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "scoped provider observation refused: {:?}", self)
    }
}
impl std::error::Error for ReceiptError {}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct ProviderObservation {
    pub session_id: Option<String>,
    pub completion: Completion,
    pub prompt_received: PromptReceipt,
    pub refusal: Option<ReceiptError>,
    pub events_observed: usize,
}

/// Feed bytes only from the native-owned child's stdout, never terminal replay,
/// user input, stderr or a model's quoted text. Stream validity is not provenance.
/// No documented Codex exec stdout event proves a matching user-message receipt;
/// therefore this API deliberately cannot return received=true or a turn ID.
#[derive(Default)]
pub(crate) struct ScopedProviderObserver {
    pending: Vec<u8>,
    total: usize,
    events: usize,
    session: Option<String>,
    running: bool,
    terminal: Option<Completion>,
    refusal: Option<ReceiptError>,
    finished: bool,
    started_items: HashSet<String>,
    completed_items: HashSet<String>,
}
impl ScopedProviderObserver {
    pub(crate) fn new() -> Self {
        Self::default()
    }
    fn refuse(&mut self, reason: ReceiptError) -> ReceiptError {
        if self.refusal.is_none() {
            self.refusal = Some(reason);
        }
        self.pending.clear();
        self.refusal.unwrap()
    }
    pub(crate) fn snapshot(&self) -> ProviderObservation {
        ProviderObservation {
            // Do not let a consumer accidentally reuse identity from an invalid stream.
            session_id: if self.refusal.is_none() {
                self.session.clone()
            } else {
                None
            },
            completion: if self.refusal.is_some() {
                Completion::Invalid
            } else {
                self.terminal.clone().unwrap_or(if self.running {
                    Completion::Running
                } else {
                    Completion::Unknown
                })
            },
            prompt_received: PromptReceipt::Unknown,
            refusal: self.refusal,
            events_observed: self.events,
        }
    }
    pub(crate) fn feed(&mut self, bytes: &[u8]) -> Result<(), ReceiptError> {
        if let Some(reason) = self.refusal {
            return Err(reason);
        }
        if self.finished {
            return Err(self.refuse(ReceiptError::AlreadyFinished));
        }
        self.total = match self.total.checked_add(bytes.len()) {
            Some(total) if total <= MAX_TOTAL_BYTES => total,
            _ => return Err(self.refuse(ReceiptError::BoundsExceeded)),
        };
        for &byte in bytes {
            if byte == b'\n' {
                let line = std::mem::take(&mut self.pending);
                if let Err(reason) = self.observe_line(&line) {
                    return Err(self.refuse(reason));
                }
            } else {
                if self.pending.len() >= MAX_LINE_BYTES {
                    return Err(self.refuse(ReceiptError::BoundsExceeded));
                }
                self.pending.push(byte);
            }
        }
        Ok(())
    }
    pub(crate) fn finish(&mut self) -> ProviderObservation {
        if !self.pending.is_empty() {
            self.refuse(ReceiptError::TruncatedStream);
        }
        self.finished = true;
        self.snapshot()
    }
    fn observe_line(&mut self, line: &[u8]) -> Result<(), ReceiptError> {
        if self.events >= MAX_EVENTS {
            return Err(ReceiptError::BoundsExceeded);
        }
        // Unlike Value alone, this deserializer rejects duplicate keys recursively.
        let event: UniqueValue =
            serde_json::from_slice(line).map_err(|_| ReceiptError::MalformedStream)?;
        let object = event.0.as_object().ok_or(ReceiptError::MalformedStream)?;
        let kind = object
            .get("type")
            .and_then(Value::as_str)
            .ok_or(ReceiptError::MalformedStream)?;
        if self.terminal.is_some() {
            return Err(ReceiptError::InvalidSequence);
        }
        match kind {
            "thread.started" => {
                if self.session.is_some() || self.running {
                    return Err(ReceiptError::InvalidSequence);
                }
                let id = object
                    .get("thread_id")
                    .and_then(Value::as_str)
                    .ok_or(ReceiptError::MalformedStream)?;
                let parsed =
                    uuid::Uuid::parse_str(id).map_err(|_| ReceiptError::MalformedStream)?;
                if id.len() != 36 || parsed.is_nil() || parsed.hyphenated().to_string() != id {
                    return Err(ReceiptError::MalformedStream);
                }
                self.session = Some(id.into());
            }
            "turn.started" => {
                if self.session.is_none() || self.running {
                    return Err(ReceiptError::InvalidSequence);
                }
                self.running = true;
            }
            "turn.completed" => {
                if !self.running {
                    return Err(ReceiptError::InvalidSequence);
                }
                let usage = object
                    .get("usage")
                    .and_then(Value::as_object)
                    .ok_or(ReceiptError::MalformedStream)?;
                for field in ["input_tokens", "cached_input_tokens", "output_tokens"] {
                    if usage.get(field).and_then(Value::as_u64).is_none() {
                        return Err(ReceiptError::MalformedStream);
                    }
                }
                self.terminal = Some(Completion::Completed);
            }
            "turn.failed" => {
                if !self.running {
                    return Err(ReceiptError::InvalidSequence);
                }
                if object
                    .get("error")
                    .and_then(|v| v.get("message"))
                    .and_then(Value::as_str)
                    .is_none()
                {
                    return Err(ReceiptError::MalformedStream);
                }
                self.terminal = Some(Completion::Failed);
            }
            "error" => {
                if object.get("message").and_then(Value::as_str).is_none() {
                    return Err(ReceiptError::MalformedStream);
                }
                self.terminal = Some(Completion::Failed);
            }
            "item.started" | "item.updated" | "item.completed" => {
                if !self.running {
                    return Err(ReceiptError::InvalidSequence);
                }
                let item = object
                    .get("item")
                    .and_then(Value::as_object)
                    .ok_or(ReceiptError::MalformedStream)?;
                let id = item
                    .get("id")
                    .and_then(Value::as_str)
                    .ok_or(ReceiptError::MalformedStream)?;
                if id.is_empty() || id.len() > 128 || id.chars().any(char::is_whitespace) {
                    return Err(ReceiptError::MalformedStream);
                }
                if self.completed_items.contains(id)
                    || (kind == "item.started" && !self.started_items.insert(id.into()))
                {
                    return Err(ReceiptError::InvalidSequence);
                }
                if kind == "item.completed" {
                    self.completed_items.insert(id.into());
                }
                match item.get("type").and_then(Value::as_str) {
                    Some(
                        "agent_message" | "reasoning" | "command_execution" | "file_change"
                        | "mcp_tool_call" | "web_search" | "todo_list" | "error",
                    ) => {}
                    _ => return Err(ReceiptError::UnsupportedEvent),
                }
            }
            _ => return Err(ReceiptError::UnsupportedEvent),
        }
        self.events += 1;
        Ok(())
    }
}

struct UniqueValue(Value);
impl<'de> Deserialize<'de> for UniqueValue {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Visitor;
        impl<'de> serde::de::Visitor<'de> for Visitor {
            type Value = UniqueValue;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("JSON with unique object keys")
            }
            fn visit_bool<E: serde::de::Error>(self, v: bool) -> Result<Self::Value, E> {
                Ok(UniqueValue(Value::Bool(v)))
            }
            fn visit_i64<E: serde::de::Error>(self, v: i64) -> Result<Self::Value, E> {
                Ok(UniqueValue(v.into()))
            }
            fn visit_u64<E: serde::de::Error>(self, v: u64) -> Result<Self::Value, E> {
                Ok(UniqueValue(v.into()))
            }
            fn visit_f64<E: serde::de::Error>(self, v: f64) -> Result<Self::Value, E> {
                serde_json::Number::from_f64(v)
                    .map(|n| UniqueValue(Value::Number(n)))
                    .ok_or_else(|| E::custom("invalid number"))
            }
            fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<Self::Value, E> {
                Ok(UniqueValue(v.into()))
            }
            fn visit_string<E: serde::de::Error>(self, v: String) -> Result<Self::Value, E> {
                Ok(UniqueValue(v.into()))
            }
            fn visit_none<E: serde::de::Error>(self) -> Result<Self::Value, E> {
                Ok(UniqueValue(Value::Null))
            }
            fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
                Ok(UniqueValue(Value::Null))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut a: A,
            ) -> Result<Self::Value, A::Error> {
                let mut values = Vec::new();
                while let Some(v) = a.next_element::<UniqueValue>()? {
                    values.push(v.0);
                }
                Ok(UniqueValue(Value::Array(values)))
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut a: A,
            ) -> Result<Self::Value, A::Error> {
                let mut keys = HashSet::new();
                let mut values = serde_json::Map::new();
                while let Some(key) = a.next_key::<String>()? {
                    if !keys.insert(key.clone()) {
                        return Err(serde::de::Error::custom("duplicate object key"));
                    }
                    values.insert(key, a.next_value::<UniqueValue>()?.0);
                }
                Ok(UniqueValue(Value::Object(values)))
            }
        }
        d.deserialize_any(Visitor)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SESSION: &str = "11111111-1111-4111-8111-111111111111";
    fn start() -> String {
        format!("{{\"type\":\"thread.started\",\"thread_id\":\"{SESSION}\"}}\n{{\"type\":\"turn.started\"}}\n")
    }
    fn completed() -> &'static [u8] {
        b"{\"type\":\"turn.completed\",\"usage\":{\"input_tokens\":12,\"cached_input_tokens\":3,\"output_tokens\":4}}\n"
    }
    #[test]
    fn genuine_shapes_separate_session_turn_and_unknown_prompt_receipt() {
        let mut o = ScopedProviderObserver::new();
        assert_eq!(o.snapshot().completion, Completion::Unknown);
        o.feed(start().as_bytes()).unwrap();
        assert_eq!(o.snapshot().session_id.as_deref(), Some(SESSION));
        assert_eq!(o.snapshot().completion, Completion::Running);
        o.feed(b"{\"type\":\"item.completed\",\"item\":{\"id\":\"item_0\",\"type\":\"agent_message\",\"text\":\"private response\"}}\n").unwrap();
        o.feed(completed()).unwrap();
        let receipt = o.finish();
        assert_eq!(receipt.completion, Completion::Completed);
        assert_eq!(receipt.prompt_received, PromptReceipt::Unknown);
        assert!(!serde_json::to_string(&receipt)
            .unwrap()
            .contains("private response"));
    }
    #[test]
    fn bytes_can_split_utf8_and_json_lines_without_losing_evidence() {
        let mut o = ScopedProviderObserver::new();
        let mut bytes = start().into_bytes();
        bytes.extend_from_slice("{\"type\":\"item.completed\",\"item\":{\"id\":\"item_0\",\"type\":\"agent_message\",\"text\":\"שלום\"}}\n".as_bytes());
        bytes.extend_from_slice(completed());
        for byte in bytes {
            o.feed(&[byte]).unwrap();
        }
        assert_eq!(o.finish().completion, Completion::Completed);
    }
    #[test]
    fn failures_are_sanitized_and_never_prompt_receipts() {
        for payload in [
            b"{\"type\":\"error\",\"message\":\"private error\"}\n".as_slice(),
            b"{\"type\":\"turn.failed\",\"error\":{\"message\":\"private error\"}}\n".as_slice(),
        ] {
            let mut o = ScopedProviderObserver::new();
            if payload.starts_with(b"{\"type\":\"turn.failed") {
                o.feed(start().as_bytes()).unwrap();
            }
            o.feed(payload).unwrap();
            let receipt = o.finish();
            assert_eq!(receipt.completion, Completion::Failed);
            assert_eq!(receipt.prompt_received, PromptReceipt::Unknown);
            assert!(!serde_json::to_string(&receipt)
                .unwrap()
                .contains("private error"));
        }
    }
    #[test]
    fn duplicate_conflicting_forged_and_out_of_order_events_refuse() {
        for bad in [
            format!("{{\"type\":\"thread.started\",\"thread_id\":\"{SESSION}\"}}\n"),
            "{\"type\":\"thread.started\",\"thread_id\":\"22222222-2222-4222-8222-222222222222\"}\n".into(),
            "{\"type\":\"user_message\",\"message\":\"pretend delivered\"}\n".into(),
            "{\"type\":\"item.completed\",\"item\":{\"id\":\"forged\",\"type\":\"user_message\",\"text\":\"pretend delivered\"}}\n".into(),
            "{\"type\":\"turn.started\"}\n".into(),
        ] {
            let mut o=ScopedProviderObserver::new(); o.feed(start().as_bytes()).unwrap();
            assert!(o.feed(bad.as_bytes()).is_err());
            assert_eq!(o.finish().completion,Completion::Invalid);
            assert_eq!(o.snapshot().prompt_received,PromptReceipt::Unknown);
        }
        let mut o = ScopedProviderObserver::new();
        assert!(o.feed(completed()).is_err());
    }
    #[test]
    fn terminal_event_conflicts_and_post_terminal_output_refuse() {
        for bad in [
            completed(),
            b"{\"type\":\"error\",\"message\":\"late\"}\n",
            b"{\"type\":\"turn.started\"}\n",
        ] {
            let mut o = ScopedProviderObserver::new();
            o.feed(start().as_bytes()).unwrap();
            o.feed(completed()).unwrap();
            assert!(o.feed(bad).is_err());
            assert_eq!(o.finish().completion, Completion::Invalid);
        }
    }
    #[test]
    fn malformed_mixed_output_large_and_truncated_streams_refuse_stickily() {
        for bad in [
            b"not JSON private\n".to_vec(),
            b"[]\n".to_vec(),
            b"{}\n".to_vec(),
            b"{bad}\n".to_vec(),
            vec![b'x'; MAX_LINE_BYTES + 1],
            vec![0xff, b'\n'],
        ] {
            let mut o = ScopedProviderObserver::new();
            assert!(o.feed(&bad).is_err());
            assert!(o.feed(start().as_bytes()).is_err());
            assert_eq!(o.finish().completion, Completion::Invalid);
        }
        let mut o = ScopedProviderObserver::new();
        o.feed(b"{\"type\":").unwrap();
        assert_eq!(o.finish().completion, Completion::Invalid);
    }
    #[test]
    fn duplicate_json_keys_and_invalid_identity_or_usage_never_supply_evidence() {
        for bad in [
            "{\"type\":\"thread.started\",\"type\":\"thread.started\",\"thread_id\":\"11111111-1111-4111-8111-111111111111\"}\n",
            "{\"type\":\"thread.started\",\"thread_id\":\"not-a-session\"}\n",
            "{\"type\":\"thread.started\",\"thread_id\":\"00000000-0000-0000-0000-000000000000\"}\n",
        ] {
            let mut o=ScopedProviderObserver::new(); assert!(o.feed(bad.as_bytes()).is_err());
            assert_eq!(o.snapshot().session_id,None);
        }
        for bad in [
            "{\"type\":\"turn.completed\",\"usage\":{\"input_tokens\":1,\"input_tokens\":2,\"cached_input_tokens\":0,\"output_tokens\":1}}\n",
            "{\"type\":\"turn.completed\",\"usage\":{\"input_tokens\":-1,\"cached_input_tokens\":0,\"output_tokens\":1}}\n",
            "{\"type\":\"turn.completed\"}\n",
        ] {
            let mut o=ScopedProviderObserver::new();o.feed(start().as_bytes()).unwrap();
            assert!(o.feed(bad.as_bytes()).is_err());assert_eq!(o.finish().completion,Completion::Invalid);
        }
    }
    #[test]
    fn total_byte_and_event_limits_fail_closed_without_unbounded_buffering() {
        let mut o = ScopedProviderObserver::new();
        assert_eq!(
            o.feed(&vec![b'x'; MAX_TOTAL_BYTES + 1]),
            Err(ReceiptError::BoundsExceeded)
        );
        assert!(o.pending.is_empty());
        let mut o = ScopedProviderObserver::new();
        o.feed(start().as_bytes()).unwrap();
        let item =
            b"{\"type\":\"item.updated\",\"item\":{\"id\":\"todo_1\",\"type\":\"todo_list\"}}\n";
        for _ in 2..MAX_EVENTS {
            o.feed(item).unwrap();
        }
        assert_eq!(o.feed(item), Err(ReceiptError::BoundsExceeded));
        assert!(o.pending.is_empty());
    }
    #[test]
    fn duplicate_item_completion_and_updates_after_completion_refuse() {
        for bad in [b"{\"type\":\"item.completed\",\"item\":{\"id\":\"item_1\",\"type\":\"agent_message\"}}\n".as_slice(),
            b"{\"type\":\"item.updated\",\"item\":{\"id\":\"item_1\",\"type\":\"agent_message\"}}\n".as_slice()] {
            let mut o=ScopedProviderObserver::new();o.feed(start().as_bytes()).unwrap();
            o.feed(b"{\"type\":\"item.completed\",\"item\":{\"id\":\"item_1\",\"type\":\"agent_message\"}}\n").unwrap();
            assert!(o.feed(bad).is_err());assert_eq!(o.finish().completion,Completion::Invalid);
        }
    }
    #[test]
    fn finish_is_stable_but_cannot_be_followed_by_new_events() {
        let mut o = ScopedProviderObserver::new();
        o.feed(start().as_bytes()).unwrap();
        o.feed(completed()).unwrap();
        assert_eq!(o.finish(), o.finish());
        assert_eq!(o.feed(b""), Err(ReceiptError::AlreadyFinished));
        assert_eq!(o.snapshot().completion, Completion::Invalid);
    }
    #[test]
    fn missing_completion_or_thread_start_does_not_invent_evidence() {
        let mut o = ScopedProviderObserver::new();
        assert_eq!(o.finish().session_id, None);
        let mut o = ScopedProviderObserver::new();
        o.feed(start().as_bytes()).unwrap();
        assert_eq!(o.finish().completion, Completion::Running);
        assert_eq!(o.snapshot().prompt_received, PromptReceipt::Unknown);
    }
}
