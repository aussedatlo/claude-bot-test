import https from 'https';
import { createLogger } from '../../utils/logger';
import type { MarketInfo } from '../../types';

const log = createLogger('PM-CLIENT');

const GAMMA_API = 'gamma-api.polymarket.com';

interface GammaMarket {
  conditionId: string;
  slug:         string;
  question:     string;
  active:       boolean;
  closed:       boolean;
  clobTokenIds: string[] | string;
  endDate:      string;
}

class PolymarketClient {
  async findBtc5MinMarket(): Promise<MarketInfo> {
    log.info('find', 'Searching for active BTC 5-min prediction market…');

    const bySlug = await this._searchBySlug('btc-up-or-down-5-minutes');
    const direct = bySlug.find(m => this._isBtc5Min(m) && this._isActive(m));
    if (direct) return this._extractMarket(direct);

    log.debug('find', 'Exact slug miss – falling back to keyword search');
    const byCrypto = await this._searchCryptoMarkets();
    const keyword  = byCrypto
      .filter(m => this._isBtc5Min(m) && this._isActive(m))
      .sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());

    if (keyword.length > 0) return this._extractMarket(keyword[0]);

    throw new Error('No active BTC 5-minute up/down market found on Polymarket.');
  }

  private _isActive(market: GammaMarket): boolean {
    return market.active === true && market.closed === false;
  }

  private _isBtc5Min(market: GammaMarket): boolean {
    const text   = `${market.slug ?? ''} ${market.question ?? ''}`.toLowerCase();
    const hasBtc  = text.includes('btc') || text.includes('bitcoin');
    const has5min = text.includes('5-min') || text.includes('5 min') || text.includes('5min');
    const hasDir  = text.includes('up') || text.includes('down') || text.includes('higher') || text.includes('lower');
    return hasBtc && has5min && hasDir;
  }

  private _extractMarket(market: GammaMarket): MarketInfo {
    const raw    = market.clobTokenIds;
    const tokens = typeof raw === 'string' ? (JSON.parse(raw) as string[]) : raw;

    const result: MarketInfo = {
      conditionId: market.conditionId,
      yesTokenId:  tokens?.[0] ?? '',
      noTokenId:   tokens?.[1] ?? '',
      slug:        market.slug,
      question:    market.question,
      endDate:     market.endDate,
    };

    log.success('found', `"${result.question}"`);
    log.info('found',  `slug=${result.slug} | ends=${result.endDate}`);
    log.debug('found', `conditionId=${result.conditionId}`);
    log.debug('found', `YES=${result.yesTokenId}`);
    log.debug('found', `NO =${result.noTokenId}`);

    return result;
  }

  private async _searchBySlug(slug: string): Promise<GammaMarket[]> {
    try {
      const data = await this._get(`/markets?slug=${encodeURIComponent(slug)}&active=true&closed=false`);
      return Array.isArray(data) ? (data as GammaMarket[]) : [];
    } catch (err) {
      log.warn('search', `Slug search failed: ${(err as Error).message}`);
      return [];
    }
  }

  private async _searchCryptoMarkets(): Promise<GammaMarket[]> {
    try {
      const data = await this._get('/markets?active=true&closed=false&tag_slug=crypto&limit=100');
      return Array.isArray(data) ? (data as GammaMarket[]) : [];
    } catch (err) {
      log.warn('search', `Crypto market search failed: ${(err as Error).message}`);
      return [];
    }
  }

  private _get(path: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: GAMMA_API,
          path,
          method:   'GET',
          headers:  { Accept: 'application/json', 'User-Agent': 'polymarket-arb-cli/1.0' },
          timeout:  10_000,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            try {
              const body = Buffer.concat(chunks).toString();
              if (res.statusCode !== 200) {
                reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 120)}`));
                return;
              }
              resolve(JSON.parse(body));
            } catch (err) {
              reject(new Error(`JSON parse error: ${(err as Error).message}`));
            }
          });
        },
      );

      req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out')); });
      req.on('error',   (err) => reject(err));
      req.end();
    });
  }
}

export default PolymarketClient;
