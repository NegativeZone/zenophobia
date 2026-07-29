#!/usr/bin/env node
// zenophobia — SessionStart hook: emit ruleset at active level.

const fs = require('fs');
const path = require('path');
const os = require('os');

const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const flagPath = path.join(claudeDir, 'zenophobia', 'level');
const LEVELS = ['lite', 'full', 'ultra'];

let level = 'full';
try {
  const raw = fs.readFileSync(flagPath, 'utf8').trim();
  if (raw === 'off') process.exit(0);
  if (LEVELS.includes(raw)) level = raw;
} catch (e) { /* no flag file — default full */ }

let rules;
try {
  rules = fs.readFileSync(path.join(__dirname, 'zeno-rules.md'), 'utf8');
} catch (e) {
  // Minimum viable ruleset if zeno-rules.md is missing.
  rules = 'Close the task. No trailing offers ("Want me to also...?"), no hedged dones ' +
    '("should work, you may want to verify" — verify or state "Not verified: <reason>"), ' +
    'no seeded TODOs, no follow-up bait. 100% of the task or explicit "Skipped Y: <reason>". ' +
    'Final message: what changed, evidence, then stop.';
}

process.stdout.write('ZENOPHOBIA ACTIVE — level: ' + level + '\n\n' + rules);
