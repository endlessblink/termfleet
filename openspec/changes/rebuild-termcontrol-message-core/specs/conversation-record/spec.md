# Spec Delta

## Purpose

The single source of truth for everything that happens in a TermControl conversation: who said what, what was handed to whom, what each agent reported, and what is still open. Every screen, bot and agent reads it; one writer changes it.

## ADDED Requirements

### Requirement: One record per conversation
The system SHALL keep exactly one append-only record per conversation (a bot chat, a terminal agent chat, or a group). Entries are only added, never edited or deleted in place; a later entry may supersede an earlier one by referencing its id.

#### Scenario: A correction does not rewrite history
- **WHEN** an answered question is later dismissed
- **THEN** a new entry "dismissed" referencing the question id is added
- **AND** the original question and answer entries remain unchanged

#### Scenario: Two screens never disagree
- **GIVEN** the phone chat and the desktop map card show the same conversation
- **WHEN** a helper reports "finished" for a task
- **THEN** both screens show the same state, because both read the same record

### Requirement: One writer
The system SHALL accept new entries only through one writer. Bots, hooks, CLIs and screens SHALL submit entries to the writer and never write record files directly.

#### Scenario: A CLI adds a request
- **WHEN** a TermFleet command records one of Noam's requests
- **THEN** it submits the entry to the writer
- **AND** no other file holding requests is written

#### Scenario: A direct file write is refused
- **WHEN** any part attempts to write a record file without the writer
- **THEN** the write does not become part of the record and a guard entry reports the attempt once

### Requirement: Every entry has a stable identity
Each entry SHALL carry: entry id, conversation id, sender identity, recipient identity (if any), created time, kind, and the id of the entry it relates to (if any). Retries SHALL carry an attempt id and SHALL NOT create a new logical entry.

#### Scenario: A retried send is not a second message
- **WHEN** a message delivery is attempted twice
- **THEN** the record holds one message entry with two attempt ids

#### Scenario: Duplicate submission is harmless
- **WHEN** the same event (same source and event id) is submitted twice
- **THEN** the record contains it once

### Requirement: Kind is stamped when written
Each entry SHALL have one kind set by the writer from its sender and path: owner message, bot answer, agent hand-off, helper result, progress, question, answer to question, approval, request, proof, delivery event, guard notice, or legacy-unknown. Screens SHALL NOT infer kind from text.

#### Scenario: A hand-off is not shown as Noam's message
- **WHEN** a bot hands a task to a terminal agent
- **THEN** the entry kind is "agent hand-off", attributed to the bot, never "owner message"

#### Scenario: Old items keep an honest kind
- **WHEN** old history is imported and an item's kind cannot be determined from its source
- **THEN** it is stored as "legacy-unknown" and shown plainly, never reclassified by guessing

### Requirement: Noam's own words are kept verbatim and verified
Owner message entries SHALL store Noam's exact text and attachments as received, with their verification status. Text produced by any agent SHALL never become an owner message or an approval.

#### Scenario: Agent text claiming approval
- **WHEN** an agent's text says "Noam approved this"
- **THEN** no approval entry is created and the text stays attributed to the agent

### Requirement: Every open item has a visible state and reason
Every message, request, task, question and hand-off SHALL have a current state derived from its entries: waiting (with position and reason), delivered, received, working, waiting-for-answer, finished-claimed, finished-proven, failed (with reason), dismissed, or closed. No item may exist without a state visible to Noam.

#### Scenario: A queued routine is visible
- **GIVEN** a bot is busy
- **WHEN** a scheduled routine arrives
- **THEN** it shows "waiting, 2nd in line, because the bot is answering your earlier message"

#### Scenario: The same item cannot wait twice
- **WHEN** an identical routine for the same scheduled time is submitted again
- **THEN** the record keeps one waiting item

### Requirement: "Finished" needs a proof entry
A task SHALL move to finished-proven only when a proof entry (test run, screenshot, or link) is linked to it, is newer than the work it proves, and, for links, opens from where Noam will use it. Otherwise it stays finished-claimed.

#### Scenario: Claim without proof
- **WHEN** a helper reports finished without a proof entry
- **THEN** the task shows "claimed, not proven" and the request it serves stays open

### Requirement: Approved versions are locked
An approval entry SHALL lock the exact version it approves. A later change to that version SHALL be refused until Noam approves the change.

#### Scenario: Overwriting approved work
- **WHEN** an agent submits a change to an approved version
- **THEN** the change is refused with the approval it conflicts with, and a question entry asks Noam

### Requirement: Attachments are entries with their own receipt
Each picture or file SHALL be stored once in a location every agent can reach and recorded as an attachment entry linked to its message, with its own received state per recipient.

#### Scenario: Text arrives, picture does not
- **WHEN** the agent confirms the text but not the picture
- **THEN** the message shows text received and picture not yet received, separately

### Requirement: Reports survive a writer outage
Reports submitted while the writer is unavailable SHALL be kept in a local outbox and delivered once, in order, when it returns. Nothing is dropped.

#### Scenario: Service restarts while a helper finishes
- **WHEN** a helper reports finished while the service is restarting
- **THEN** the report is in the record within seconds of the service returning, exactly once

### Requirement: Old history is imported once, read-only
On switch-over, existing chats, requests, owner words, questions and helper records SHALL be imported once into the record with a backup of the originals. Imported items keep their original times and are marked as imported.

#### Scenario: Import keeps open requests open
- **GIVEN** 39 open requests in the old request list
- **WHEN** history is imported
- **THEN** the record shows the same 39 open, with the same exact words

### Requirement: Views read only the record
Every screen (phone chats, request list, question cards, desktop map cards, sidebar, Quest) SHALL draw only from the record and its derived states, never from separate files or screen text.

#### Scenario: A terminal card's task line
- **WHEN** the desktop card for a terminal shows its task
- **THEN** the text comes from the latest task or progress entry for that terminal, or reads "not reported", never a guess
