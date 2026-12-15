import type { FocusEvent, PointerEvent } from 'react';
import { Bot, ChevronLeft, Map, Plus, Terminal, X } from 'lucide-react';
import './NewCreationCards.css';

function BotScene() { return (<svg viewBox="0 0 205 111" aria-hidden="true"><path stroke="var(--border-default)" d="M22 86h161M22 28h161"/><path className="drawDim" d="M117 23h47a8 8 0 0 1 8 8v15a8 8 0 0 1-8 8h-1v7l-10-7h-36a8 8 0 0 1-8-8V31a8 8 0 0 1 8-8Z"/><path className="lines" d="M121 35h37m-37 7h26"/><g className="typing" fill="#aa8980" stroke="none"><circle cx="78" cy="73" r="2"/><circle cx="87" cy="73" r="2"/><circle cx="96" cy="73" r="2"/></g><g className="reply"><path className="draw pop" d="M76 60h59a8 8 0 0 1 8 8v15a8 8 0 0 1-8 8H87l-11 7v-7a8 8 0 0 1-8-8V68a8 8 0 0 1 8-8Z"/><path className="pop" d="M80 72h48m-48 7h29"/><g transform="translate(29 62) scale(1.25)" className="pop"><Bot width={24} height={24}/></g></g></svg>); }
function TerminalScene() { return (<svg viewBox="0 0 205 111" aria-hidden="true"><rect className="drawDim" x="32" y="23" width="141" height="70" rx="8"/><path className="lines" d="M33 39h139"/><g stroke="none" fill="#756b63"><circle cx="43" cy="31" r="1.5"/><circle cx="50" cy="31" r="1.5"/><circle cx="57" cy="31" r="1.5"/></g><g className="pop" transform="translate(45 50) scale(.73)"><Terminal width={24} height={24}/></g><text className="mono cmd" x="65" y="62">codex</text><path className="pop caret" d="M99 54v11"/><g className="reply"><circle cx="51" cy="78" r="2" fill="#a09d91" stroke="none"/><text className="mono" x="60" y="81">Agent ready</text></g></svg>); }

function replayScene(event: FocusEvent<HTMLButtonElement> | PointerEvent<HTMLButtonElement>) {
 const scene = event.currentTarget.querySelector('.tf-creation-scene');
 for (const animation of scene?.getAnimations?.({ subtree:true }) ?? []) {
  // Do not replace the pointer's target between mouse down, focus and click.
  if (animation.playState === 'finished') { animation.currentTime = 0; animation.play(); }
 }
}

export function NewCreationCards({ onNewBot, onNewTerminal }: { onNewBot: () => void; onNewTerminal: () => void }) {
 return <>
  <div className="tf-creation-cards">
   <button type="button" className="tf-creation-card" data-autofocus onClick={onNewBot}
    onPointerEnter={replayScene} onFocus={replayScene}>
    <span className="tf-creation-scene" aria-hidden="true"><BotScene/></span>
    <span className="tf-creation-copy"><Bot aria-hidden="true"/>
     <span><strong>בוט חדש בצ׳אט</strong><small>פותח שיחה בטאב בוטים</small></span><ChevronLeft aria-hidden="true"/>
    </span>
   </button>
   <button type="button" className="tf-creation-card" onClick={onNewTerminal}
    onPointerEnter={replayScene} onFocus={replayScene}>
    <span className="tf-creation-scene" aria-hidden="true"><TerminalScene/></span>
    <span className="tf-creation-copy"><Terminal aria-hidden="true"/>
     <span><strong>טרמינל חדש עם סוכן</strong><small>בוחרים סוכן ופרויקט</small></span><ChevronLeft aria-hidden="true"/>
    </span>
   </button>
  </div>
  <div className="tf-creation-foot"><Map aria-hidden="true"/><span><bdi>Shell</bdi> רגיל נפתח מהמפה, בלחיצה ימנית</span></div>
 </>;
}

export function NewCreationHeader({ onClose }: { onClose: () => void }) {
 return <header className="tf-creation-head">
  <span className="tf-creation-plus"><Plus aria-hidden="true"/></span>
  <h2 id="new-agent-title">יצירה חדשה</h2>
  <button type="button" aria-label="סגירה" onClick={onClose}><X aria-hidden="true"/></button>
 </header>;
}
