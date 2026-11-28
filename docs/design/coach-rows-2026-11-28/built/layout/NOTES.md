# Layout direction choice (R-36163, E-26): what the pictures show

New row in general settings, "כיוון התצוגה", with two options: "לפי השפה" (default, what ships today) and "משמאל לימין".

**Picking "משמאל לימין"** lays the whole interface out left to right while the labels stay Hebrew:
- the page and the top bar
- the chat column
- the bot menu and general settings
- the reminder block
- the work panel
- swipe and arrow-key direction

Text still reads in its own language. A Hebrew report stays right-aligned inside its block, and an English one stays left-aligned.

**"לפי השפה" is unchanged.** Hebrew lays out right to left, exactly as today.

## The physical left/right rules (the 43 the manager named)

The style file has about 47 left/right rules.

- Almost all were written when the app was left-to-right only. In "משמאל לימין" they land where they did before the Hebrew switch.
- The ones that mirror for Hebrew are keyed on the page's direction (`:dir(rtl)`), so they switch off in "משמאל לימין": the bots list title, the work panel border, and the busy line.
- The rest are centred or symmetric: toasts, sheets, the swipe overlay.

The pictures turned up three spots that ignored the choice. All three are fixed, and a test covers them:
1. The chat column kept right-to-left, so the bot's reports sat on the right. Now it follows the choice.
2. The work panel kept right-to-left. Now it follows the choice.
3. The top status line under "TermControl" cut a Hebrew sentence from the wrong end. It now reads in its own language.

## Not changed, open to Noam

The "עבד • 1 צעדים ›" line keeps its arrow pointing right in both layouts. That matches how it looks today.

## Pictures

- File names: `auto-*` is "לפי השפה" and `ltr-*` is "משמאל לימין". `phone` is 375 px and `desktop` is 1440 px.
- Each set covers the bots list, an open chat with a Hebrew report and the reminder block, the bot menu and general settings.
- `side-by-side-phone.png` and `side-by-side-desktop-chat.png` show the two layouts next to each other.
