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
 * If no marketConditionId is configured the stream operates in SIMULATION
 * mode: it generates synthetic orderbook data so the ArbitrageEngine can
 * run without a live Polymarket connection.
 *
 * Emits:
 *   EventBus 'polymarket:book' → { marketId, yes, no, timestamp }
 *     yes / no: { bestBid, bestAsk }
 */
class PolymarketStream {
  /**
   * @param {object} cfg – polymarket config section
   */
  constructor(cfg) {
    this._cfg        = cfg;
    this._ws         = null;
    this._running    = false;
    this._retryTimer = null;
    this._simTimer   = null;

    // Last known prices for simulation drift
    this._simYes = 0.50;
    this._simNo  = 0.50;
  }

  get isSimulated() {
    return !this._cfg.marketConditionId;
  }

  start() {
    this._running = true;
    if (this.isSimulated) {
      log.warn('start', 'No POLYMARKET_MARKET_ID set – running in SIMULATION mode');
      this._startSimulation();
    } else {
      log.info('start', `Connecting to Polymarket WS – market ${this._cfg.marketConditionId}`);
      this._connect();
    }
  }

  stop() {
    this._running = false;
    clearTimeout(this._retryTimer);
    clearInterval(this._simTimer);
    if (this._ws) {
      this._ws.terminate();
      this._ws = null;
    }
    log.info('stop', 'Disconnected');
  }

  // ── Real WS ────────────────────────────────────────────────────────────────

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
        // Polymarket sends arrays of events
        const list = Array.isArray(messages) ? messages : [messages];
        for (const msg of list) {
          this._handleMessage(msg);
        }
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
      markets:    marketConditionId ? [marketConditionId] : [],
      assets_ids: [yesTokenId, noTokenId].filter(Boolean),
    };

    ws.send(JSON.stringify(payload));
    log.info('subscribe', 'Sent subscription', payload);
  }

  /**
   * Parse Polymarket CLOB book events.
   * Event types: 'book', 'price_change', 'tick_size_change', 'last_trade_price'
   */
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

    const slot = { bestBid, bestAsk };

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

  // ── Simulation ─────────────────────────────────────────────────────────────

  /**
   * Generates synthetic Polymarket orderbook ticks every 2 s.
   * Prices drift randomly to mimic a real market.
   */
  _startSimulation() {
    const TICK_INTERVAL = 2000;

    const emit = () => {
      // Drift YES price ±0.5 % per tick, clamp [0.05, 0.95]
      const drift   = (Math.random() - 0.5) * 0.01;
      this._simYes  = Math.min(0.95, Math.max(0.05, this._simYes + drift));
      this._simNo   = 1 - this._simYes;

      const spread = 0.005;

      const book = {
        marketId: 'SIM-BTC-5MIN',
        yes: {
          bestBid: parseFloat((this._simYes - spread).toFixed(4)),
          bestAsk: parseFloat((this._simYes + spread).toFixed(4)),
        },
        no: {
          bestBid: parseFloat((this._simNo - spread).toFixed(4)),
          bestAsk: parseFloat((this._simNo + spread).toFixed(4)),
        },
        simulated: true,
        timestamp: Date.now(),
      };

      log.debug('sim', `YES ${(this._simYes * 100).toFixed(1)}¢  NO ${(this._simNo * 100).toFixed(1)}¢`);
      EventBus.emit('polymarket:book', book);
    };

    emit(); // immediate first tick
    this._simTimer = setInterval(emit, TICK_INTERVAL);
  }
}

module.exports = PolymarketStream;
