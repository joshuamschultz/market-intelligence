// FRED (Federal Reserve Bank of St. Louis) series reader.
// Without a key it uses the public graph CSV download; with FRED_API_KEY it uses the documented JSON API.
import { get } from 'node:https';

// Some Node builds negotiate HTTP/2 with FRED's CDN and get reset streams, so fall back to a plain HTTP/1.1 request.
// No custom headers: the CDN stalls some header combinations.
export function http1Fetch(url, { signal, maxBytes = 50 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const request = get(String(url), { signal }, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        resolve(http1Fetch(new URL(response.headers.location, url), { signal, maxBytes }));
        return;
      }
      const chunks = []; let size = 0;
      response.on('data', (chunk) => { size += chunk.length; if (size > maxBytes) request.destroy(new Error('Response too large')); else chunks.push(chunk); });
      response.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({ ok: response.statusCode >= 200 && response.statusCode < 300, status: response.statusCode, text: async () => body, json: async () => JSON.parse(body) });
      });
      response.on('error', reject);
    });
    request.on('error', reject);
  });
}

export async function publicFetch(url, options) {
  try { return await fetch(url, options); }
  catch (error) {
    if (options?.signal?.aborted) throw error;
    return http1Fetch(url, options);
  }
}

const graphUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv';
const apiUrl = 'https://api.stlouisfed.org/fred/series/observations';

export function parseFredCsv(text) {
  const lines = String(text).trim().split(/\r?\n/);
  if (!/^(observation_date|DATE),/i.test(lines[0] || '')) throw new Error('Response is not a FRED series');
  const rows = [];
  for (const line of lines.slice(1)) {
    const [date, raw] = line.split(',');
    const value = Number(raw);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && raw !== '.' && raw !== '' && Number.isFinite(value)) rows.push({ date, value });
  }
  return rows;
}

export async function fetchFredSeries(id, { from, apiKey = process.env.FRED_API_KEY, fetcher = publicFetch, timeout = 30_000 } = {}) {
  if (!/^[A-Z0-9_]+$/i.test(id)) throw new Error(`Invalid FRED series id ${id}`);
  if (apiKey) {
    const url = new URL(apiUrl);
    url.search = new URLSearchParams({ series_id: id, api_key: apiKey, file_type: 'json', ...(from && { observation_start: from }) });
    const response = await fetcher(url, { signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw new Error(`FRED ${id} request failed (HTTP ${response.status})`);
    const body = await response.json();
    return (body.observations || []).flatMap(({ date, value }) => value === '.' || !Number.isFinite(Number(value)) ? [] : [{ date, value: Number(value) }]);
  }
  const url = `${graphUrl}?id=${encodeURIComponent(id)}${from ? `&cosd=${from}` : ''}`;
  const response = await fetcher(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`FRED ${id} request failed (HTTP ${response.status})`);
  return parseFredCsv(await response.text());
}
