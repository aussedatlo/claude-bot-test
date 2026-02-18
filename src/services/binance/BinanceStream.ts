import WebSocket from 'ws';
import EventBus from '../../utils/EventBus';
import { createLogger } from '../../utils/logger';
import type { BinanceConfig } from '../../types';

const log = createLogger('BINANCE');

interface BinanceMessage {
  e: string;
  s: string;
  p?: string; // trade stream price
  c?: string; // ticker stream close price
}

class BinanceStream {
  private readonly _cfg: BinanceConfig;
  private _ws: WebSocket | null = null;
  private _running = false;
  private _retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(cfg: BinanceConfig) {
    this._cfg = cfg;
  }

  get streamUrl(): string {
    const { wsUrl, symbol, stream } = this._cfg;
    return `${wsUrl}/${symbol}@${stream}`;
  }

  start(): void {
    this._running = true;
    this._connect();
    log.info('start', `Connecting to ${this.streamUrl}`);
  }

  stop(): void {
    this._running = false;
    if (this._retryTimer) clearTimeout(this._retryTimer);
    if (this._ws) {
      this._ws.terminate();
      this._ws = null;
    }
    log.info('stop', 'Disconnected');
  }

  private _connect(): void {
    const ws = new WebSocket(this.streamUrl);
    this._ws = ws;

    ws.on('open', () => {
      log.success('open', `Stream connected – ${this._cfg.symbol.toUpperCase()}`);
    });

    ws.on('message', (raw: WebSocket.RawData) => {
      try {
        const data = JSON.parse(raw.toString()) as BinanceMessage;
        this._handleMessage(data);
      } catch (err) {
        log.warn('message', `Failed to parse message: ${(err as Error).message}`);
      }
    });

    ws.on('error', (err: Error) => {
      log.error('error', err.message);
    });

    ws.on('close', (code: number) => {
      log.warn('close', `Connection closed (code=${code})`);
      if (this._running) this._scheduleReconnect();
    });
  }

  private _handleMessage(data: BinanceMessage): void {
    let price: number | null = null;
    let symbol: string | null = null;

    if (data.e === 'trade' && data.p) {
      price  = parseFloat(data.p);
      symbol = data.s;
    } else if (data.e === '24hrTicker' && data.c) {
      price  = parseFloat(data.c);
      symbol = data.s;
    }

    if (price && !isNaN(price) && symbol) {
      const tick = { symbol, price, timestamp: Date.now() };
      log.debug('tick', `${symbol} $${price.toLocaleString()}`);
      EventBus.emit('price:tick', tick);
    }
  }

  private _scheduleReconnect(): void {
    const delay = this._cfg.reconnectDelayMs;
    log.info('reconnect', `Reconnecting in ${delay}ms…`);
    this._retryTimer = setTimeout(() => {
      if (this._running) this._connect();
    }, delay);
  }
}

export default BinanceStream;
