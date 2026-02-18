'use strict';

const { Command } = require('commander');
const { startCommand } = require('./commands/start');
const pkg = require('../../package.json');

function createProgram() {
  const program = new Command();

  program
    .name('arb')
    .description('Simulate arbitrage between Binance BTC price feed and Polymarket prediction markets')
    .version(pkg.version);

  // ── start ──────────────────────────────────────────────────────────────────
  program
    .command('start')
    .description('Start the arbitrage simulation (default command)')
    .option(
      '-s, --symbol <symbol>',
      'Binance trading pair symbol',
      'BTCUSDT',
    )
    .option(
      '-t, --threshold <pct>',
      'Min price change % to trigger a signal (e.g. 0.05 = 0.05%)',
      '0.05',
    )
    .option(
      '-w, --window <seconds>',
      'Rolling window in seconds to measure price change over',
      '10',
    )
    .option(
      '-c, --cooldown <seconds>',
      'Cooldown in seconds between consecutive signals',
      '15',
    )
    .option(
      '-o, --order-size <usd>',
      'Simulated order size in USD',
      '100',
    )
    .option(
      '-l, --log-level <level>',
      'Log level: debug | info | warn | error',
      'info',
    )
    .action(startCommand);

  // ── help augmentation ──────────────────────────────────────────────────────
  program.addHelpText('after', `
Examples:
  # Run with defaults
  $ arb start

  # Lower threshold, larger orders, debug logging
  $ arb start --threshold 0.02 --order-size 500 --log-level debug
`);

  return program;
}

module.exports = { createProgram };
