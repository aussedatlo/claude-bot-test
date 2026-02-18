'use strict';

const https            = require('https');
const { createLogger } = require('../../utils/logger');

const log = createLogger('PM-CLIENT');

const GAMMA_API = 'gamma-api.polymarket.com';

/**
 * Thin HTTP client for the Polymarket Gamma REST API.
 *
 * Responsibilities:
 *   - Find the currently active BTC up/down 5-minute market
 *   - Extract conditionId + YES/NO CLOB token IDs
 *
 * Slug patterns Polymarket uses for recurring BTC 5-min markets:
 *   btc-up-or-down-5-minutes
 *   btc-up-or-down-5-min-<date-suffix>
 */
class PolymarketClient {
  // ── Public API ──────────────────────────────────────────────────────────────

  /**
   * Find the active BTC up/down 5-minute prediction market.
   *
   * @returns {Promise<{conditionId: string, yesTokenId: string, noTokenId: string, slug: string, question: string}>}
   * @throws  if no active market is found
   */
  async findBtc5MinMarket() {
    log.info('find', 'Searching for active BTC 5-min prediction market…');

    // Strategy 1: exact known slug
    const bySlug = await this._searchBySlug('btc-up-or-down-5-minutes');
    const direct = bySlug.find(m => this._isBtc5Min(m) && this._isActive(m));
    if (direct) return this._extractMarket(direct);

    // Strategy 2: broader keyword search across active crypto markets
    log.debug('find', 'Exact slug miss – falling back to keyword search');
    const byCrypto = await this._searchCryptoMarkets();
    const keyword  = byCrypto
      .filter(m => this._isBtc5Min(m) && this._isActive(m))
      // prefer markets closing soonest (most relevant)
      .sort((a, b) => new Date(a.endDate) - new Date(b.endDate));

    if (keyword.length > 0) return this._extractMarket(keyword[0]);

    throw new Error(
      'No active BTC 5-minute up/down market found on Polymarket. ' +
      'Use --market-id / --yes-token / --no-token to specify one manually, ' +
      'or run without --market-id to use simulation mode.',
    );
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  _isActive(market) {
    return market.active === true && market.closed === false;
  }

  /**
   * Match markets that are BTC price up/down prediction over ~5 minutes.
   * Checks slug and question text (case-insensitive).
   */
  _isBtc5Min(market) {
    const text = `${market.slug || ''} ${market.question || ''}`.toLowerCase();
    const hasBtc  = text.includes('btc') || text.includes('bitcoin');
    const has5min = text.includes('5-min') || text.includes('5 min') || text.includes('5min');
    const hasDir  = text.includes('up') || text.includes('down') || text.includes('higher') || text.includes('lower');
    return hasBtc && has5min && hasDir;
  }

  _extractMarket(market) {
    const tokenIds = market.clobTokenIds;
    // clobTokenIds: JSON string or array – handle both
    const tokens = typeof tokenIds === 'string' ? JSON.parse(tokenIds) : tokenIds;

    const result = {
      conditionId: market.conditionId,
      yesTokenId:  tokens?.[0] ?? '',
      noTokenId:   tokens?.[1] ?? '',
      slug:        market.slug,
      question:    market.question,
      endDate:     market.endDate,
    };

    log.success(
      'found',
      `"${result.question}"`,
    );
    log.info('found', `slug=${result.slug} | ends=${result.endDate}`);
    log.debug('found', `conditionId=${result.conditionId}`);
    log.debug('found', `YES=${result.yesTokenId}`);
    log.debug('found', `NO =${result.noTokenId}`);

    return result;
  }

  // ── HTTP helpers ────────────────────────────────────────────────────────────

  async _searchBySlug(slug) {
    try {
      const data = await this._get(`/markets?slug=${encodeURIComponent(slug)}&active=true&closed=false`);
      return Array.isArray(data) ? data : [];
    } catch (err) {
      log.warn('search', `Slug search failed: ${err.message}`);
      return [];
    }
  }

  async _searchCryptoMarkets() {
    try {
      // Fetch active crypto markets; limit=100 to get a wide set
      const data = await this._get('/markets?active=true&closed=false&tag_slug=crypto&limit=100');
      return Array.isArray(data) ? data : [];
    } catch (err) {
      log.warn('search', `Crypto market search failed: ${err.message}`);
      return [];
    }
  }

  /**
   * Simple HTTPS GET returning parsed JSON.
   * @param {string} path
   * @returns {Promise<any>}
   */
  _get(path) {
    return new Promise((resolve, reject) => {
      const options = {
        hostname: GAMMA_API,
        path,
        method: 'GET',
        headers: {
          'Accept':     'application/json',
          'User-Agent': 'polymarket-arb-cli/1.0',
        },
        timeout: 10_000,
      };

      const req = https.request(options, (res) => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          try {
            const body = Buffer.concat(chunks).toString();
            if (res.statusCode !== 200) {
              reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 120)}`));
              return;
            }
            resolve(JSON.parse(body));
          } catch (err) {
            reject(new Error(`JSON parse error: ${err.message}`));
          }
        });
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timed out'));
      });

      req.on('error', (err) => reject(err));
      req.end();
    });
  }
}

module.exports = PolymarketClient;
