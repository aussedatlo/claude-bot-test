'use strict';

const chalk            = require('chalk');
const defaults         = require('../../config/defaults');
const { setLogLevel }  = require('../../utils/logger');
const { createLogger } = require('../../utils/logger');
const EventBus         = require('../../utils/EventBus');
const BinanceStream    = require('../../services/binance/BinanceStream');
const PriceAnalyzer    = require('../../services/binance/PriceAnalyzer');
const PolymarketStream = require('../../services/polymarket/PolymarketStream');
const OrderSimulator   = require('../../services/polymarket/OrderSimulator');
const ArbitrageEngine  = require('../../services/arbitrage/ArbitrageEngine');

const log = createLogger('CLI');

/**
 * Merge CLI options into the defaults config object.
 * @param {object} opts – Commander option values
 * @returns {object} merged config
 */
function buildConfig(opts) {
  const cfg = JSON.parse(JSON.stringify(defaults)); // deep clone

  if (opts.logLevel)    cfg.logLevel = opts.logLevel;
  if (opts.threshold)   cfg.arbitrage.thresholdPct = parseFloat(opts.threshold);
  if (opts.window)      cfg.arbitrage.windowMs      = parseInt(opts.window, 10) * 1000;
  if (opts.cooldown)    cfg.arbitrage.cooldownMs     = parseInt(opts.cooldown, 10) * 1000;
  if (opts.orderSize)   cfg.arbitrage.orderSizeUsd   = parseFloat(opts.orderSize);
  if (opts.symbol)      cfg.binance.symbol           = opts.symbol.toLowerCase();
  if (opts.marketId)    cfg.polymarket.marketConditionId = opts.marketId;
  if (opts.yesToken)    cfg.polymarket.yesTokenId    = opts.yesToken;
  if (opts.noToken)     cfg.polymarket.noTokenId     = opts.noToken;

  return cfg;
}

function printBanner(cfg) {
  console.log('');
  console.log(chalk.bold.cyan('  ╔══════════════════════════════════════════╗'));
  console.log(chalk.bold.cyan('  ║   Polymarket Arbitrage Simulator         ║'));
  console.log(chalk.bold.cyan('  ╚══════════════════════════════════════════╝'));
  console.log('');
  console.log(chalk.gray('  Config:'));
  console.log(chalk.gray(`    Symbol        : ${cfg.binance.symbol.toUpperCase()}`));
  console.log(chalk.gray(`    Threshold     : ${cfg.arbitrage.thresholdPct}%`));
  console.log(chalk.gray(`    Window        : ${cfg.arbitrage.windowMs / 1000}s`));
  console.log(chalk.gray(`    Cooldown      : ${cfg.arbitrage.cooldownMs / 1000}s`));
  console.log(chalk.gray(`    Order size    : $${cfg.arbitrage.orderSizeUsd}`));
  console.log(chalk.gray(`    Market        : ${cfg.polymarket.marketConditionId || 'SIMULATION'}`));
  console.log(chalk.gray(`    Log level     : ${cfg.logLevel}`));
  console.log('');
}

/**
 * Entry point for the `start` command.
 * Wires all services together and starts the event loop.
 *
 * @param {object} opts – parsed Commander options
 */
async function startCommand(opts) {
  const cfg = buildConfig(opts);

  setLogLevel(cfg.logLevel);
  printBanner(cfg);

  // ── Instantiate services ───────────────────────────────────────────────────
  const binanceStream    = new BinanceStream(cfg.binance);
  const priceAnalyzer    = new PriceAnalyzer(cfg.arbitrage);
  const polymarketStream = new PolymarketStream(cfg.polymarket);
  const arbitrageEngine  = new ArbitrageEngine(cfg.arbitrage);
  const orderSimulator   = new OrderSimulator(cfg.arbitrage);

  // ── Start services in dependency order ────────────────────────────────────
  orderSimulator.start();    // listens to arb:signal, polymarket:book
  arbitrageEngine.start();   // listens to price:change, polymarket:book
  priceAnalyzer.start();     // listens to price:tick, emits price:change
  polymarketStream.start();  // emits polymarket:book
  binanceStream.start();     // emits price:tick

  // ── Periodic portfolio summary ─────────────────────────────────────────────
  const summaryInterval = setInterval(() => {
    const p = orderSimulator.portfolio();
    if (p.total === 0) return;

    const sign = p.cumPnl >= 0 ? '+' : '';
    log.info(
      'portfolio',
      `Orders: ${p.total} total (${p.open} open, ${p.settled} settled) | ` +
      `Cum P&L: ${sign}$${p.cumPnl.toFixed(2)}`,
    );
  }, 30_000);

  // ── Forward arb signals to portfolio summary via debug log ─────────────────
  EventBus.on('order:placed', ({ id, side, amount, fillPrice }) => {
    // Already logged by OrderSimulator; here we could send alerts, etc.
  });

  // ── Graceful shutdown ──────────────────────────────────────────────────────
  const shutdown = (signal) => {
    console.log('');
    log.info('shutdown', `Received ${signal} – shutting down…`);
    clearInterval(summaryInterval);

    binanceStream.stop();
    polymarketStream.stop();
    priceAnalyzer.stop();
    arbitrageEngine.stop();
    orderSimulator.stop();

    const p = orderSimulator.portfolio();
    console.log('');
    console.log(chalk.bold('  ── Final Portfolio ──────────────────────────'));
    console.log(chalk.gray(`  Orders placed : ${p.total}`));
    console.log(chalk.gray(`  Open          : ${p.open}`));
    console.log(chalk.gray(`  Settled       : ${p.settled}`));
    const sign = p.cumPnl >= 0 ? chalk.green : chalk.red;
    console.log(`  Cum P&L       : ${sign(`$${p.cumPnl.toFixed(2)}`)}`);
    console.log('');

    process.exit(0);
  };

  process.on('SIGINT',  () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  log.success('ready', 'All services running – press Ctrl+C to stop');
}

module.exports = { startCommand };
