// ── Config ──────────────────────────────────────────────────────────────────

export interface BinanceConfig {
  wsUrl: string;
  symbol: string;
  stream: string;
  reconnectDelayMs: number;
}

export interface PolymarketConfig {
  wsUrl: string;
  marketConditionId: string;
  yesTokenId: string;
  noTokenId: string;
  reconnectDelayMs: number;
  resolvedSlug?: string;
  resolvedQuestion?: string;
  resolvedEndDate?: string;
}

export interface ArbitrageConfig {
  thresholdPct: number;
  windowMs: number;
  orderSizeUsd: number;
  cooldownMs: number;
}

export interface AppConfig {
  binance: BinanceConfig;
  polymarket: PolymarketConfig;
  arbitrage: ArbitrageConfig;
  logLevel: string;
}

// ── Event payloads ───────────────────────────────────────────────────────────

export interface PriceTick {
  symbol: string;
  price: number;
  timestamp: number;
}

export interface PriceChange {
  symbol: string;
  direction: 'UP' | 'DOWN';
  pct: number;
  prev: number;
  curr: number;
  timestamp: number;
}

export interface ArbSignal {
  side: 'YES' | 'NO';
  direction: 'UP' | 'DOWN';
  pct: number;
  price: number;
  marketId: string;
  reason: string;
  timestamp: number;
}

export interface BookSide {
  bestBid: number | null;
  bestAsk: number | null;
}

export interface PolymarketBook {
  marketId: string;
  yes: BookSide;
  no: BookSide;
  timestamp: number;
}

export interface OrderPlaced {
  id: number;
  side: 'YES' | 'NO';
  amount: number;
  fillPrice: number;
  shares: number;
  marketId: string;
  timestamp: number;
}

export interface OrderSettled {
  id: number;
  outcome: 'YES' | 'NO';
  pnl: number;
  cumPnl: number;
}

// ── Market discovery ─────────────────────────────────────────────────────────

export interface MarketInfo {
  conditionId: string;
  yesTokenId: string;
  noTokenId: string;
  slug: string;
  question: string;
  endDate: string;
}

// ── Logger ───────────────────────────────────────────────────────────────────

export type LogLevel = 'debug' | 'info' | 'success' | 'warn' | 'error' | 'trade' | 'price';
export type LogFn = (message: string, data?: unknown) => void;
export type Logger = Record<LogLevel, LogFn>;

// ── Orders ───────────────────────────────────────────────────────────────────

export type OrderStatus = 'open' | 'settled';

export interface Order {
  id: number;
  side: 'YES' | 'NO';
  amount: number;
  fillPrice: number;
  shares: number;
  btcPrice: number | undefined;
  marketId: string;
  timestamp: number;
  status: OrderStatus;
  outcome?: 'YES' | 'NO';
  pnl?: number;
}

export interface Portfolio {
  total: number;
  open: number;
  settled: number;
  cumPnl: number;
  orders: Order[];
}
