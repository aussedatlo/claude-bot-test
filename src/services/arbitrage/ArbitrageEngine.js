'use strict';

const EventBus         = require('../../utils/EventBus');
const { createLogger } = require('../../utils/logger');

const log = createLogger('ENGINE');

/**
 * Core arbitrage logic.
 *
 * Strategy:
 *   - Observe Binance BTC price movements (via 'price:change' events)
 *   - Observe Polymarket orderbook (via 'polymarket:book' events)
 *   - If BTC price moved UP   → BUY YES on Polymarket (market expects further up move)
 *   - If BTC price moved DOWN → BUY NO  on Polymarket (market expects further down move)
 *
 * Edge filter (optional):
 *   Only fire when market prices offer positive expected value:
 *     EV_yes = P(up)   - ask_yes  > 0
 *     EV_no  = P(down) - ask_no   > 0
 *   where P(up) and P(down) are estimated from the magnitude of the price move.
 *
 * Emits:
 *   EventBus 'arb:signal' → { side, direction, pct, price, marketId, reason, timestamp }
 */
class ArbitrageEngine {
  /**
   * @param {object} cfg – arbitrage config section (cooldownMs)
   */
  constructor(cfg) {
    this._cfg        = cfg;
    this._lastBook   = null;
    this._lastSignal = 0;    // timestamp of last signal
    this._running    = false;

    this._onPriceChange = this._onPriceChange.bind(this);
    this._onBook        = this._onBook.bind(this);
  }

  start() {
    this._running = true;
    EventBus.on('price:change',    this._onPriceChange);
    EventBus.on('polymarket:book', this._onBook);
    log.info('start', `Engine running | cooldown=${this._cfg.cooldownMs / 1000}s`);
  }

  stop() {
    this._running = false;
    EventBus.off('price:change',    this._onPriceChange);
    EventBus.off('polymarket:book', this._onBook);
    log.info('stop', 'Engine stopped');
  }

  // ── Event handlers ─────────────────────────────────────────────────────────

  _onBook(book) {
    this._lastBook = book;
  }

  _onPriceChange({ symbol, direction, pct, curr: price, timestamp }) {
    if (!this._running) return;

    // Cooldown guard
    const now = Date.now();
    if (now - this._lastSignal < this._cfg.cooldownMs) {
      log.debug('cooldown', 'Signal suppressed – within cooldown window');
      return;
    }

    const side = direction === 'UP' ? 'YES' : 'NO';

    // Optional EV filter when a live orderbook is available
    if (this._lastBook) {
      const { ev, askPrice } = this._computeEV(side, pct);
      if (ev < 0) {
        log.debug('ev-filter', `EV=${ev.toFixed(4)} < 0 for ${side} @ ask=${askPrice} – skipping`);
        return;
      }
      log.info(
        'signal',
        `EV=${ev >= 0 ? '+' : ''}${ev.toFixed(4)} | side=${side} | ask=${askPrice} | BTC ${direction} ${pct > 0 ? '+' : ''}${pct.toFixed(3)}%`,
      );
    } else {
      log.info('signal', `side=${side} | BTC ${direction} ${pct > 0 ? '+' : ''}${pct.toFixed(3)}% | no orderbook (simulated)`);
    }

    this._lastSignal = now;

    const marketId = this._lastBook?.marketId ?? 'UNKNOWN';

    EventBus.emit('arb:signal', {
      side,
      direction,
      pct,
      price,
      marketId,
      reason:    `BTC ${direction} ${pct.toFixed(3)}%`,
      timestamp: now,
    });
  }

  // ── EV calculation ──────────────────────────────────────────────────────────

  /**
   * Estimate expected value for a given side.
   *
   * P(up | move) is approximated with a sigmoid on the move magnitude.
   * Real arbitrage would calibrate this against historical resolution rates.
   *
   * @param {'YES'|'NO'} side
   * @param {number} pct – raw % change (positive=up, negative=down)
   * @returns {{ ev: number, askPrice: number }}
   */
  _computeEV(side, pct) {
    const book     = this._lastBook;
    const askPrice = side === 'YES'
      ? (book?.yes?.bestAsk ?? 0.5)
      : (book?.no?.bestAsk  ?? 0.5);

    // Sigmoid: P(direction) increases with |pct|
    // P = 0.5 + 0.5 * (|pct| / (|pct| + 0.1))
    const absPct  = Math.abs(pct);
    const pWin    = 0.5 + 0.5 * (absPct / (absPct + this._cfg.thresholdPct * 2));
    const ev      = pWin - askPrice;

    return { ev, askPrice, pWin };
  }
}

module.exports = ArbitrageEngine;
