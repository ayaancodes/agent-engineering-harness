#!/usr/bin/env node
import path from 'node:path';
import * as harness from '../lib/harness.mjs';

const [command, directory, ...argumentsList] = process.argv.slice(2);
const usage = 'agent-harness <init|inspect|status|handoff|check|review|decide|note|receipt> TASK_DIR [--key value] [--execute]';
const commandOptions = {
  init: ['task', 'profile'], inspect: [], status: [], handoff: [], receipt: [],
  check: ['approve', 'execute'], review: ['file'],
  decide: ['operator', 'approve', 'verdict', 'run', 'review'], note: ['operator', 'message'],
};

try {
  if (command === 'help' || command === '--help' || !command) {
    console.log(usage);
    process.exit(0);
  }
  if (!directory || !Object.hasOwn(commandOptions, command)) throw new Error(usage);
  const options = {};
  for (let index = 0; index < argumentsList.length; index++) {
    const key = argumentsList[index].slice(2);
    const valid = argumentsList[index].startsWith('--') && commandOptions[command].includes(key);
    if (!valid || Object.hasOwn(options, key)) throw new Error('unknown/duplicate option');
    if (key === 'execute') options[key] = true;
    else {
      const value = argumentsList[++index];
      if (!value || value.startsWith('--')) throw new Error('missing option value');
      options[key] = value;
    }
  }
  const root = path.resolve(directory);
  let result;
  switch (command) {
    case 'init':
      result = harness.init(root, harness.readJSON(options.task), harness.readJSON(options.profile));
      break;
    case 'inspect': result = harness.snapshot(root); break;
    case 'status': result = harness.status(root); break;
    case 'receipt': result = harness.receipt(root); break;
    case 'handoff': result = harness.handoff(root); break;
    case 'check': result = await harness.check(root, options.approve, options.execute); break;
    case 'review': result = await harness.recordReview(root, harness.readJSON(options.file)); break;
    case 'decide':
      result = await harness.decide(root, options.operator, options.approve, options.verdict, options.run, options.review);
      break;
    case 'note': result = await harness.note(root, options.operator, options.message); break;
  }
  console.log(JSON.stringify(result, null, 2));
  if (command === 'check' && !result.passed) process.exitCode = 1;
} catch (error) {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
}
