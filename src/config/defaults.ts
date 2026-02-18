import type { AppConfig } from '../types';

const defaults: AppConfig = {
  binance: {
    wsUrl:            'wss://stream.binance.com:9443/ws',
    symbol:           'btcusdt',
    stream:           'trade',
    reconnectDelayMs: 3000,
  },

  polymarket: {
    wsUrl:             'wss://ws-subscriptions-clob.polymarket.com/ws/market',
    marketConditionId: '',
    yesTokenId:        '',
    noTokenId:         '',
    reconnectDelayMs:  5000,
  },

  arbitrage: {
    thresholdPct: 0.05,
    windowMs:     10_000,
    orderSizeUsd: 100,
    cooldownMs:   15_000,
  },

  logLevel: 'info',
};

export default defaults;
