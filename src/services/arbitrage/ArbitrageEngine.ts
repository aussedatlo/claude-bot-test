import EventBus from '../../utils/EventBus';
import { createLogger } from '../../utils/logger';
import type { ArbitrageConfig, PriceChange, PolymarketBook } from '../../types';

const log = createLogger('ENGINE');

class ArbitrageEngine {
  private readonly _cfg: ArbitrageConfig;
  private _lastBook:   PolymarketBook | null = null;
  private _lastSignal  = 0;
  private _running     = false;

  constructor(cfg: ArbitrageConfig) {
    this._cfg           = cfg;
    this._onPriceChange = this._onPriceChange.bind(this);
    this._onBook        = this._onBook.bind(this);
  }

  start(): void {
    this._running = true;
    EventBus.on('price:change',    this._onPriceChange);
    EventBus.on('polymarket:book', this._onBook);
    log.info('start', `Engine running | cooldown=${this._cfg.cooldownMs / 1000}s`);
  }

  stop(): void {
    this._running = false;
    EventBus.off('price:change',    this._onPriceChange);
    EventBus.off('polymarket:book', this._onBook);
    log.info('stop', 'Engine stopped');
  }

  private _onBook(book: PolymarketBook): void {
    this._lastBook = book;
  }

  private _onPriceChange({ symbol: _symbol, direction, pct, curr: price, timestamp }: PriceChange): void {
    if (!this._running) return;

    const now = Date.now();
    if (now - this._lastSignal < this._cfg.cooldownMs) {
      log.debug('cooldown', 'Signal suppressed – within cooldown window');
      return;
    }

    const side = direction === 'UP' ? 'YES' : 'NO' as const;

    if (this._lastBook) {
      const { ev, askPrice } = this._computeEV(side, pct);
      if (ev < 0) {
        log.debug('ev-filter', `EV=${ev.toFixed(4)} < 0 for ${side} @ ask=${askPrice} – skipping`);
        return;
      }
      log.info('signal', `EV=${ev >= 0 ? '+' : ''}${ev.toFixed(4)} | side=${side} | ask=${askPrice} | BTC ${direction} ${pct > 0 ? '+' : ''}${pct.toFixed(3)}%`);
    } else {
      log.info('signal', `side=${side} | BTC ${direction} ${pct > 0 ? '+' : ''}${pct.toFixed(3)}% | awaiting orderbook`);
    }

    this._lastSignal = now;

    EventBus.emit('arb:signal', {
      side,
      direction,
      pct,
      price,
      marketId:  this._lastBook?.marketId ?? 'UNKNOWN',
      reason:    `BTC ${direction} ${pct.toFixed(3)}%`,
      timestamp: now,
    });
  }

  private _computeEV(side: 'YES' | 'NO', pct: number): { ev: number; askPrice: number; pWin: number } {
    const book     = this._lastBook!;
    const askPrice = side === 'YES'
      ? (book.yes.bestAsk ?? 0.5)
      : (book.no.bestAsk  ?? 0.5);

    const absPct = Math.abs(pct);
    const pWin   = 0.5 + 0.5 * (absPct / (absPct + this._cfg.thresholdPct * 2));
    const ev     = pWin - askPrice;

    return { ev, askPrice, pWin };
  }
}

export default ArbitrageEngine;
