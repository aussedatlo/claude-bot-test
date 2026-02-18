'use strict';

const WebSocket        = require('ws');
const EventBus         = require('../../utils/EventBus');
const { createLogger } = require('../../utils/logger');

const log = createLogger('BINANCE');

/**
 * Connects to the Binance WebSocket stream and emits price ticks on the
 * central EventBus.
 *
 * Emits:
 *   EventBus 'price:tick' → { symbol, price, timestamp }
 */
class BinanceStream {
  /**
   * @param {object} cfg – binance config section
   */
  constructor(cfg) {
    this._cfg      = cfg;
    this._ws       = null;
    this._running  = false;
    this._retryTimer = null;
  }

  get streamUrl() {
    const { wsUrl, symbol, stream } = this._cfg;
    return `${wsUrl}/${symbol}@${stream}`;
  }

  start() {
    this._running = true;
    this._connect();
    log.info('start', `Connecting to ${this.streamUrl}`);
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

  _connect() {
    const ws = new WebSocket(this.streamUrl);
    this._ws  = ws;

    ws.on('open', () => {
      log.success('open', `Stream connected – ${this._cfg.symbol.toUpperCase()}`);
    });

    ws.on('message', (raw) => {
      try {
        const data = JSON.parse(raw);
        this._handleMessage(data);
      } catch (err) {
        log.warn('message', 'Failed to parse message', err.message);
      }
    });

    ws.on('error', (err) => {
      log.error('error', err.message);
    });

    ws.on('close', (code) => {
      log.warn('close', `Connection closed (code=${code})`);
      if (this._running) {
        this._scheduleReconnect();
      }
    });
  }

  _handleMessage(data) {
    let price = null;
    let symbol = null;

    // Trade stream: { e: 'trade', s: 'BTCUSDT', p: '...' }
    if (data.e === 'trade') {
      price  = parseFloat(data.p);
      symbol = data.s;
    }
    // 24hr Ticker: { e: '24hrTicker', s: 'BTCUSDT', c: '...' }
    else if (data.e === '24hrTicker') {
      price  = parseFloat(data.c);
      symbol = data.s;
    }

    if (price && !isNaN(price)) {
      const tick = { symbol, price, timestamp: Date.now() };
      log.debug('tick', `${symbol} $${price.toLocaleString()}`);
      EventBus.emit('price:tick', tick);
    }
  }

  _scheduleReconnect() {
    const delay = this._cfg.reconnectDelayMs;
    log.info('reconnect', `Reconnecting in ${delay}ms…`);
    this._retryTimer = setTimeout(() => {
      if (this._running) this._connect();
    }, delay);
  }
}

module.exports = BinanceStream;
