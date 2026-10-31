import { createRoot } from 'react-dom/client';
import { ChatScreen } from './screen';
import './design-a.css';
import './screen.css';
// S2.6b: the coach keeps /api/trial-chat; any other bot is named in the address (?bot=<id>).
const bot = new URLSearchParams(location.search).get('bot');
const endpoint = bot && /^[0-9a-f]{12}$/.test(bot) && bot !== '92e6640f5c55' ? `/api/trial-chat/b/${bot}` : '/api/trial-chat';
createRoot(document.getElementById('root')!).render(<ChatScreen endpoint={endpoint} />);
