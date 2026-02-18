'use strict';

const EventBus         = require('../../utils/EventBus');
const { createLogger } = require('../../utils/logger');

const log = createLogger('ANALYZER');

/**
 * Listens to 'price:tick' events and detects directional price movements.
 * Emits 'price:change' when the price moves beyond a threshold within a
 * rolling time window.
 *
 * Emits:
 *   EventBus 'price:change' → { symbol, direction, pct, prev, curr, timestamp }
 *     direction: 'UP' | 'DOWN'
 */
class PriceAnalyzer {
  /**
   * @param {object} cfg – arbitrage config section (thresholdPct, windowMs)
   */
  constructor(cfg) {
    this._thresholdPct = cfg.thresholdPct;
    this._windowMs     = cfg.windowMs;
    // Ring buffer of { price, timestamp }
    this._history = [];
    this._onTick  = this._onTick.bind(this);
  }

  start() {
    EventBus.on('price:tick', this._onTick);
    log.info('start', `Watching price changes ≥ ${this._thresholdPct}% over ${this._windowMs / 1000}s window`);
  }

  stop() {
    EventBus.off('price:tick', this._onTick);
  }

  _onTick({ symbol, price, timestamp }) {
    this._history.push({ price, timestamp });
    this._pruneHistory(timestamp);

    const baseline = this._baseline();
    if (!baseline) return;

    const pct = ((price - baseline.price) / baseline.price) * 100;
    const absPct = Math.abs(pct);

    if (absPct >= this._thresholdPct) {
      const direction = pct > 0 ? 'UP' : 'DOWN';
      const event = {
        symbol,
        direction,
        pct: parseFloat(pct.toFixed(4)),
        prev: baseline.price,
        curr: price,
        timestamp,
      };
      log.price(
        'signal',
        `${symbol} ${direction} ${pct > 0 ? '+' : ''}${pct.toFixed(3)}%` +
        `  $${baseline.price.toLocaleString()} → $${price.toLocaleString()}`,
      );
      EventBus.emit('price:change', event);
    }
  }

  /** Remove ticks older than windowMs */
  _pruneHistory(now) {
    const cutoff = now - this._windowMs;
    while (this._history.length > 0 && this._history[0].timestamp < cutoff) {
      this._history.shift();
    }
  }

  /** The oldest tick within the window (comparison baseline) */
  _baseline() {
    return this._history.length > 1 ? this._history[0] : null;
  }

  /** Latest price (convenience) */
  get lastPrice() {
    return this._history.length ? this._history[this._history.length - 1].price : null;
  }
}

module.exports = PriceAnalyzer;
