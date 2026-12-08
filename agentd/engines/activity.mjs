// One plain Hebrew line for what an engine is doing right now, built only from what the engine itself reported
// (a tool it started). Nothing here is guessed from screen text.
import { basename } from 'node:path';

const short = (text, max = 60) => {
  const one = String(text ?? '').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/** name: the tool's name as the engine reports it; input: its arguments. Returns a line, or null for tools not worth a line. */
export function activityLine(name, input = {}) {
  const tool = String(name || '');
  if (tool.startsWith('mcp__agentd__')) return null; // our own tools show up as their own rows
  const file = input.file_path || input.path || input.notebook_path;
  switch (tool) {
    case 'Bash': case 'commandExecution': case 'command_execution':
      return input.description ? short(input.description) : `מריץ פקודה: ${short(input.command, 48)}`;
    case 'Read': return `קורא את ${basename(String(file || 'קובץ'))}`;
    case 'Edit': case 'MultiEdit': case 'Write': case 'NotebookEdit': case 'fileChange': case 'file_change':
      return file ? `עורך את ${basename(String(file))}` : 'עורך קבצים';
    case 'Glob': case 'Grep': return 'מחפש בקבצים';
    case 'WebSearch': case 'webSearch': case 'web_search': return input.query ? `מחפש ברשת: ${short(input.query, 40)}` : 'מחפש ברשת';
    case 'WebFetch': return 'קורא דף אינטרנט';
    case 'Task': case 'Agent': return input.description ? `מעביר לעוזר: ${short(input.description, 40)}` : 'מעביר לעוזר';
    case 'TodoWrite': return null;
    default: return tool.startsWith('mcp__') ? `משתמש בכלי ${tool.split('__').slice(1).join(' ')}` : `משתמש בכלי ${tool}`;
  }
}
