import WebSocket from 'ws';
import EventBus from '../../utils/EventBus';
import { createLogger } from '../../utils/logger';
import type { PolymarketConfig } from '../../types';

const log = createLogger('POLYMARKET');

interface WsMessage {
  event_type: string;
  asset_id:   string;
  asks:       Array<{ price: string }>;
  bids:       Array<{ price: string }>;
}

class PolymarketStream {
  private readonly _cfg: PolymarketConfig;
  private _ws: WebSocket | null = null;
  private _running = false;
  private _retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(cfg: PolymarketConfig) {
    this._cfg = cfg;
  }

  start(): void {
    this._running = true;
    log.info('start', `Connecting to Polymarket WS – market ${this._cfg.marketConditionId}`);
    this._connect();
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
    const ws = new WebSocket(this._cfg.wsUrl);
    this._ws = ws;

    ws.on('open', () => {
      log.success('open', 'Polymarket WS connected');
      this._subscribe(ws);
    });

    ws.on('message', (raw: WebSocket.RawData) => {
      try {
        const messages = JSON.parse(raw.toString()) as unknown;
        const list = Array.isArray(messages) ? messages : [messages];
        for (const msg of list) this._handleMessage(msg as WsMessage);
      } catch (err) {
        log.warn('message', `Parse error: ${(err as Error).message}`);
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

  private _subscribe(ws: WebSocket): void {
    const { marketConditionId, yesTokenId, noTokenId } = this._cfg;
    const payload = {
      auth:       {},
      type:       'Market',
      markets:    [marketConditionId],
      assets_ids: [yesTokenId, noTokenId].filter(Boolean),
    };
    ws.send(JSON.stringify(payload));
    log.info('subscribe', JSON.stringify(payload));
  }

  private _handleMessage(msg: WsMessage): void {
    if (!msg?.event_type) return;
    if (msg.event_type === 'book' || msg.event_type === 'price_change') {
      const book = this._parseBook(msg);
      if (book) {
        log.debug('book', `YES ask=${book.yes.bestAsk} NO ask=${book.no.bestAsk}`);
        EventBus.emit('polymarket:book', book);
      }
    }
  }

  private _parseBook(msg: WsMessage) {
    const { asset_id, asks = [], bids = [] } = msg;
    const bestAsk = asks.length ? parseFloat(asks[0].price) : null;
    const bestBid = bids.length ? parseFloat(bids[bids.length - 1].price) : null;
    const isYes   = asset_id === this._cfg.yesTokenId;
    const slot    = { bestBid, bestAsk };

    return {
      marketId:  this._cfg.marketConditionId,
      yes: isYes ? slot : { bestBid: null, bestAsk: null },
      no:  isYes ? { bestBid: null, bestAsk: null } : slot,
      timestamp: Date.now(),
    };
  }

  private _scheduleReconnect(): void {
    const delay = this._cfg.reconnectDelayMs;
    log.info('reconnect', `Reconnecting in ${delay}ms…`);
    this._retryTimer = setTimeout(() => {
      if (this._running) this._connect();
    }, delay);
  }
}

export default PolymarketStream;
