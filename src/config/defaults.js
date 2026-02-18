'use strict';

/**
 * Default configuration.
 * All values can be overridden via CLI options.
 */
const defaults = {
  // ── Binance ────────────────────────────────────────────────────────────────
  binance: {
    wsUrl: 'wss://stream.binance.com:9443/ws',
    symbol: 'btcusdt',          // lowercase for Binance stream
    stream: 'trade',            // 'trade' | 'ticker'
    reconnectDelayMs: 3000,
  },

  // ── Polymarket ─────────────────────────────────────────────────────────────
  polymarket: {
    wsUrl: 'wss://ws-subscriptions-clob.polymarket.com/ws/market',
    // Default BTC 5-min up/down market (example condition id – override with --market-id)
    // Token IDs: YES token and NO token for the market
    marketConditionId: process.env.POLYMARKET_MARKET_ID || '',
    yesTokenId: process.env.POLYMARKET_YES_TOKEN || '',
    noTokenId:  process.env.POLYMARKET_NO_TOKEN  || '',
    reconnectDelayMs: 5000,
  },

  // ── Arbitrage engine ───────────────────────────────────────────────────────
  arbitrage: {
    // Minimum % price change to trigger a signal
    thresholdPct: 0.05,
    // Window (ms) to measure price change over
    windowMs: 10_000,
    // Simulated order size in USD
    orderSizeUsd: 100,
    // Cooldown between signals (ms) to avoid signal spam
    cooldownMs: 15_000,
  },

  // ── General ────────────────────────────────────────────────────────────────
  logLevel: 'info',
};

module.exports = defaults;
