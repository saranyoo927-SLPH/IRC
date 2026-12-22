import { helpTopic } from './menu.js';

// Only keys in HELP_TOPICS are imported; the key never reaches import() unchecked.
export async function loadTopic(key) {
  if (!helpTopic(key)) return null;
  return (await import('./topics/' + key + '.js')).default;
}
