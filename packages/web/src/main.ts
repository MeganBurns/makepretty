// Entry point. The static shell in index.html renders without JavaScript; CodeMirror mounts into
// #editor here. Keep this free of DOM HTML sinks (Trusted Types is enforced in production).
import { mountEditor } from './editor/index.js';

const container = document.getElementById('editor');
if (container) {
  mountEditor(container, '', 'editor-help');
}

// Marks that the bundle ran under the production security policy (checked by e2e and smoke tests).
document.documentElement.dataset.app = 'ready';
