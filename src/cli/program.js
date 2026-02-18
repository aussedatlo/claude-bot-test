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
      '-m, --market-id <conditionId>',
      'Polymarket market condition ID (skips simulation mode)',
    )
    .option(
      '--yes-token <tokenId>',
      'Polymarket YES token ID',
    )
    .option(
      '--no-token <tokenId>',
      'Polymarket NO token ID',
    )
    .option(
      '-l, --log-level <level>',
      'Log level: debug | info | warn | error',
      'info',
    )
    .option(
      '--no-auto-market',
      'Disable automatic Polymarket market discovery (forces simulation mode)',
    )
    .action(startCommand);

  // ── help augmentation ──────────────────────────────────────────────────────
  program.addHelpText('after', `
Examples:
  # Run with defaults (simulation mode, BTC, 0.05% threshold)
  $ arb start

  # Lower threshold, larger orders, debug logging
  $ arb start --threshold 0.02 --order-size 500 --log-level debug

  # Connect to a real Polymarket BTC market
  $ arb start \\
      --market-id 0x1234...abcd \\
      --yes-token 0xaaaa...1111 \\
      --no-token  0xbbbb...2222

  # Use environment variables for Polymarket IDs
  $ POLYMARKET_MARKET_ID=0x... POLYMARKET_YES_TOKEN=0x... arb start

  # Auto-discover the live BTC 5-min market from Polymarket (default behaviour)
  $ arb start

  # Skip discovery and run fully in simulation mode
  $ arb start --no-auto-market
`);

  return program;
}

module.exports = { createProgram };
