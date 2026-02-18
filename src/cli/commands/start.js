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

  // autoMarket defaults to true unless explicitly disabled
  cfg.autoMarket = opts.autoMarket !== false;

  return cfg;
}

// ── Market resolution ───────────────────────────────────────────────────────

/**
 * If the user did not supply explicit token IDs, query the Polymarket Gamma
 * API to find the currently active BTC up/down 5-minute market and patch the
 * polymarket config section in-place.
 *
 * Falls back to simulation mode silently on any network / API error.
 *
 * @param {object} cfg – mutable config object
 */
async function resolveMarket(cfg) {
  const pm = cfg.polymarket;

  // Already fully configured manually – skip discovery
  if (pm.marketConditionId && pm.yesTokenId && pm.noTokenId) {
    log.info('market', `Using manually supplied market: ${pm.marketConditionId}`);
    return;
  }

  if (!cfg.autoMarket) {
    log.info('market', 'Auto-discovery disabled (--no-auto-market) – running in simulation mode');
    return;
  }

  try {
    const client = new PolymarketClient();
    const market = await client.findBtc5MinMarket();

    pm.marketConditionId = market.conditionId;
    pm.yesTokenId        = market.yesTokenId;
    pm.noTokenId         = market.noTokenId;
    pm.resolvedSlug      = market.slug;
    pm.resolvedQuestion  = market.question;
    pm.resolvedEndDate   = market.endDate;

    log.success('market', `Resolved → ${market.slug}`);
  } catch (err) {
    log.warn('market', `Auto-discovery failed (${err.message}) – falling back to simulation mode`);
  }
}

// ── Banner ──────────────────────────────────────────────────────────────────

function printBanner(cfg) {
  const pm      = cfg.polymarket;
  const simMode = !pm.marketConditionId;
  const market  = pm.resolvedQuestion || pm.marketConditionId || 'SIMULATION';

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
  console.log(chalk.gray(`    Market        : ${simMode ? chalk.yellow('SIMULATION') : chalk.green(market)}`));
  if (pm.resolvedSlug)    console.log(chalk.gray(`    Slug          : ${pm.resolvedSlug}`));
  if (pm.resolvedEndDate) console.log(chalk.gray(`    Expires       : ${pm.resolvedEndDate}`));
  console.log(chalk.gray(`    Log level     : ${cfg.logLevel}`));
  console.log('');
}

// ── Entry point ─────────────────────────────────────────────────────────────

/**
 * Wires all services together and starts the event loop.
 * @param {object} opts – parsed Commander options
 */
async function startCommand(opts) {
  const cfg = buildConfig(opts);
  setLogLevel(cfg.logLevel);

  // Resolve live market before printing banner so the banner shows real info
  await resolveMarket(cfg);
  printBanner(cfg);

  // ── Instantiate services ─────────────────────────────────────────────────
  const binanceStream    = new BinanceStream(cfg.binance);
  const priceAnalyzer    = new PriceAnalyzer(cfg.arbitrage);
  const polymarketStream = new PolymarketStream(cfg.polymarket);
  const arbitrageEngine  = new ArbitrageEngine(cfg.arbitrage);
  const orderSimulator   = new OrderSimulator(cfg.arbitrage);

  // ── Start services in dependency order ──────────────────────────────────
  orderSimulator.start();    // listens: arb:signal, polymarket:book
  arbitrageEngine.start();   // listens: price:change, polymarket:book
  priceAnalyzer.start();     // listens: price:tick  → emits: price:change
  polymarketStream.start();  // emits:   polymarket:book
  binanceStream.start();     // emits:   price:tick

  // ── Periodic portfolio summary ───────────────────────────────────────────
  const summaryInterval = setInterval(() => {
    const p = orderSimulator.portfolio();
    if (p.total === 0) return;
    const sign = p.cumPnl >= 0 ? '+' : '';
    log.info(
      'portfolio',
      `Orders: ${p.total} total (${p.open} open / ${p.settled} settled) | ` +
      `Cum P&L: ${sign}$${p.cumPnl.toFixed(2)}`,
    );
  }, 30_000);

  // ── Graceful shutdown ────────────────────────────────────────────────────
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
    const colourPnl = p.cumPnl >= 0 ? chalk.green : chalk.red;
    console.log(`  Cum P&L       : ${colourPnl(`$${p.cumPnl.toFixed(2)}`)}`);
    console.log('');

    process.exit(0);
  };

  process.on('SIGINT',  () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  log.success('ready', 'All services running – press Ctrl+C to stop');
}

module.exports = { startCommand };
