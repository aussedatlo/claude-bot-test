#!/usr/bin/env node

import { createProgram } from './cli/program';

const program = createProgram();

const args          = process.argv.slice(2);
const knownCommands = ['start', 'help', '-h', '--help', '-V', '--version'];

if (args.length === 0 || !knownCommands.some(cmd => args[0] === cmd)) {
  process.argv.splice(2, 0, 'start');
}

program.parseAsync(process.argv).catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
