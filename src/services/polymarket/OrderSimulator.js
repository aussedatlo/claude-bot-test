'use strict';

const EventBus         = require('../../utils/EventBus');
const { createLogger } = require('../../utils/logger');

const log = createLogger('ORDERS');

/**
 * Listens to 'arb:signal' events and simulates Polymarket CLOB orders.
 * Tracks an in-memory portfolio of open / closed positions and P&L.
 *
 * Emits:
 *   EventBus 'order:placed'   → { id, side, amount, price, marketId, timestamp }
 *   EventBus 'order:settled'  → { id, outcome, pnl, cumPnl }
 */
class OrderSimulator {
  /**
   * @param {object} cfg – arbitrage config section (orderSizeUsd)
   */
  constructor(cfg) {
    this._cfg     = cfg;
    this._orders  = new Map();   // id → order
    this._nextId  = 1;
    this._cumPnl  = 0;

    this._lastBook = null;

    this._onSignal = this._onSignal.bind(this);
    this._onBook   = this._onBook.bind(this);
  }

  start() {
    EventBus.on('arb:signal',      this._onSignal);
    EventBus.on('polymarket:book', this._onBook);
    log.info('start', `Simulator ready – order size $${this._cfg.orderSizeUsd}`);
  }

  stop() {
    EventBus.off('arb:signal',      this._onSignal);
    EventBus.off('polymarket:book', this._onBook);
  }

  // ── Order lifecycle ─────────────────────────────────────────────────────────

  _onSignal({ side, marketId, price: btcPrice, timestamp }) {
    const book = this._lastBook;
    // Determine fill price: buying YES or NO
    const fillPrice = book
      ? (side === 'YES' ? book.yes.bestAsk : book.no.bestAsk) ?? 0.5
      : 0.5;

    if (fillPrice == null) {
      log.warn('signal', `No fill price available for side=${side}, skipping`);
      return;
    }

    const id      = this._nextId++;
    const amount  = this._cfg.orderSizeUsd;
    const shares  = parseFloat((amount / fillPrice).toFixed(2));
    const mktId   = marketId || (book ? book.marketId : 'UNKNOWN');

    const order = {
      id,
      side,          // 'YES' | 'NO'
      amount,        // USD spent
      fillPrice,     // price per share (0-1)
      shares,        // contracts purchased
      btcPrice,      // BTC price at signal time
      marketId: mktId,
      timestamp,
      status: 'open',
    };

    this._orders.set(id, order);

    log.trade(
      'placed',
      `#${id} BUY ${side.padEnd(3)} | ${shares} shares @ $${fillPrice.toFixed(4)} | $${amount} | BTC=$${btcPrice?.toLocaleString() ?? '?'}`,
    );

    EventBus.emit('order:placed', { id, side, amount, fillPrice, shares, marketId: mktId, timestamp });
  }

  _onBook(book) {
    this._lastBook = book;
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /**
   * Settle an open order given an outcome ('YES' | 'NO').
   * In a binary prediction market, the winning token resolves to $1.
   */
  settle(orderId, outcome) {
    const order = this._orders.get(orderId);
    if (!order) {
      log.warn('settle', `Order #${orderId} not found`);
      return;
    }
    if (order.status !== 'open') {
      log.warn('settle', `Order #${orderId} already settled`);
      return;
    }

    const won   = order.side === outcome;
    const pnl   = won ? order.shares - order.amount : -order.amount;
    this._cumPnl += pnl;
    order.status = 'settled';
    order.outcome = outcome;
    order.pnl     = pnl;

    const sign = pnl >= 0 ? '+' : '';
    log.trade(
      'settled',
      `#${orderId} ${won ? '✓ WIN' : '✗ LOSS'} | pnl=${sign}$${pnl.toFixed(2)} | cumPnl=${sign}$${this._cumPnl.toFixed(2)}`,
    );

    EventBus.emit('order:settled', { id: orderId, outcome, pnl, cumPnl: this._cumPnl });
  }

  portfolio() {
    const orders = [...this._orders.values()];
    return {
      total:    orders.length,
      open:     orders.filter(o => o.status === 'open').length,
      settled:  orders.filter(o => o.status === 'settled').length,
      cumPnl:   this._cumPnl,
      orders,
    };
  }
}

module.exports = OrderSimulator;
