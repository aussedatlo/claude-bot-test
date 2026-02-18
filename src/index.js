#!/usr/bin/env node
'use strict';

const { createProgram } = require('./cli/program');

const program = createProgram();

// If no sub-command given, default to `start`
const args = process.argv.slice(2);
const knownCommands = ['start', 'help', '-h', '--help', '-V', '--version'];

if (args.length === 0 || !knownCommands.some(cmd => args[0] === cmd)) {
  // Prepend 'start' so bare `arb` works like `arb start`
  process.argv.splice(2, 0, 'start');
}

program.parseAsync(process.argv).catch((err) => {
  console.error(err.message);
  process.exit(1);
});
