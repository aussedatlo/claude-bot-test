'use strict';

const chalk              = require('chalk');
const defaults           = require('../../config/defaults');
const { setLogLevel }    = require('../../utils/logger');
const { createLogger }   = require('../../utils/logger');
const BinanceStream      = require('../../services/binance/BinanceStream');
const PriceAnalyzer      = require('../../services/binance/PriceAnalyzer');
const PolymarketStream   = require('../../services/polymarket/PolymarketStream');
const PolymarketClient   = require('../../services/polymarket/PolymarketClient');
const OrderSimulator     = require('../../services/polymarket/OrderSimulator');
const ArbitrageEngine    = require('../../services/arbitrage/ArbitrageEngine');

const log = createLogger('CLI');

// ── Config builder ──────────────────────────────────────────────────────────

function buildConfig(opts) {
  const cfg = JSON.parse(JSON.stringify(defaults));

  if (opts.logLevel)  cfg.logLevel = opts.logLevel;
  if (opts.threshold) cfg.arbitrage.thresholdPct = parseFloat(opts.threshold);
  if (opts.window)    cfg.arbitrage.windowMs      = parseInt(opts.window, 10) * 1000;
  if (opts.cooldown)  cfg.arbitrage.cooldownMs     = parseInt(opts.cooldown, 10) * 1000;
  if (opts.orderSize) cfg.arbitrage.orderSizeUsd   = parseFloat(opts.orderSize);
  if (opts.symbol)    cfg.binance.symbol           = opts.symbol.toLowerCase();

  return cfg;
}

// ── Market resolution ───────────────────────────────────────────────────────

async function resolveMarket(cfg) {
  try {
    const market = await new PolymarketClient().findBtc5MinMarket();
    cfg.polymarket.marketConditionId = market.conditionId;
    cfg.polymarket.yesTokenId        = market.yesTokenId;
    cfg.polymarket.noTokenId         = market.noTokenId;
    cfg.polymarket.resolvedSlug      = market.slug;
    cfg.polymarket.resolvedQuestion  = market.question;
    cfg.polymarket.resolvedEndDate   = market.endDate;
  } catch (err) {
    log.warn('market', `Discovery failed (${err.message}) – falling back to simulation mode`);
  }
}

// ── Banner ──────────────────────────────────────────────────────────────────

function printBanner(cfg) {
  const pm      = cfg.polymarket;
  const simMode = !pm.marketConditionId;
  const market  = pm.resolvedQuestion || 'SIMULATION';

  console.log('');
  console.log(chalk.bold.cyan('  ╔══════════════════════════════════════════╗'));
  console.log(chalk.bold.cyan('  ║   Polymarket Arbitrage Simulator         ║'));
  console.log(chalk.bold.cyan('  ╚══════════════════════════════════════════╝'));
  console.log('');
  console.log(chalk.gray('  Config:'));
  console.log(chalk.gray(`    Symbol    : ${cfg.binance.symbol.toUpperCase()}`));
  console.log(chalk.gray(`    Threshold : ${cfg.arbitrage.thresholdPct}%`));
  console.log(chalk.gray(`    Window    : ${cfg.arbitrage.windowMs / 1000}s`));
  console.log(chalk.gray(`    Cooldown  : ${cfg.arbitrage.cooldownMs / 1000}s`));
  console.log(chalk.gray(`    Order     : $${cfg.arbitrage.orderSizeUsd}`));
  console.log(chalk.gray(`    Market    : ${simMode ? chalk.yellow('SIMULATION') : chalk.green(market)}`));
  if (pm.resolvedEndDate) console.log(chalk.gray(`    Expires   : ${pm.resolvedEndDate}`));
  console.log(chalk.gray(`    Log level : ${cfg.logLevel}`));
  console.log('');
}

// ── Entry point ─────────────────────────────────────────────────────────────

async function startCommand(opts) {
  const cfg = buildConfig(opts);
  setLogLevel(cfg.logLevel);

  await resolveMarket(cfg);
  printBanner(cfg);

  const binanceStream    = new BinanceStream(cfg.binance);
  const priceAnalyzer    = new PriceAnalyzer(cfg.arbitrage);
  const polymarketStream = new PolymarketStream(cfg.polymarket);
  const arbitrageEngine  = new ArbitrageEngine(cfg.arbitrage);
  const orderSimulator   = new OrderSimulator(cfg.arbitrage);

  orderSimulator.start();
  arbitrageEngine.start();
  priceAnalyzer.start();
  polymarketStream.start();
  binanceStream.start();

  const summaryInterval = setInterval(() => {
    const p = orderSimulator.portfolio();
    if (p.total === 0) return;
    const sign = p.cumPnl >= 0 ? '+' : '';
    log.info(
      'portfolio',
      `Orders: ${p.total} (${p.open} open / ${p.settled} settled) | ` +
      `Cum P&L: ${sign}$${p.cumPnl.toFixed(2)}`,
    );
  }, 30_000);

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
    console.log(chalk.gray(`  Orders  : ${p.total} (${p.open} open / ${p.settled} settled)`));
    const colourPnl = p.cumPnl >= 0 ? chalk.green : chalk.red;
    console.log(`  Cum P&L : ${colourPnl(`$${p.cumPnl.toFixed(2)}`)}`);
    console.log('');

    process.exit(0);
  };

  process.on('SIGINT',  () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  log.success('ready', 'All services running – press Ctrl+C to stop');
}

module.exports = { startCommand };
