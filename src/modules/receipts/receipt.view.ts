const rp = new Intl.NumberFormat('id-ID');
export const money = (n: number | bigint) => `Rp${rp.format(Number(n))}`;

export interface ReceiptData {
  receiptNo: string;
  status: string;
  occurredAt: Date;
  tenantName: string;
  outletName: string;
  outletAddress: string | null;
  outletPhone: string | null;
  footer: string | null;
  timezone: string;
  items: { name: string; variantName: string | null; qty: number; unitPrice: number; discount: number; lineTotal: number; modifiers: string[]; note: string | null }[];
  subtotal: number;
  discountTotal: number;
  serviceTotal: number;
  taxTotal: number;
  taxInclusive: boolean;
  roundingTotal: number;
  total: number;
  payments: { method: string; amount: number; cashReceived: number | null; changeGiven: number | null; reference: string | null }[];
}

const METHOD: Record<string, string> = { CASH: 'Tunai', QRIS: 'QRIS', CARD: 'Kartu (EDC)', OTHER: 'Lainnya' };

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function when(d: Date, timezone: string) {
  try {
    return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(d);
  } catch {
    return d.toISOString();
  }
}

/** Teks polos untuk WhatsApp/email (tanpa HTML). */
export function receiptText(r: ReceiptData, url: string): string {
  const L: string[] = [`*${r.outletName}*`, `Struk ${r.receiptNo}`, when(r.occurredAt, r.timezone), ''];
  for (const i of r.items) {
    L.push(`${i.qty}x ${i.name}${i.variantName ? ` (${i.variantName})` : ''}  ${money(i.lineTotal)}`);
  }
  L.push('');
  if (r.discountTotal) L.push(`Diskon: -${money(r.discountTotal)}`);
  if (r.serviceTotal) L.push(`Service: ${money(r.serviceTotal)}`);
  if (r.taxTotal) L.push(`Pajak${r.taxInclusive ? ' (termasuk)' : ''}: ${money(r.taxTotal)}`);
  L.push(`*Total: ${money(r.total)}*`);
  for (const p of r.payments) L.push(`${METHOD[p.method] ?? p.method}: ${money(p.amount)}`);
  if (r.status === 'REFUNDED') L.push('', '(Transaksi ini sudah di-refund)');
  L.push('', `Struk lengkap: ${url}`);
  if (r.footer) L.push('', r.footer);
  return L.join('\n');
}

/** Halaman struk publik. Semua teks dari database di-escape; tanpa script. */
export function receiptHtml(r: ReceiptData): string {
  const row = (a: string, b: string, cls = '') => `<tr class="${cls}"><td>${esc(a)}</td><td class="n">${esc(b)}</td></tr>`;
  const items = r.items
    .map((i) => {
      const sub = [...i.modifiers, ...(i.note ? [`Catatan: ${i.note}`] : [])].map((m) => `<div class="s">${esc(m)}</div>`).join('');
      const name = `${esc(i.name)}${i.variantName ? ` (${esc(i.variantName)})` : ''}`;
      const disc = i.discount ? `<div class="s">Diskon -${esc(money(i.discount))}</div>` : '';
      return `<tr><td>${i.qty} x ${name}<div class="s">@ ${esc(money(i.unitPrice))}</div>${sub}${disc}</td><td class="n">${esc(money(i.lineTotal))}</td></tr>`;
    })
    .join('');
  const sums = [
    row('Subtotal', money(r.subtotal)),
    r.discountTotal ? row('Diskon', `-${money(r.discountTotal)}`) : '',
    r.serviceTotal ? row('Service', money(r.serviceTotal)) : '',
    r.taxTotal ? row(r.taxInclusive ? 'Pajak (termasuk)' : 'Pajak', money(r.taxTotal)) : '',
    r.roundingTotal ? row('Pembulatan', money(r.roundingTotal)) : '',
    row('Total', money(r.total), 'b'),
  ].join('');
  const pays = r.payments
    .map((p) => {
      const lines = [row(METHOD[p.method] ?? p.method, money(p.amount))];
      if (p.cashReceived != null) lines.push(row('Diterima', money(p.cashReceived)), row('Kembali', money(p.changeGiven ?? 0)));
      if (p.reference) lines.push(row('Ref.', p.reference));
      return lines.join('');
    })
    .join('');
  const banner = r.status === 'REFUNDED' ? '<p class="r">Transaksi ini sudah di-refund</p>' : '';
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Struk ${esc(r.receiptNo)}</title>
<style>body{font:14px/1.4 ui-monospace,Menlo,monospace;background:#f3f3f3;margin:0;padding:16px}
.c{max-width:380px;margin:0 auto;background:#fff;padding:20px;border-radius:8px}h1{font-size:16px;margin:0;text-align:center}
.m{text-align:center;color:#555;font-size:12px}table{width:100%;border-collapse:collapse;margin:8px 0}td{padding:2px 0;vertical-align:top}
.n{text-align:right;white-space:nowrap;padding-left:12px}.s{color:#666;font-size:12px}.b td{font-weight:700;border-top:1px dashed #999;padding-top:6px}
hr{border:0;border-top:1px dashed #999}.r{background:#fde8e8;color:#9b1c1c;text-align:center;padding:6px;border-radius:4px}</style></head>
<body><div class="c"><h1>${esc(r.outletName)}</h1>
<div class="m">${r.outletAddress ? `${esc(r.outletAddress)}<br>` : ''}${r.outletPhone ? `${esc(r.outletPhone)}<br>` : ''}</div>
<hr><div class="m">${esc(r.receiptNo)}<br>${esc(when(r.occurredAt, r.timezone))}</div>${banner}<table>${items}</table><hr>
<table>${sums}</table><hr><table>${pays}</table>${r.footer ? `<hr><div class="m">${esc(r.footer)}</div>` : ''}</div></body></html>`;
}
