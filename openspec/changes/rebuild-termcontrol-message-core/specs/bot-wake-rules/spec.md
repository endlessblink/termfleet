# Spec Delta

## Purpose

Decides, from an editable list, which record events give a bot a turn (costing tokens) and which are only shown to Noam, so bots react to real events and never to timers or reminders.

## ADDED Requirements

### Requirement: Wake rules are an editable list
Which events wake a bot SHALL be defined by a list of rules read at runtime, each with an event kind, a condition and an action (wake, show, card for Noam). Adding, changing or removing a rule SHALL NOT require a code change and SHALL NOT affect other rules. Each change SHALL be recorded with who made it and when.

#### Scenario: Removing a rule
- **WHEN** the "quiet too long" rule is removed from the list
- **THEN** quiet helpers are still shown to Noam but no longer wake the bot, and all other rules behave as before

### Requirement: Unlisted events wake nobody
An event with no matching rule SHALL be shown to Noam and SHALL NOT wake any bot.

#### Scenario: New event type
- **WHEN** a new kind of event appears that no rule covers
- **THEN** it is visible in the conversation and no bot turn is spent

### Requirement: The default rules match Noam's decisions
The initial list SHALL contain the 15 cases of decision D5, with: helper progress shown without waking; wrong-direction review at each milestone and at least every 30 minutes of continuous work; no hourly reminders.

#### Scenario: Helper finished with result
- **WHEN** a helper's finished entry with a proof is added
- **THEN** its bot wakes once and reports the result to Noam

#### Scenario: Helper finished twice
- **WHEN** the same finished event is submitted again after a restart
- **THEN** the bot does not wake a second time

#### Scenario: Unfinished requests
- **WHEN** a bot is idle with open requests
- **THEN** the requests show in Noam's list and the bot is not woken by a reminder

### Requirement: Every wake is attributable
Each bot turn SHALL record which rule and which event woke it.

#### Scenario: Unexpected bot turn
- **WHEN** Noam asks why a bot spoke
- **THEN** the turn shows the rule and event that woke it

### Requirement: A turn starts within 30 seconds or shows why
After a wake, the bot's turn SHALL start within 30 seconds, or the waiting item SHALL show why it is waiting.

#### Scenario: Bot busy
- **WHEN** Noam writes while the bot is in another turn
- **THEN** his message shows "waiting, the bot is finishing its current answer"

### Requirement: Stop halts at once
Noam's Stop SHALL end the bot's current turn and its helpers' work immediately, regardless of any rule.

#### Scenario: Stop during a turn
- **WHEN** Noam presses Stop while a bot is working
- **THEN** the turn ends at once and a stopped entry is recorded
