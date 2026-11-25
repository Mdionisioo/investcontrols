// Ids únicos da CoinGecko para nomes/tickers comuns (evita confusão entre moedas com o mesmo símbolo).
export const COINGECKO_ALIASES: Record<string, string> = {
  BITCOIN: 'bitcoin', BTC: 'bitcoin',
  ETHEREUM: 'ethereum', ETHERIUM: 'ethereum', ETH: 'ethereum',
  SOLANA: 'solana', SOL: 'solana',
  CARDANO: 'cardano', ADA: 'cardano',
  CHAINLINK: 'chainlink', LINK: 'chainlink',
  'SHIBA INU': 'shiba-inu', SHIB: 'shiba-inu',
  DECENTRALAND: 'decentraland', MANA: 'decentraland',
  MDT: 'measurable-data-token', 'MEASURABLE DATA TOKEN': 'measurable-data-token',
  POLYGON: 'polygon-ecosystem-token', POL: 'polygon-ecosystem-token', 'MATIC/POL': 'polygon-ecosystem-token', MATIC: 'polygon-ecosystem-token',
  RIPPLE: 'ripple', XRP: 'ripple',
};

export function coingeckoIdFor(nameOrSymbol: string): string | null {
  return COINGECKO_ALIASES[nameOrSymbol.trim().toUpperCase()] ?? null;
}
