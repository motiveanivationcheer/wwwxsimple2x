export function formatBnb(amount: number | string | null | undefined, maxDecimals: number = 6): string {
  const num = Number(amount || 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `${safe.toLocaleString('en-US', {
    minimumFractionDigits: safe > 0 && safe < 0.01 ? Math.min(6, maxDecimals) : 4,
    maximumFractionDigits: maxDecimals,
  })} BNB`;
}

export function formatUsd(amount: number | string | null | undefined): string {
  const num = Number(amount || 0);
  const safe = Number.isFinite(num) ? num : 0;
  if (safe > 0 && safe < 0.01) {
    return `$${safe.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 6 })}`;
  }
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCompactUsd(amount: number | string | null | undefined): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num) || num <= 0) return '—';
  if (num >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(2)}K`;
  return formatUsd(num);
}

export function formatTokenQty(amount: number | string | null | undefined, symbol?: string): string {
  const num = Number(amount || 0);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: safe < 1 ? 6 : 4,
  });
  return symbol ? `${formatted} ${symbol}` : formatted;
}

export function shortAddress(address?: string | null): string {
  if (!address) return 'Not Connected';
  const s = String(address).trim();
  if (s.length < 12) return s;
  return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

export function formatReceiptDate(isoOrDate?: string | Date | null): string {
  if (!isoOrDate) return new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
  return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatFiat(amount: number | string | null | undefined, currency: string = 'NGN'): string {
  const num = Number(amount || 0);
  const safe = Number.isFinite(num) ? num : 0;
  const code = String(currency || 'NGN').toUpperCase();
  const symMap: Record<string, string> = {
    NGN: '₦',
    USD: '$',
    GBP: '£',
    EUR: '€',
    GHS: 'GH₵',
    ZAR: 'R',
    CAD: 'C$',
    KES: 'KSh ',
    INR: '₹',
    AUD: 'A$',
    JPY: '¥',
  };
  const prefix = symMap[code] || `${code} `;
  const decimals = code === 'JPY' || code === 'UGX' || code === 'RWF' ? 0 : 2;
  return `${prefix}${safe.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatNgn(amount: number | string | null | undefined): string {
  return formatFiat(amount, 'NGN');
}

// Legacy alias kept only for non-breaking imports during incremental view updates
export const formatNaira = formatBnb;
