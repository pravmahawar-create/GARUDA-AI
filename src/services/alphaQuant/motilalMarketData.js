/**
 * 🦅 GARUDA Alpha-Quant: Motilal Oswal (moAPI) First Market Data Router
 *
 * Anti-Fabrication Law:
 * - Always try Motilal Oswal moAPI first for NSE equity/configured index quotes.
 * - Never silently pretend Yahoo Finance data is Motilal Oswal data.
 * - Every returned packet explicitly carries `dataSource`, `isBrokerLive`, and reason if fallback occurred.
 * - Live order placement is NEVER enabled here (MOTILAL_LIVE_ENABLED stays untouched).
 */

const MOTILAL_SYMBOL_TOKENS = Object.freeze({
  'RELIANCE.NS': { exchange: 'NSE', token: '2885', name: 'Reliance Industries' },
  'TCS.NS': { exchange: 'NSE', token: '11536', name: 'Tata Consultancy Services' },
  'HDFCBANK.NS': { exchange: 'NSE', token: '1333', name: 'HDFC Bank' },
  'ICICIBANK.NS': { exchange: 'NSE', token: '4963', name: 'ICICI Bank' },
  'INFY.NS': { exchange: 'NSE', token: '1594', name: 'Infosys' },
  'AXISBANK.NS': { exchange: 'NSE', token: '5900', name: 'Axis Bank' },
  'KOTAKBANK.NS': { exchange: 'NSE', token: '1922', name: 'Kotak Mahindra Bank' },
  'SBIN.NS': { exchange: 'NSE', token: '3045', name: 'State Bank of India' },
  'LT.NS': { exchange: 'NSE', token: '11483', name: 'Larsen & Toubro' },
  'BHARTIARTL.NS': { exchange: 'NSE', token: '10604', name: 'Bharti Airtel' },
  'ITC.NS': { exchange: 'NSE', token: '1660', name: 'ITC' },
  'MARUTI.NS': { exchange: 'NSE', token: '10999', name: 'Maruti Suzuki' },
  'SUNPHARMA.NS': { exchange: 'NSE', token: '3351', name: 'Sun Pharma' },
  'TITAN.NS': { exchange: 'NSE', token: '3506', name: 'Titan' },
  'TATASTEEL.NS': { exchange: 'NSE', token: '3499', name: 'Tata Steel' },
  'BAJFINANCE.NS': { exchange: 'NSE', token: '317', name: 'Bajaj Finance' },
  'M&M.NS': { exchange: 'NSE', token: '2031', name: 'Mahindra & Mahindra' },
  'ADANIPORTS.NS': { exchange: 'NSE', token: '15083', name: 'Adani Ports' }
});

function isMotilalIndexSymbol(symbol, env = process.env) {
  if (!symbol) return false;
  if (typeof symbol === 'object') {
    if (symbol.isIndex === true) return true;
    const rawToken = String(symbol.token ?? symbol.symbolToken ?? symbol.scripcode ?? '').trim();
    const niftyTok = String(env.MOTILAL_NIFTY_TOKEN || '26000').trim();
    const bankTok = String(env.MOTILAL_BANKNIFTY_TOKEN || '26009').trim();
    if (rawToken && (rawToken === niftyTok || rawToken === bankTok)) return true;
    if (symbol.symbol) return isMotilalIndexSymbol(symbol.symbol, env);
    return false;
  }
  const trimmed = String(symbol).trim().toUpperCase();
  return (
    trimmed === '^NSEI' ||
    trimmed === 'NIFTY' ||
    trimmed === 'NIFTY 50' ||
    trimmed === '^NSEBANK' ||
    trimmed === 'BANKNIFTY' ||
    trimmed === 'NIFTY BANK' ||
    trimmed === String(env.MOTILAL_NIFTY_TOKEN || '26000').trim() ||
    trimmed === String(env.MOTILAL_BANKNIFTY_TOKEN || '26009').trim()
  );
}

function isMotilalStrictMode(env = process.env) {
  return String(env.MARKET_DATA_STRICT_BROKER || 'false').toLowerCase() === 'true';
}

function resolveMotilalSymbol(symbol, env = process.env) {
  if (!symbol) return null;

  if (typeof symbol === 'object') {
    const rawToken = symbol.token ?? symbol.symbolToken ?? symbol.scripcode;
    if (rawToken !== undefined && rawToken !== null && String(rawToken).trim() !== '') {
      return {
        exchange: String(symbol.exchange || 'NSE').toUpperCase(),
        token: String(rawToken).trim()
      };
    }
    if (symbol.symbol) {
      return resolveMotilalSymbol(symbol.symbol, env);
    }
    return null;
  }

  const trimmed = String(symbol).trim().toUpperCase();
  if (!trimmed) return null;

  // Optional env-configured index scripcodes (never guess unverified index tokens)
  if (trimmed === '^NSEI' || trimmed === 'NIFTY' || trimmed === 'NIFTY 50') {
    const niftyToken = env.MOTILAL_NIFTY_TOKEN;
    if (niftyToken && String(niftyToken).trim()) {
      return { exchange: String(env.MOTILAL_NIFTY_EXCHANGE || 'NSE').toUpperCase(), token: String(niftyToken).trim() };
    }
    return null;
  }
  if (trimmed === '^NSEBANK' || trimmed === 'BANKNIFTY' || trimmed === 'NIFTY BANK') {
    const bankToken = env.MOTILAL_BANKNIFTY_TOKEN;
    if (bankToken && String(bankToken).trim()) {
      return { exchange: String(env.MOTILAL_BANKNIFTY_EXCHANGE || 'NSE').toUpperCase(), token: String(bankToken).trim() };
    }
    return null;
  }

  if (MOTILAL_SYMBOL_TOKENS[trimmed]) {
    const entry = MOTILAL_SYMBOL_TOKENS[trimmed];
    return { exchange: entry.exchange, token: entry.token };
  }

  const withNs = trimmed.endsWith('.NS') ? trimmed : `${trimmed}.NS`;
  if (MOTILAL_SYMBOL_TOKENS[withNs]) {
    const entry = MOTILAL_SYMBOL_TOKENS[withNs];
    return { exchange: entry.exchange, token: entry.token };
  }

  if (/^\d+$/.test(trimmed)) {
    return { exchange: 'NSE', token: trimmed };
  }

  return null;
}

function extractRawLtp(quoteResponse) {
  if (!quoteResponse || typeof quoteResponse !== 'object') return NaN;
  const candidates = [
    quoteResponse.data?.ltp,
    quoteResponse.data?.LTP,
    quoteResponse.data?.lastTradedPrice,
    Array.isArray(quoteResponse.data) ? quoteResponse.data[0]?.ltp : undefined,
    quoteResponse.ltp,
    quoteResponse.LTP
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return NaN;
}

function extractExchangeTimestampMs(quoteResponse) {
  if (!quoteResponse || typeof quoteResponse !== 'object') return null;
  const row = Array.isArray(quoteResponse.data) ? quoteResponse.data[0] : quoteResponse.data;
  const candidates = [
    row?.exchangeTimestampMs,
    row?.timestampMs,
    row?.exchFeedTime,
    row?.lastTradedTime,
    row?.ltt,
    quoteResponse.timestampMs
  ];
  for (const c of candidates) {
    if (c === undefined || c === null || c === '') continue;
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) {
      // Handle seconds vs milliseconds epoch
      return n < 1e12 ? n * 1000 : n;
    }
    const parsed = Date.parse(String(c));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function parseMotilalLtp(quoteResponse, { unit = process.env.MOTILAL_LTP_UNIT || 'rupees' } = {}) {
  const rawLtp = extractRawLtp(quoteResponse);
  if (!Number.isFinite(rawLtp) || rawLtp <= 0) {
    return { ok: false, price: null, rawLtp: null, unit };
  }
  const normalizedUnit = String(unit || 'rupees').toLowerCase() === 'paise' ? 'paise' : 'rupees';
  const price = normalizedUnit === 'paise' ? Number((rawLtp / 100).toFixed(2)) : Number(rawLtp.toFixed(2));
  return { ok: true, price, rawLtp, unit: normalizedUnit };
}

async function fetchMotilalQuote(symbol, {
  adapter = null,
  ensureAuth = true,
  unit = process.env.MOTILAL_LTP_UNIT || 'rupees',
  env = process.env
} = {}) {
  if (!adapter || typeof adapter.getQuote !== 'function') {
    return {
      ok: false,
      symbol: typeof symbol === 'string' ? symbol : (symbol?.symbol || String(symbol || '')),
      price: null,
      isBrokerLive: false,
      dataSource: 'MOTILAL_NOT_CONFIGURED',
      error: 'MOTILAL_ADAPTER_MISSING'
    };
  }

  const resolved = resolveMotilalSymbol(symbol, env);
  if (!resolved) {
    return {
      ok: false,
      symbol: typeof symbol === 'string' ? symbol : (symbol?.symbol || String(symbol || '')),
      price: null,
      isBrokerLive: false,
      dataSource: 'MOTILAL_UNMAPPED_SYMBOL',
      error: `No verified Motilal scripcode mapping for ${typeof symbol === 'string' ? symbol : JSON.stringify(symbol)}`
    };
  }

  try {
    if (ensureAuth && typeof adapter.ensureAuthenticated === 'function') {
      const auth = await adapter.ensureAuthenticated();
      if (!auth || !auth.authenticated) {
        return {
          ok: false,
          symbol: typeof symbol === 'string' ? symbol : resolved.token,
          exchange: resolved.exchange,
          token: resolved.token,
          price: null,
          isBrokerLive: false,
          dataSource: 'MOTILAL_AUTH_REQUIRED',
          error: (auth && auth.reason) || 'MISSING_MOTILAL_CREDENTIALS'
        };
      }
    }

    const useIndexEndpoint = isMotilalIndexSymbol(symbol, env) && typeof adapter.getIndexQuote === 'function';
    const raw = useIndexEndpoint
      ? await adapter.getIndexQuote(resolved)
      : await adapter.getQuote(resolved);
    // Motilal /rest/report/v3/getindexltpdata returns rupees directly (unlike equity getltpdata which may be paise)
    const effectiveUnit = useIndexEndpoint ? 'rupees' : unit;
    const parsed = parseMotilalLtp(raw, { unit: effectiveUnit });
    if (!parsed.ok) {
      return {
        ok: false,
        symbol: typeof symbol === 'string' ? symbol : resolved.token,
        exchange: resolved.exchange,
        token: resolved.token,
        price: null,
        isBrokerLive: false,
        dataSource: 'MOTILAL_EMPTY_LTP',
        error: 'Motilal response missing valid positive LTP'
      };
    }

    const exchangeTimestampMs = extractExchangeTimestampMs(raw);
    return {
      ok: true,
      symbol: typeof symbol === 'string' ? symbol : resolved.token,
      exchange: resolved.exchange,
      token: resolved.token,
      price: parsed.price,
      rawLtp: parsed.rawLtp,
      unit: parsed.unit,
      isBrokerLive: true,
      dataSource: 'MOTILAL_MOAPI',
      provider: 'Motilal Oswal moAPI',
      exchangeTimestampMs,
      timestampMs: exchangeTimestampMs || Date.now(),
      fetchedAtMs: Date.now()
    };
  } catch (err) {
    return {
      ok: false,
      symbol: typeof symbol === 'string' ? symbol : resolved.token,
      exchange: resolved.exchange,
      token: resolved.token,
      price: null,
      isBrokerLive: false,
      dataSource: 'MOTILAL_ERROR',
      error: err.message
    };
  }
}

function formatDataSourceLabel(dataSource) {
  switch (String(dataSource || '').toUpperCase()) {
    case 'MOTILAL_MOAPI':
      return 'Motilal Oswal moAPI (LIVE)';
    case 'YAHOO_FINANCE_FALLBACK':
      return 'Yahoo Finance FALLBACK (Not Motilal)';
    case 'YAHOO_FINANCE_V8':
    case 'YAHOO_REALTIME':
      return 'Yahoo Finance (Not Motilal)';
    case 'MOTILAL_UNAVAILABLE':
    case 'MOTILAL_AUTH_REQUIRED':
    case 'MOTILAL_NOT_CONFIGURED':
    case 'MOTILAL_UNMAPPED_SYMBOL':
    case 'MOTILAL_ERROR':
      return 'Motilal Feed Unavailable';
    default:
      return dataSource || 'UNKNOWN_SOURCE';
  }
}

function shortSourceTag(dataSource) {
  const s = String(dataSource || '').toUpperCase();
  if (s === 'MOTILAL_MOAPI') return 'MOTILAL';
  if (s.includes('YAHOO')) return 'YAHOO FALLBACK';
  if (s.includes('MOTILAL')) return 'MOTILAL UNAVAILABLE';
  return s || 'UNKNOWN';
}

function hasMotilalConfig(env = process.env) {
  return Boolean(env.MOTILAL_API_KEY && env.MOTILAL_CLIENT_CODE);
}

module.exports = {
  MOTILAL_SYMBOL_TOKENS,
  isMotilalIndexSymbol,
  isMotilalStrictMode,
  resolveMotilalSymbol,
  parseMotilalLtp,
  fetchMotilalQuote,
  formatDataSourceLabel,
  shortSourceTag,
  hasMotilalConfig
};
