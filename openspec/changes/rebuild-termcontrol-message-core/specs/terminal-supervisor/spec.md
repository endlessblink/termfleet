# Spec Delta

## Purpose

One owner for the lifetime of helper terminals and for how agents are launched, so terminals do not pile up, the PC is not overloaded, and agents start on the right model within the allowance.

## ADDED Requirements

### Requirement: One supervisor owns helper terminals
All helper terminals SHALL be started and closed through one supervisor, which records each start and close in the record.

#### Scenario: Helper finished
- **WHEN** a bot-started helper's result and proof are recorded
- **THEN** the supervisor closes that helper and records why

#### Scenario: Noam's own terminal
- **WHEN** a terminal Noam started is idle
- **THEN** it is closed only after he taps to close it

### Requirement: Limits protect the PC
The supervisor SHALL cap the number of live helpers and SHALL refuse new helpers while the PC is under memory pressure, showing the reason.

#### Scenario: Memory pressure
- **WHEN** a bot asks for a helper while memory pressure is high
- **THEN** the start is refused, the bot is told why, and Noam sees one notice

### Requirement: One task, one helper
The supervisor SHALL refuse a second helper for the same task or the same folder while one is running.

#### Scenario: Duplicate start
- **WHEN** a bot asks for a helper on a task that already has one
- **THEN** the start is refused with "already running in <terminal>"

### Requirement: Launches follow an editable policy list
Which model a task uses and the allowance limits SHALL come from an editable list Noam approves. Every launch SHALL be checked against it and against usage readings with their read time.

#### Scenario: Weekly allowance near the limit
- **WHEN** fresh usage shows 90% of the weekly allowance used
- **THEN** new Claude launches follow the list's backup rule

### Requirement: Old usage readings never block
A usage reading older than its refresh window SHALL be shown as "not known since <time>". A window whose reset time has passed SHALL count as renewed. A stale reading SHALL NOT by itself block a launch or move a bot to backup.

#### Scenario: Reading from before the weekly reset
- **GIVEN** the last reading says the week was 100% used and its reset time has passed
- **WHEN** a Claude launch is requested
- **THEN** the week counts as renewed and the launch is allowed

### Requirement: Startup and routine prompts follow an editable list
Prompts a new agent shows (folder trust, hook trust, routine permissions) SHALL be answered from an editable list Noam approves, each answer recorded; prompts not on the list become a card.

#### Scenario: Known project folder
- **WHEN** a new helper in a registered project folder asks to trust the folder
- **THEN** it is answered per the list and the answer is recorded

### Requirement: Both providers are always available until a real limit is near
Claude and Codex SHALL both be available to every bot and agent at all times. A provider SHALL be held only when a fresh usage reading shows it near its limit, and then the owner SHALL be told at once with a one-tap choice to continue or move the work to the other provider. The owner SHALL be warned once when usage passes 80%.

#### Scenario: Claude usage passes 80%
- **WHEN** a fresh reading shows Claude at 81%
- **THEN** Noam gets one notice naming the biggest consumers, and Claude stays available

#### Scenario: Claude usage reaches 85%
- **WHEN** a fresh reading shows Claude at 85%
- **THEN** new Claude starts are held, Noam is told immediately, and one tap continues or moves the work to Codex

#### Scenario: No fresh reading
- **WHEN** the last reading is older than its refresh window
- **THEN** both providers stay available and the usage shows "not known since <time>"
