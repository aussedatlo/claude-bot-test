import EventBus from '../../utils/EventBus';
import { createLogger } from '../../utils/logger';
import type { ArbitrageConfig, PriceTick } from '../../types';

const log = createLogger('ANALYZER');

interface PriceSample {
  price: number;
  timestamp: number;
}

class PriceAnalyzer {
  private readonly _thresholdPct: number;
  private readonly _windowMs: number;
  private _history: PriceSample[] = [];

  constructor(cfg: ArbitrageConfig) {
    this._thresholdPct = cfg.thresholdPct;
    this._windowMs     = cfg.windowMs;
    this._onTick = this._onTick.bind(this);
  }

  start(): void {
    EventBus.on('price:tick', this._onTick);
    log.info('start', `Watching price changes ≥ ${this._thresholdPct}% over ${this._windowMs / 1000}s window`);
  }

  stop(): void {
    EventBus.off('price:tick', this._onTick);
  }

  get lastPrice(): number | null {
    return this._history.length
      ? this._history[this._history.length - 1].price
      : null;
  }

  private _onTick({ symbol, price, timestamp }: PriceTick): void {
    this._history.push({ price, timestamp });
    this._pruneHistory(timestamp);

    const baseline = this._baseline();
    if (!baseline) return;

    const pct    = ((price - baseline.price) / baseline.price) * 100;
    const absPct = Math.abs(pct);

    if (absPct >= this._thresholdPct) {
      const direction = pct > 0 ? 'UP' : 'DOWN' as const;
      log.price(
        'signal',
        `${symbol} ${direction} ${pct > 0 ? '+' : ''}${pct.toFixed(3)}%` +
        `  $${baseline.price.toLocaleString()} → $${price.toLocaleString()}`,
      );
      EventBus.emit('price:change', {
        symbol,
        direction,
        pct:       parseFloat(pct.toFixed(4)),
        prev:      baseline.price,
        curr:      price,
        timestamp,
      });
    }
  }

  private _pruneHistory(now: number): void {
    const cutoff = now - this._windowMs;
    while (this._history.length > 0 && this._history[0].timestamp < cutoff) {
      this._history.shift();
    }
  }

  private _baseline(): PriceSample | null {
    return this._history.length > 1 ? this._history[0] : null;
  }
}

export default PriceAnalyzer;
