'use strict';

const WebSocket        = require('ws');
const EventBus         = require('../../utils/EventBus');
const { createLogger } = require('../../utils/logger');

const log = createLogger('POLYMARKET');

/**
 * Connects to the Polymarket CLOB WebSocket and streams orderbook updates
 * for a configured BTC up/down prediction market.
 *
 * Protocol reference:
 *   https://docs.polymarket.com/#websocket-api
 *
 * Emits:
 *   EventBus 'polymarket:book' → { marketId, yes, no, timestamp }
 *     yes / no: { bestBid, bestAsk }
 */
class PolymarketStream {
  constructor(cfg) {
    this._cfg        = cfg;
    this._ws         = null;
    this._running    = false;
    this._retryTimer = null;
  }

  start() {
    this._running = true;
    log.info('start', `Connecting to Polymarket WS – market ${this._cfg.marketConditionId}`);
    this._connect();
  }

  stop() {
    this._running = false;
    clearTimeout(this._retryTimer);
    if (this._ws) {
      this._ws.terminate();
      this._ws = null;
    }
    log.info('stop', 'Disconnected');
  }

  // ── WebSocket ───────────────────────────────────────────────────────────────

  _connect() {
    const ws = new WebSocket(this._cfg.wsUrl);
    this._ws  = ws;

    ws.on('open', () => {
      log.success('open', 'Polymarket WS connected');
      this._subscribe(ws);
    });

    ws.on('message', (raw) => {
      try {
        const messages = JSON.parse(raw);
        const list = Array.isArray(messages) ? messages : [messages];
        for (const msg of list) this._handleMessage(msg);
      } catch (err) {
        log.warn('message', 'Parse error', err.message);
      }
    });

    ws.on('error', (err) => {
      log.error('error', err.message);
    });

    ws.on('close', (code) => {
      log.warn('close', `Connection closed (code=${code})`);
      if (this._running) this._scheduleReconnect();
    });
  }

  _subscribe(ws) {
    const { marketConditionId, yesTokenId, noTokenId } = this._cfg;

    const payload = {
      auth:       {},
      type:       'Market',
      markets:    [marketConditionId],
      assets_ids: [yesTokenId, noTokenId].filter(Boolean),
    };

    ws.send(JSON.stringify(payload));
    log.info('subscribe', 'Sent subscription', payload);
  }

  _handleMessage(msg) {
    if (!msg || !msg.event_type) return;

    if (msg.event_type === 'book' || msg.event_type === 'price_change') {
      const book = this._parseBook(msg);
      if (book) {
        log.debug('book', `YES ask=${book.yes.bestAsk} NO ask=${book.no.bestAsk}`);
        EventBus.emit('polymarket:book', book);
      }
    }
  }

  _parseBook(msg) {
    const { asset_id, asks = [], bids = [] } = msg;
    const { yesTokenId } = this._cfg;

    const bestAsk = asks.length ? parseFloat(asks[0].price) : null;
    const bestBid = bids.length ? parseFloat(bids[bids.length - 1].price) : null;

    const isYes = asset_id === yesTokenId;
    const slot  = { bestBid, bestAsk };

    return {
      marketId:  this._cfg.marketConditionId,
      yes: isYes ? slot : { bestBid: null, bestAsk: null },
      no:  isYes ? { bestBid: null, bestAsk: null } : slot,
      timestamp: Date.now(),
    };
  }

  _scheduleReconnect() {
    const delay = this._cfg.reconnectDelayMs;
    log.info('reconnect', `Reconnecting in ${delay}ms…`);
    this._retryTimer = setTimeout(() => {
      if (this._running) this._connect();
    }, delay);
  }
}

module.exports = PolymarketStream;
