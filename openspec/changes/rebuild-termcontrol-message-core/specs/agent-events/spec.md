# Spec Delta

## Purpose

How a terminal agent tells the conversation record what really happened to each message and turn — received, working, waiting, finished, crashed — from the agent's own hooks, so nothing is guessed from screen or log text.

## ADDED Requirements

### Requirement: Every delivered message carries its id
A message delivered into a terminal agent SHALL carry its record entry id in a short marker the agent's hooks can read. The marker SHALL be the only addition to the text and SHALL NOT include instruction blocks.

#### Scenario: Picture message delivered
- **WHEN** Noam sends a text with a picture to a terminal agent
- **THEN** the agent input carries the text, the picture reference and one id marker
- **AND** no "Mark each item…" or "(Answer in this conversation…)" block is added

### Requirement: Received is reported by the agent itself
The record SHALL mark a message received only when the agent's own prompt-submit hook reports that exact id. A successful send, a terminal write, or the text appearing on screen or in a log SHALL NOT count as received.

#### Scenario: Agent picks up the message
- **WHEN** the agent's prompt-submit hook sees the id marker
- **THEN** a received entry for that id is added and Noam's message shows a received tick

#### Scenario: Message typed but never submitted
- **WHEN** a message sits in the agent's input box and no hook reports it
- **THEN** it shows "delivered, not yet received" and is never marked read

### Requirement: Turn state comes from turn hooks
Working, waiting-for-answer, finished and stopped SHALL be added from the agent's tool, prompt, notification and stop hooks for the turn that carries the message id. A finished turn with open planned steps SHALL be "turn ended, work not done", not finished.

#### Scenario: Turn ends with steps left
- **WHEN** the stop hook fires while 3 of 7 planned steps are open
- **THEN** the record shows "paused, 4 of 7 steps done", and the task is not finished

### Requirement: Progress steps are reported without a bot turn
Each step an agent starts or finishes SHALL be added as a progress entry that screens show live. Progress entries SHALL NOT wake a bot.

#### Scenario: Long helper run
- **WHEN** a helper works for 40 minutes through 6 steps
- **THEN** Noam sees each step as it happens and no bot turn is spent

### Requirement: Crashes come from the process, not silence
"Crashed" SHALL be recorded only when the agent's process has ended without a stop event. Silence alone SHALL be recorded as "quiet for N minutes", and a running tool is never quiet.

#### Scenario: Long build
- **WHEN** an agent runs a 20-minute build tool with no other events
- **THEN** it shows "working: running a tool", not quiet or crashed

### Requirement: Hooks never block an agent
A hook SHALL only append its report to the local outbox and exit; it SHALL NOT wait on the network, the record or any other process, and its failure SHALL NOT stop or slow the agent's turn.

#### Scenario: Service down during a turn
- **WHEN** the record service is unreachable while an agent works
- **THEN** the agent's turn continues normally and its reports arrive later from the outbox

### Requirement: Reporting health is visible
An agent whose hooks stop reporting while its process is alive SHALL be shown as "reporting broken", and its state SHALL be "unknown" — never inferred as busy, idle or crashed.

#### Scenario: Hook removed by an update
- **WHEN** an agent's hook configuration is lost after an update
- **THEN** within one refresh the agent shows "reporting broken" and a guard notice is recorded once

### Requirement: Agents without hooks show unknown
Agents that cannot report (plain shells, providers without hooks) SHALL show their message delivery as "sent, receipt unknown" and their state as "unknown".

#### Scenario: Plain shell
- **WHEN** a message is sent to a plain shell terminal
- **THEN** it shows "sent, receipt unknown" and no read tick

### Requirement: A delivered task is shown in plain words and working needs proof
The task an agent receives SHALL be shown to the owner in plain words, never as a file path or instruction file. An agent SHALL be shown as working only after its first event for that task; with no first event within 2 minutes it SHALL show "not started yet" with the reason and a Stop.

#### Scenario: Helper never starts
- **WHEN** a helper is started and sends no event for 2 minutes
- **THEN** its card says "not started yet" with the likely reason and shows Stop, and never "Working on it"

#### Scenario: Task text
- **WHEN** a helper card is opened
- **THEN** it shows the task in plain words, not "Read <file> and carry out the instructions"
