# Spec Delta

## Purpose

Every screen in TermFleet and TermControl draws from the conversation record and nothing else, keeping today's Grok Bot look while removing noise, guesses and disagreement between screens.

## ADDED Requirements

### Requirement: One chat screen for bots and terminals
Bot chats and terminal agent chats SHALL be drawn by one chat screen. Bot-only parts (questions, routines) and terminal-only parts appear when the record has them.

#### Scenario: Same message, two kinds of chat
- **WHEN** a picture message is shown in a bot chat and in a terminal chat
- **THEN** both show the same preview, ticks and layout

### Requirement: Display follows the stamped kind
The screen SHALL decide how to show each entry from its stamped kind only: owner messages, bot answers and questions in the reading flow; hand-offs, progress, delivery events and guard notices folded into one quiet line with Details holding the full original text.

#### Scenario: Agent-to-agent report
- **WHEN** a long report from another agent arrives
- **THEN** it shows as one line "Report from <agent>" with Details, never as a wall of text

### Requirement: Delivery is shown as ticks from events
A message SHALL show sent, received and read only from delivery and agent events for its id, as small ticks inside the message, once. Unknown receipt SHALL show as unknown.

#### Scenario: Message read by the agent
- **WHEN** the agent's hook reports received for the message id
- **THEN** the tick changes once, and no "waiting for the agent to read it" line is shown

### Requirement: Attachments show as previews
Pictures SHALL show as previews and files as named chips, each with its own receipt tick; file paths SHALL NOT be shown as message text.

#### Scenario: Picture message
- **WHEN** Noam sends a picture with text
- **THEN** the chat shows the picture preview and the text, without a file path

### Requirement: Live progress without bot turns
A helper's progress entries SHALL show live as one updating line ("step 3 of 7: …", estimate, quiet time), with a slip notice once when it passes its estimate.

#### Scenario: Helper passes its estimate
- **WHEN** a 20-minute task reaches 25 minutes
- **THEN** one plain notice shows the new estimate and the reason

### Requirement: Every screen is a view of the record
The request list, question cards, sidebar, health screen, desktop map cards and Quest SHALL read only the record and its derived states. Desktop cards SHALL show Goal/Task from the latest task or progress entry, or "not reported", never a guess.

#### Scenario: Phone and desktop agree
- **WHEN** a terminal's task changes
- **THEN** the phone list and the desktop map card show the same task text

### Requirement: Keep the Grok Bot look
The visual style (layout, colors, type, motion) SHALL stay as today except where Noam approves a change. Approved targeted changes: use the full width (no dead space), no squeezed text, one calm header line with secondary items in a menu, no empty rows in lists.

#### Scenario: Wide desktop window
- **WHEN** the chat is open on a wide screen
- **THEN** messages use the available width and no label is squeezed into a narrow column

### Requirement: New screens ship beside the old ones
The new screens SHALL be served at a second link using the live record; the old screens stay until the real-use scorecard shows fewer problems and Noam approves the switch.

#### Scenario: Switching back
- **WHEN** Noam opens the old link during the trial
- **THEN** the old app still works

### Requirement: Stop is on every chat whenever something runs
Every chat, for bots and terminal agents, SHALL show a Stop control whenever the record shows a running turn, helper or starting item for it. Stop SHALL end the turn and its helpers at once and add a stopped entry.

#### Scenario: Terminal agent working
- **WHEN** Noam opens a terminal agent chat while the agent is working
- **THEN** a Stop control is visible and pressing it halts the agent's turn at once

#### Scenario: Bot state misread today
- **GIVEN** a bot is running a helper while its own turn has ended
- **WHEN** Noam opens the bot chat
- **THEN** Stop is visible because the record shows the helper running
