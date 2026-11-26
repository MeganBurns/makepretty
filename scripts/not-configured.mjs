// Placeholder for npm scripts whose tooling hasn't been set up yet. Exits 0 so `npm run verify` and CI
// stay green; extra arguments (e.g. `-- --project=chromium`) are ignored.
// Usage: node scripts/not-configured.mjs <script-name> <where it arrives>
const [name = 'script', when = 'a later step'] = process.argv.slice(2);
console.log(`${name}: not yet configured (arrives in ${when}). Skipping.`);
