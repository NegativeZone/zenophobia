#!/usr/bin/env node
// zenophobia — self-check for the stop gate. Run: node tests/check.js

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const STOP = path.join(__dirname, '..', 'hooks', 'zeno-stop.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-test-'));
// Markers persist in os.tmpdir() across runs — unique session ids keep reruns clean.
const RUN = process.pid + '-' + Date.now() + '-';

function transcript(name, finalText) {
  const p = path.join(tmp, name + '.jsonl');
  const lines = [
    JSON.stringify({ type: 'user', message: { content: 'fix the bug' } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: finalText }] } }),
  ];
  fs.writeFileSync(p, lines.join('\n') + '\n');
  return p;
}

function runStop(stdinObj, configDir) {
  return execFileSync(process.execPath, [STOP], {
    input: JSON.stringify(stdinObj),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_CONFIG_DIR: configDir || tmp },
  });
}

let n = 0;
function check(desc, fn) { fn(); n++; console.log('ok ' + n + ' — ' + desc); }

check('trailing offer blocks at default (full) level', () => {
  const out = runStop({
    session_id: RUN + 's1', prompt_id: 'p1',
    transcript_path: transcript('offer', 'Fixed the bug. Want me to also add tests?'),
  });
  const o = JSON.parse(out);
  assert.strictEqual(o.decision, 'block');
  assert.ok(/trailing-offer/.test(o.reason), 'reason names the species');
});

check('same turn never blocks twice (marker guard)', () => {
  const out = runStop({
    session_id: RUN + 's1', prompt_id: 'p1',
    transcript_path: transcript('offer2', 'Fixed. Want me to also add tests?'),
  });
  assert.strictEqual(out, '');
});

check('clean closed message allows', () => {
  const out = runStop({
    session_id: RUN + 's2', prompt_id: 'p1',
    transcript_path: transcript('clean', 'Fixed the off-by-one in auth.js. npm test: 42 passing, exit 0.'),
  });
  assert.strictEqual(out, '');
});

check('stop_hook_active allows even with an offer', () => {
  const out = runStop({
    session_id: RUN + 's3', prompt_id: 'p1', stop_hook_active: true,
    transcript_path: transcript('active', 'Done. Want me to also update docs?'),
  });
  assert.strictEqual(out, '');
});

function setLevel(dir, level) {
  fs.mkdirSync(path.join(dir, 'zenophobia'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'zenophobia', 'level'), level);
}

check('lite level never blocks', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'lite-'));
  setLevel(dir, 'lite');
  const out = runStop({
    session_id: RUN + 's4', prompt_id: 'p1',
    transcript_path: transcript('lite', 'Done. Want me to also add tests?'),
  }, dir);
  assert.strictEqual(out, '');
});

check('offer inside a code block is ignored', () => {
  const out = runStop({
    session_id: RUN + 's5', prompt_id: 'p1',
    transcript_path: transcript('fence', 'Removed the banned string from the prompt:\n```\nWant me to also add tests?\n```\nDone, exit 0.'),
  });
  assert.strictEqual(out, '');
});

check('hedged done blocks', () => {
  const out = runStop({
    session_id: RUN + 's6', prompt_id: 'p1',
    transcript_path: transcript('hedge', 'Refactored the handler. This should work, but you may want to verify.'),
  });
  assert.strictEqual(JSON.parse(out).decision, 'block');
});

check('ultra bans next steps, full does not', () => {
  const t = transcript('nextsteps', 'Migration written. Next steps: run it in staging.');
  const full = runStop({ session_id: RUN + 's7', prompt_id: 'p1', transcript_path: t });
  assert.strictEqual(full, '');
  const dir = fs.mkdtempSync(path.join(tmp, 'ultra-'));
  setLevel(dir, 'ultra');
  const ultra = runStop({ session_id: RUN + 's8', prompt_id: 'p1', transcript_path: t }, dir);
  assert.strictEqual(JSON.parse(ultra).decision, 'block');
});

check('missing transcript_path allows (defensive)', () => {
  const out = runStop({ session_id: RUN + 's9', prompt_id: 'p1' });
  assert.strictEqual(out, '');
});

check('last_assistant_message used directly, no transcript needed', () => {
  const out = runStop({
    session_id: RUN + 's10', prompt_id: 'p1',
    last_assistant_message: 'Fixed. Want me to also add tests?',
  });
  assert.strictEqual(JSON.parse(out).decision, 'block');
});

check('last_assistant_message wins over transcript', () => {
  const out = runStop({
    session_id: RUN + 's11', prompt_id: 'p1',
    last_assistant_message: 'Fixed the parser. Tests: 12 passing, exit 0.',
    transcript_path: transcript('stale', 'Done. Want me to also add tests?'),
  });
  assert.strictEqual(out, '');
});

check('gate stays armed across turns with real payload shape (stop_hook_active, no prompt_id)', () => {
  const sid = RUN + 's12';
  const t1 = runStop({ session_id: sid, stop_hook_active: false,
    last_assistant_message: 'Fixed. Want me to also add tests?' });
  assert.strictEqual(JSON.parse(t1).decision, 'block');
  const t2 = runStop({ session_id: sid, stop_hook_active: false,
    last_assistant_message: 'Refactored. Want me to also update docs?' });
  assert.strictEqual(JSON.parse(t2).decision, 'block', 'second turn must still block');
});

check('factual "anything else" statement allows, question blocks', () => {
  const ok = runStop({ session_id: RUN + 's13', prompt_id: 'p1',
    last_assistant_message: 'Renamed the helper. I did not change anything else. Tests: 12 passing, exit 0.' });
  assert.strictEqual(ok, '');
  const bad = runStop({ session_id: RUN + 's14', prompt_id: 'p1',
    last_assistant_message: 'Renamed the helper. Anything else you need?' });
  assert.strictEqual(JSON.parse(bad).decision, 'block');
});

check('unclosed trailing code fence is stripped too', () => {
  const out = runStop({ session_id: RUN + 's15', prompt_id: 'p1',
    last_assistant_message: 'Removed this line from the prompt:\n```\nWant me to also add tests?' });
  assert.strictEqual(out, '');
});

check('session_id with path separator cannot re-block the same turn', () => {
  const sid = 'evil/x-' + RUN;
  const t1 = runStop({ session_id: sid, prompt_id: 'p1',
    last_assistant_message: 'Fixed. Want me to also add tests?' });
  assert.strictEqual(JSON.parse(t1).decision, 'block');
  const t2 = runStop({ session_id: sid, prompt_id: 'p1',
    last_assistant_message: 'Fixed. Want me to also add tests?' });
  assert.strictEqual(t2, '', 'must not block the same turn twice');
});

check('unpersistable marker fails open instead of blocking forever', () => {
  const out = execFileSync(process.execPath, [STOP], {
    input: JSON.stringify({ session_id: RUN + 's17', prompt_id: 'p1',
      last_assistant_message: 'Fixed. Want me to also add tests?' }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_CONFIG_DIR: tmp, TMPDIR: '/nonexistent-zeno-tmp' },
  });
  assert.strictEqual(out, '', 'a block that cannot be remembered would loop forever');
});

console.log('all ' + n + ' checks pass');
