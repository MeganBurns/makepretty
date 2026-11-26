// Entry point. The static shell in index.html renders without JavaScript; CodeMirror mounts into
// #editor in step 1. Keep this free of DOM HTML sinks (Trusted Types is enforced in production).

// Marks that the bundle ran under the production security policy (checked by e2e and smoke tests).
document.documentElement.dataset.app = 'ready';
