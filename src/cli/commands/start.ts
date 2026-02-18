import chalk from 'chalk';
import defaults from '../../config/defaults';
import { setLogLevel, createLogger } from '../../utils/logger';
import BinanceStream from '../../services/binance/BinanceStream';
import PriceAnalyzer from '../../services/binance/PriceAnalyzer';
import PolymarketStream from '../../services/polymarket/PolymarketStream';
import PolymarketClient from '../../services/polymarket/PolymarketClient';
import OrderSimulator from '../../services/polymarket/OrderSimulator';
import ArbitrageEngine from '../../services/arbitrage/ArbitrageEngine';
import type { AppConfig } from '../../types';

const log = createLogger('CLI');

interface StartOpts {
  symbol?:    string;
  threshold?: string;
  window?:    string;
  cooldown?:  string;
  orderSize?: string;
  logLevel?:  string;
}

// ── Config builder ──────────────────────────────────────────────────────────

function buildConfig(opts: StartOpts): AppConfig {
  const cfg: AppConfig = JSON.parse(JSON.stringify(defaults)) as AppConfig;

  if (opts.logLevel)  cfg.logLevel                  = opts.logLevel;
  if (opts.threshold) cfg.arbitrage.thresholdPct    = parseFloat(opts.threshold);
  if (opts.window)    cfg.arbitrage.windowMs         = parseInt(opts.window, 10) * 1000;
  if (opts.cooldown)  cfg.arbitrage.cooldownMs       = parseInt(opts.cooldown, 10) * 1000;
  if (opts.orderSize) cfg.arbitrage.orderSizeUsd     = parseFloat(opts.orderSize);
  if (opts.symbol)    cfg.binance.symbol             = opts.symbol.toLowerCase();

  return cfg;
}

// ── Market resolution ───────────────────────────────────────────────────────

async function resolveMarket(cfg: AppConfig): Promise<void> {
  const market = await new PolymarketClient().findBtc5MinMarket();
  cfg.polymarket.marketConditionId = market.conditionId;
  cfg.polymarket.yesTokenId        = market.yesTokenId;
  cfg.polymarket.noTokenId         = market.noTokenId;
  cfg.polymarket.resolvedSlug      = market.slug;
  cfg.polymarket.resolvedQuestion  = market.question;
  cfg.polymarket.resolvedEndDate   = market.endDate;
}

// ── Banner ──────────────────────────────────────────────────────────────────

function printBanner(cfg: AppConfig): void {
  const pm = cfg.polymarket;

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
  console.log(chalk.gray(`    Market    : ${chalk.green(pm.resolvedQuestion)}`));
  console.log(chalk.gray(`    Expires   : ${pm.resolvedEndDate}`));
  console.log(chalk.gray(`    Log level : ${cfg.logLevel}`));
  console.log('');
}

// ── Entry point ─────────────────────────────────────────────────────────────

export async function startCommand(opts: StartOpts): Promise<void> {
  const cfg = buildConfig(opts);
  setLogLevel(cfg.logLevel);

  try {
    await resolveMarket(cfg);
  } catch (err) {
    log.error('market', `Failed to find active BTC 5-min market: ${(err as Error).message}`);
    process.exit(1);
  }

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

  const shutdown = (signal: string): void => {
    console.log('');
    log.info('shutdown', `Received ${signal} – shutting down…`);
    clearInterval(summaryInterval);

    binanceStream.stop();
    polymarketStream.stop();
    priceAnalyzer.stop();
    arbitrageEngine.stop();
    orderSimulator.stop();

    const p        = orderSimulator.portfolio();
    const colourPnl = p.cumPnl >= 0 ? chalk.green : chalk.red;
    console.log('');
    console.log(chalk.bold('  ── Final Portfolio ──────────────────────────'));
    console.log(chalk.gray(`  Orders  : ${p.total} (${p.open} open / ${p.settled} settled)`));
    console.log(`  Cum P&L : ${colourPnl(`$${p.cumPnl.toFixed(2)}`)}`);
    console.log('');

    process.exit(0);
  };

  process.on('SIGINT',  () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  log.success('ready', 'All services running – press Ctrl+C to stop');
}
