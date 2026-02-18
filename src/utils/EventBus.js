'use strict';

const EventEmitter = require('eventemitter3');

/**
 * Central event bus for decoupled communication between services.
 *
 * Events emitted:
 *   'price:tick'     – { symbol, price, timestamp }
 *   'price:change'   – { symbol, direction, pct, prev, curr, timestamp }
 *   'arb:signal'     – { direction, side, reason, price, timestamp }
 *   'order:placed'   – { id, side, amount, marketId, price, timestamp }
 *   'order:settled'  – { id, pnl, outcome }
 *   'polymarket:book'– { marketId, yes, no, timestamp }
 */
const EventBus = new EventEmitter();

module.exports = EventBus;
