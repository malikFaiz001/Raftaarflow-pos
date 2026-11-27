// src/services/receiptService.js
import { Platform, NativeModules, Share } from 'react-native';

export const escapeHtml = (str) => {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
};

const sanitizeLogoUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (/^(https?:\/\/|\/uploads\/|data:image\/)/i.test(trimmed)) {
    return escapeHtml(trimmed);
  }
  return '';
};

export const generate58mmReceiptHtml = (sale, shopSettings = {}) => {
  const shopName = escapeHtml((shopSettings.shop_name || sale.shop_name || 'Retail POS').toUpperCase());
  const shopAddress = escapeHtml(shopSettings.shop_address || '');
  const phoneNumber = escapeHtml(shopSettings.phone_number || '');
  const taxInfo = escapeHtml(shopSettings.tax_info || 'Tax Inclusive Flat Rate');
  const saleNumber = escapeHtml(sale.sale_number || `SALE-${Date.now()}`);
  const logoUrl = sanitizeLogoUrl(shopSettings.logo_url);
  const dateStr = new Date(sale.created_at || Date.now()).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = new Date(sale.created_at || Date.now()).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const items = sale.items || [];
  const totalAmount = Number(sale.total_amount || 0).toFixed(2);
  const cashReceived = Number(sale.cash_received || totalAmount).toFixed(2);
  const changeDue = Number(sale.change_due || 0).toFixed(2);

  const itemRows = items
    .map((it) => {
      const item = it.item || it;
      const baseName = item.name || it.item_name || 'Item';
      const variantSuffix = it.variant_name_snapshot ? ` (${it.variant_name_snapshot})` : '';
      const name = escapeHtml(`${baseName}${variantSuffix}`);
      const qty = it.qty !== undefined && it.qty !== null ? it.qty : (it.quantity || 1);
      const unitPriceNum = Number(it.finalPrice || it.unit_sale_price || it.unit_sale_price_snapshot || 0);
      const unitPrice = unitPriceNum.toFixed(2);
      const lineTotalNum = it.line_total !== undefined && it.line_total !== null
        ? Number(it.line_total)
        : Number(qty * unitPriceNum);
      const lineTotal = lineTotalNum.toFixed(2);
      const desc = escapeHtml(it.billDescription || it.bill_description || '');
      return `
        <div style="margin-bottom: 3px;">
          <div style="display: flex; justify-content: space-between; font-size: 11px;">
            <span style="font-weight: 600;">${qty}× ${name} @ ${unitPrice}</span>
            <span>Rs. ${lineTotal}</span>
          </div>
          ${desc ? `<div style="font-size: 9px; color: #555; font-style: italic;">↳ ${desc}</div>` : ''}
        </div>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Receipt #${saleNumber}</title>
  <style>
    @page { size: 58mm auto; margin: 2mm; }
    body {
      font-family: 'Courier New', Courier, monospace;
      width: 52mm;
      margin: 0 auto;
      padding: 2mm 0;
      color: #000;
      font-size: 11px;
      line-height: 1.25;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .divider { border-top: 1px dashed #000; margin: 4px 0; }
    .row { display: flex; justify-content: space-between; }
    .title { font-size: 13px; font-weight: 900; letter-spacing: 0.5px; }
    .footer { font-size: 9px; text-align: center; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="center">
    ${logoUrl ? `<div style="margin-bottom: 6px;"><img src="${logoUrl}" style="max-height: 48px; max-width: 48mm;" /></div>` : ''}
    <div class="title">${shopName}</div>
    ${shopAddress ? `<div>${shopAddress}</div>` : ''}
    ${phoneNumber ? `<div>${phoneNumber}</div>` : ''}
    <div>${taxInfo}</div>
  </div>
  <div class="divider"></div>
  <div class="row">
    <span>Bill: #${saleNumber}</span>
    <span>${dateStr} • ${timeStr}</span>
  </div>
  <div class="divider"></div>
  ${itemRows}
  <div class="divider"></div>
  <div class="row bold" style="font-size: 12px;">
    <span>TOTAL</span>
    <span>Rs. ${totalAmount}</span>
  </div>
  <div class="row" style="margin-top: 2px;">
    <span>CASH RECEIVED</span>
    <span>Rs. ${cashReceived}</span>
  </div>
  <div class="row bold">
    <span>CHANGE RETURNED</span>
    <span>Rs. ${changeDue}</span>
  </div>
  <div class="divider"></div>
  <div class="footer">
    <div class="bold">WWW.BITNEKA.COM</div>
    <div>Product by Bitneka Technologies</div>
  </div>
</body>
</html>`;
};

export const generate58mmReceiptText = (sale, shopSettings = {}) => {
  const shopName = (shopSettings.shop_name || sale.shop_name || 'Retail POS').toUpperCase();
  const shopAddress = shopSettings.shop_address || '';
  const phoneNumber = shopSettings.phone_number || '';
  const saleNumber = sale.sale_number || `SALE-${Date.now()}`;
  const dateStr = new Date(sale.created_at || Date.now()).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = new Date(sale.created_at || Date.now()).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const items = sale.items || [];
  const totalAmount = Number(sale.total_amount || 0).toFixed(2);
  const cashReceived = Number(sale.cash_received || totalAmount).toFixed(2);
  const changeDue = Number(sale.change_due || 0).toFixed(2);

  const lines = [shopName];
  if (shopAddress) lines.push(shopAddress);
  if (phoneNumber) lines.push(phoneNumber);
  lines.push('--------------------------------');
  lines.push(`Bill: #${saleNumber}`);
  lines.push(`Date: ${dateStr} ${timeStr}`);
  lines.push('--------------------------------');

  items.forEach((it) => {
    const item = it.item || it;
    const baseName = item.name || it.item_name || 'Item';
    const variantSuffix = it.variant_name_snapshot ? ` (${it.variant_name_snapshot})` : '';
    const name = `${baseName}${variantSuffix}`;
    const qty = it.qty !== undefined && it.qty !== null ? it.qty : (it.quantity || 1);
    const unitPriceNum = Number(it.finalPrice || it.unit_sale_price || it.unit_sale_price_snapshot || 0);
    const lineTotalNum = it.line_total !== undefined && it.line_total !== null
      ? Number(it.line_total)
      : Number(qty * unitPriceNum);
    lines.push(`${qty}x ${name}  Rs. ${lineTotalNum.toFixed(2)}`);
    if (it.billDescription || it.bill_description) {
      lines.push(`  ↳ ${it.billDescription || it.bill_description}`);
    }
  });

  lines.push('--------------------------------');
  lines.push(`TOTAL: Rs. ${totalAmount}`);
  lines.push(`Cash Tendered: Rs. ${cashReceived}`);
  lines.push(`Change Returned: Rs. ${changeDue}`);
  lines.push('--------------------------------');
  lines.push('WWW.BITNEKA.COM');
  lines.push('Product by Bitneka Technologies');

  return lines.join('\n');
};

/**
 * Print receipt using Android Native PrintManager (which defaults to Save as PDF
 * when no printer is connected), or falls back to React Native Share sheet.
 */
export const printOrShareReceipt = async (sale, shopSettings = {}) => {
  const html = generate58mmReceiptHtml(sale, shopSettings);
  const jobName = `Receipt_${sale.sale_number || Date.now()}`;

  if (Platform.OS === 'android' && NativeModules.FileSaver?.printHtmlReceipt) {
    try {
      await NativeModules.FileSaver.printHtmlReceipt(jobName, html);
      return { success: true, method: 'print_dialog' };
    } catch (printErr) {
      console.warn('Native PrintManager dialog error, falling back to Share:', printErr);
    }
  }

  // Fallback to native share sheet
  const receiptText = generate58mmReceiptText(sale, shopSettings);
  try {
    await Share.share({
      title: `Receipt #${sale.sale_number || ''}`,
      message: receiptText,
    });
    return { success: true, method: 'share' };
  } catch (shareErr) {
    console.warn('Share error:', shareErr);
    throw shareErr;
  }
};
