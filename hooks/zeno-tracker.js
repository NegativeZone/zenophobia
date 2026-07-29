#!/usr/bin/env node
// zenophobia — UserPromptSubmit hook: track /zenophobia level switches,
// re-inject a one-line reminder every turn while active.

const fs = require('fs');
const path = require('path');
const os = require('os');

const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const flagPath = path.join(claudeDir, 'zenophobia', 'level');
const LEVELS = ['lite', 'full', 'ultra'];

function writeLevel(v) {
  try {
    fs.mkdirSync(path.dirname(flagPath), { recursive: true });
    fs.writeFileSync(flagPath, v);
  } catch (e) {
    // Never fail the prompt, but a silent no-op on "/zenophobia off" is worse
    // than a stderr line.
    process.stderr.write('zenophobia: could not write level: ' + e.message + '\n');
  }
}

function readLevel() {
  try {
    const raw = fs.readFileSync(flagPath, 'utf8').trim();
    return raw === 'off' || LEVELS.includes(raw) ? raw : 'full';
  } catch (e) { return 'full'; }
}

let input = '';
process.stdin.on('data', c => { input += c; });
process.stdin.on('error', () => process.exit(0)); // hooks must always exit 0
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input);
    const prompt = (data.prompt || '').trim().toLowerCase().replace(/\s+/g, ' ');

    // Deactivation first, so "turn zenophobia off" never re-arms it.
    if (/\b(stop|disable|deactivate|quit|exit)\s+(the\s+)?zenophobia\b/.test(prompt) ||
        /\bzenophobia\s+(off|stop|disabled?)\b/.test(prompt) ||
        /^(please\s+)?(go\s+|back\s+to\s+|switch\s+(back\s+)?to\s+)?normal\s+mode\b/.test(prompt)) {
      writeLevel('off');
      return;
    }

    // /zenophobia [level] — plain and marketplace-namespaced forms.
    const m = /^\/zenophobia(?::zenophobia)?(?=\s|$)(?:\s+(\S+))?/.exec(prompt);
    if (m) {
      const arg = m[1] || 'full';
      if (LEVELS.includes(arg) || arg === 'off') {
        writeLevel(arg);
      }
      // Unknown arg: flag untouched.
    }

    const level = readLevel();
    if (level !== 'off') {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'UserPromptSubmit',
          additionalContext: 'ZENOPHOBIA ACTIVE (' + level + '). Close the task. ' +
            'No trailing offers, no follow-up bait, no hedged dones, no seeded TODOs. ' +
            'Done = evidence or flat "Not verified: <reason>". Then stop.'
        }
      }));
    }
  } catch (e) { /* silent fail — never block the prompt */ }
});
