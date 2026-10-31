import { createRoot } from 'react-dom/client';
import { ChatScreen } from './screen';
import './design-a.css';
import './screen.css';
createRoot(document.getElementById('root')!).render(<ChatScreen endpoint="/api/trial-chat" />);
