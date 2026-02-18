import EventBus from '../../utils/EventBus';
import { createLogger } from '../../utils/logger';
import type { ArbitrageConfig, ArbSignal, PolymarketBook, Order, Portfolio } from '../../types';

const log = createLogger('ORDERS');

class OrderSimulator {
  private readonly _cfg: ArbitrageConfig;
  private readonly _orders = new Map<number, Order>();
  private _nextId  = 1;
  private _cumPnl  = 0;
  private _lastBook: PolymarketBook | null = null;

  constructor(cfg: ArbitrageConfig) {
    this._cfg      = cfg;
    this._onSignal = this._onSignal.bind(this);
    this._onBook   = this._onBook.bind(this);
  }

  start(): void {
    EventBus.on('arb:signal',      this._onSignal);
    EventBus.on('polymarket:book', this._onBook);
    log.info('start', `Simulator ready – order size $${this._cfg.orderSizeUsd}`);
  }

  stop(): void {
    EventBus.off('arb:signal',      this._onSignal);
    EventBus.off('polymarket:book', this._onBook);
  }

  settle(orderId: number, outcome: 'YES' | 'NO'): void {
    const order = this._orders.get(orderId);
    if (!order) { log.warn('settle', `Order #${orderId} not found`); return; }
    if (order.status !== 'open') { log.warn('settle', `Order #${orderId} already settled`); return; }

    const won        = order.side === outcome;
    const pnl        = won ? order.shares - order.amount : -order.amount;
    this._cumPnl    += pnl;
    order.status     = 'settled';
    order.outcome    = outcome;
    order.pnl        = pnl;

    const sign = pnl >= 0 ? '+' : '';
    log.trade(
      'settled',
      `#${orderId} ${won ? '✓ WIN' : '✗ LOSS'} | pnl=${sign}$${pnl.toFixed(2)} | cumPnl=${sign}$${this._cumPnl.toFixed(2)}`,
    );
    EventBus.emit('order:settled', { id: orderId, outcome, pnl, cumPnl: this._cumPnl });
  }

  portfolio(): Portfolio {
    const orders = [...this._orders.values()];
    return {
      total:   orders.length,
      open:    orders.filter(o => o.status === 'open').length,
      settled: orders.filter(o => o.status === 'settled').length,
      cumPnl:  this._cumPnl,
      orders,
    };
  }

  private _onSignal({ side, marketId, price: btcPrice, timestamp }: ArbSignal): void {
    const book      = this._lastBook;
    const fillPrice = book
      ? ((side === 'YES' ? book.yes.bestAsk : book.no.bestAsk) ?? 0.5)
      : 0.5;

    const id     = this._nextId++;
    const amount = this._cfg.orderSizeUsd;
    const shares = parseFloat((amount / fillPrice).toFixed(2));
    const mktId  = marketId || book?.marketId || 'UNKNOWN';

    const order: Order = {
      id, side, amount, fillPrice, shares,
      btcPrice, marketId: mktId, timestamp, status: 'open',
    };
    this._orders.set(id, order);

    log.trade(
      'placed',
      `#${id} BUY ${side.padEnd(3)} | ${shares} shares @ $${fillPrice.toFixed(4)} | $${amount} | BTC=$${btcPrice?.toLocaleString() ?? '?'}`,
    );
    EventBus.emit('order:placed', { id, side, amount, fillPrice, shares, marketId: mktId, timestamp });
  }

  private _onBook(book: PolymarketBook): void {
    this._lastBook = book;
  }
}

export default OrderSimulator;
