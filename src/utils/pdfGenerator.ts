import { InvoiceRecord, Order } from '../types';
import { formatProductNameWithVariant, formatProductReference } from './productDisplay';
import { formatInvoiceDate } from './formatInvoiceDate';
import { amountInFrenchWords } from './frenchAmountInWords';
import { calculateInvoiceTaxAmounts } from './invoiceTax';
import { getOrderPaidAmount, getOrderRemainingBalance } from './orderFinance';

export const formatPdfAmount = (amount: number): string =>
  `${Number.isFinite(amount) ? Math.round(amount) : 0}`.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export const normalizePdfText = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFC')
    .replace(/\uFFFD/g, '')
    .replace(/[\u00a0\u202f\u2007\u2009]/g, ' ')
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE');

function formatConcisePdfAddress(addressValue: unknown, cityValue: unknown): string {
  const city = String(cityValue || '').trim();
  const addressParts = String(addressValue || '').split(/[·,;|]+/).map((part) => part.trim()).filter(Boolean);
  const usefulParts = addressParts.filter((part) => {
    const normalized = part.toLocaleLowerCase('fr');
    return normalized !== 'gabon'
      && normalized !== city.toLocaleLowerCase('fr')
      && !/^zone\s*\d+/i.test(part)
      && !/^\d+\s*(?:er|e|ème)\s+arrondissement/i.test(part)
      && !/^rep[eè]re\s*:?/i.test(part);
  });
  const conciseAddress = usefulParts.join(', ');
  if (city && conciseAddress && !conciseAddress.toLocaleLowerCase('fr').includes(city.toLocaleLowerCase('fr'))) {
    return `${conciseAddress}, ${city}`;
  }
  return conciseAddress || city || 'Non renseignée';
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error("Le fichier PDF n'a pas pu être préparé pour son téléchargement."));
    };
    reader.onerror = () => reject(reader.error || new Error('Lecture du PDF impossible.'));
    reader.readAsDataURL(blob);
  });
}

export async function loadBrandLogoDataUrl(): Promise<string | null> {
  try {
    const response = await fetch('/gloryday-logo-transparent.png', { cache: 'force-cache' });
    if (!response.ok) return null;
    return await readBlobAsDataUrl(await response.blob());
  } catch {
    return null;
  }
}

export function createPdfObjectUrl(dataUrl: string): string {
  if (dataUrl.startsWith('blob:')) {
    return dataUrl;
  }
  const separatorIndex = dataUrl.indexOf(',');
  if (separatorIndex < 0 || !dataUrl.slice(0, separatorIndex).includes(';base64')) {
    throw new Error("Le bon PDF n'est pas dans un format téléchargeable.");
  }

  const binary = window.atob(dataUrl.slice(separatorIndex + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

export function triggerPdfBlobDownload(blobOrDataUrl: Blob | string, filename: string): void {
  const objectUrl =
    typeof blobOrDataUrl === 'string'
      ? createPdfObjectUrl(blobOrDataUrl)
      : URL.createObjectURL(blobOrDataUrl);

  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

async function createJsPdfInstance() {
  const mod: any = await import('jspdf');
  const JsPdfConstructor = mod.jsPDF || mod.default;
  if (typeof JsPdfConstructor !== 'function') {
    throw new Error('Module PDF (jsPDF) indisponible.');
  }
  return new JsPdfConstructor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
}

export async function generateOrderPdf(order: Order, options?: { applyCss?: boolean }): Promise<{ blob: Blob; dataUrl: string }> {
  const doc = await createJsPdfInstance();
  const logoDataUrl = await loadBrandLogoDataUrl();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const green = [26, 104, 56];
  const rule = [195, 216, 202];
  const pale = [242, 249, 244];
  const ink = [22, 22, 24];
  const muted = [106, 106, 107];
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const text = (value: unknown) => normalizePdfText(value);
  const paymentLabels: Record<string, string> = {
    especes: 'Espèces',
    airtel_money: 'Airtel Money',
    moov_money: 'Moov Money',
    virement: 'Virement bancaire',
    cheque: 'Chèque',
    en_compte: 'Paiement à terme'
  };
  const mobilePayment = order.mobilePayment || order.customer.mobilePayment;
  const paymentText = mobilePayment?.transactionReference
    ? `${paymentLabels[order.customer.paymentMethod] || 'Paiement'} - Réf. ${text(mobilePayment.transactionReference)}`
    : `${paymentLabels[order.customer.paymentMethod] || 'Paiement'}${order.isPaid ? ' - Acquitté' : ''}`;
  const deliveryMode = order.customer.deliveryMode === 'livraison' ? 'Livraison sur site' : 'Retrait en agence';
  const createdAt = new Date(order.createdAt);
  const orderDate = Number.isNaN(createdAt.getTime()) ? 'Date non précisée' : text(createdAt.toLocaleDateString('fr-FR'));
  const customerOrderNumber = order.customerOrderNumber?.trim();

  const drawHeader = () => {
    doc.setFillColor(green[0], green[1], green[2]);
    doc.rect(0, 0, pageWidth, 28, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    if (logoDataUrl) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin, 2, 28, 24, 1.5, 1.5, 'F');
      doc.addImage(logoDataUrl, 'PNG', margin + 1, 2.5, 26, 23, 'GLORYDAY_LOGO', 'FAST');
      doc.text('GLORYDAY PHARMA', margin + 33, 13.5);
    } else {
      doc.text('GLORYDAY PHARMA', margin, 14);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(text(logoDataUrl ? 'Distribution médicale · Libreville, Gabon' : 'Distribution médicale, consommables et équipements hospitaliers'), logoDataUrl ? margin + 33 : margin, 21);
    doc.text('Libreville, Gabon', pageWidth - margin, 21, { align: 'right' });

    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('PROFORMA INDICATIVE', margin, 41);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(pageWidth - 83, 32, 69, 25, 2, 2, 'FD');
    doc.setFontSize(9);
    doc.text(text(`Réf. : ${order.reference}`), pageWidth - 78, 39);
    doc.setFont('helvetica', 'normal');
    doc.text(text(`Date : ${orderDate}`), pageWidth - 78, 45);
    doc.text(text(`Statut : ${order.status}`), pageWidth - 78, 51);
  };

  drawHeader();

  const clientBoxTop = 61;
  const leftColumnX = margin + 4;
  const rightColumnX = pageWidth / 2 + 4;
  const rightColumnWidth = pageWidth - rightColumnX - margin - 4;
  const addressLines = doc.splitTextToSize(text(`Adresse : ${order.customer.deliveryAddress || 'Non renseignée'}`), rightColumnWidth);
  const notesLines = order.customer.notes
    ? doc.splitTextToSize(text(`Instructions : ${order.customer.notes}`), rightColumnWidth)
    : [];
  const addressY = 81;
  const paymentY = addressY + addressLines.length * 4 + 1;
  const notesY = paymentY + 5;
  const proformaClientName = text(order.customer.invoiceName || order.customer.facilityName || 'Établissement');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const proformaClientNameLines = doc.splitTextToSize(proformaClientName, 88).slice(0, 3);
  const proformaContactY = 75 + Math.max(1, proformaClientNameLines.length) * 4 + 1;
  const proformaPhoneY = proformaContactY + 5;
  const proformaPhoneNumbers = [order.customer.phone, order.customer.secondaryPhone].filter(Boolean).join(' | ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const proformaPhoneLines = doc.splitTextToSize(text(`Téléphone : ${proformaPhoneNumbers || 'Non renseigné'}`), 88);
  const proformaPhoneBottomY = proformaPhoneY + Math.max(0, proformaPhoneLines.length - 1) * 4;
  const proformaDirectorY = proformaPhoneBottomY + 5;
  const previousClientDetailY = order.customer.directorName
    ? proformaDirectorY
    : proformaPhoneBottomY;
  const customerOrderNumberLines = customerOrderNumber
    ? doc.splitTextToSize(text(`NB commande client : ${customerOrderNumber}`), 88)
    : [];
  const customerOrderNumberY = previousClientDetailY + 5;
  const leftClientBottom = customerOrderNumberLines.length
    ? customerOrderNumberY + (customerOrderNumberLines.length - 1) * 4
    : previousClientDetailY;
  const clientBoxBottom = Math.max(91, leftClientBottom, notesLines.length ? notesY + notesLines.length * 4 : paymentY + 5) + 4;

  doc.setFillColor(pale[0], pale[1], pale[2]);
  doc.roundedRect(margin, clientBoxTop, contentWidth, clientBoxBottom - clientBoxTop, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(green[0], green[1], green[2]);
  doc.text('CLIENT / DESTINATAIRE', leftColumnX, 68);
  doc.setFontSize(9);
  doc.setTextColor(ink[0], ink[1], ink[2]);
  doc.text(proformaClientNameLines, leftColumnX, 75, { lineHeightFactor: 1.0 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(text(`Contact : ${order.customer.contactName || order.customer.facilityName}`), leftColumnX, proformaContactY);
  doc.text(proformaPhoneLines, leftColumnX, proformaPhoneY, { lineHeightFactor: 1.0 });
  if (order.customer.directorName) doc.text(text(`Direction : ${order.customer.directorName}`), leftColumnX, proformaDirectorY);
  if (customerOrderNumberLines.length) doc.text(customerOrderNumberLines, leftColumnX, customerOrderNumberY, { lineHeightFactor: 1.0 });
  doc.setFont('helvetica', 'bold');
  doc.text(text(`Réception : ${deliveryMode}`), rightColumnX, 68);
  doc.setFont('helvetica', 'normal');
  doc.text(addressLines, rightColumnX, addressY);
  doc.text(text(paymentText), rightColumnX, paymentY);
  if (notesLines.length) doc.text(notesLines, rightColumnX, notesY);

  const drawTableHeader = (top: number) => {
    doc.setFillColor(green[0], green[1], green[2]);
    doc.rect(margin, top, contentWidth, 9, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('Réf.', margin + 4, top + 6);
    doc.text('Article et variante', margin + 28, top + 6);
    doc.text(text('Qté'), 126, top + 6, { align: 'center' });
    doc.text('Prix unit.', 154, top + 6, { align: 'right' });
    doc.text('Remise', 179, top + 6, { align: 'right' });
    doc.text('Total (F CFA)', pageWidth - margin - 4, top + 6, { align: 'right' });
  };

  let y = clientBoxBottom + 8;
  if (y > pageHeight - 74) {
    doc.addPage();
    y = 20;
  }
  drawTableHeader(y);
  y += 9;

  let totalSavings = 0;
  let itemsSubtotal = 0;
  const items = order.items || [];
  const rowFontSize = items.length > 16 ? 8 : items.length > 10 ? 9 : 10;
  const rowLineHeight = rowFontSize * 0.4;
  const minimumRowHeight = items.length > 16 ? 8 : items.length > 10 ? 9 : 9.5;
  items.forEach((item, index) => {
    const itemLabel = text(formatProductNameWithVariant(item.productName, item.variant));
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(rowFontSize);
    const labelLines = doc.splitTextToSize(itemLabel || 'Article', 76);
    const rowHeight = Math.max(minimumRowHeight, labelLines.length * rowLineHeight + 1.8);
    if (y + rowHeight > pageHeight - 28) {
      doc.addPage();
      y = 20;
      drawTableHeader(y);
      y += 9;
    }
    if (index % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(rowFontSize);
    const valueY = y + Math.min(rowHeight - 1.2, Math.max(rowFontSize * 0.65, rowHeight / 2 + rowFontSize * 0.25));
    doc.text(text(item.productReference || '—'), margin + 4, valueY);
    const labelTop = y + Math.max(rowLineHeight, (rowHeight - labelLines.length * rowLineHeight) / 2 + rowLineHeight);
    doc.text(labelLines, margin + 28, labelTop, { lineHeightFactor: 1.0 });
    doc.text(String(item.quantity), 126, valueY, { align: 'center' });
    if (item.isQuote) {
      doc.setTextColor(180, 83, 9);
      doc.setFont('helvetica', 'bold');
      doc.text('Sur devis', 154, valueY, { align: 'right' });
      doc.text('—', 179, valueY, { align: 'right' });
      doc.text('Sur devis', pageWidth - margin - 4, valueY, { align: 'right' });
    } else {
      const unitPrice = Number(item.price) || 0;
      const lineTotal = Number.isFinite(Number(item.total)) ? Number(item.total) : unitPrice * (Number(item.quantity) || 1);
      itemsSubtotal += lineTotal;
      const lineSavings = Number(item.savings) || 0;
      totalSavings += lineSavings;
      doc.setTextColor(ink[0], ink[1], ink[2]);
      doc.setFont('helvetica', 'normal');
      doc.text(formatPdfAmount(unitPrice), 154, valueY, { align: 'right' });
      doc.text(formatPdfAmount(lineSavings), 179, valueY, { align: 'right' });
      doc.text(formatPdfAmount(lineTotal), pageWidth - margin - 4, valueY, { align: 'right' });
    }
    y += rowHeight;
  });

  y += 6;
  const deliveryFee = Number(order.deliveryFee ?? order.customer.deliveryFee) || 0;
  const proformaCssApplied = options?.applyCss ?? (order.proformaCssApplied === true);
  const cssAmount = proformaCssApplied ? calculateInvoiceTaxAmounts(itemsSubtotal).cssAmount : 0;
  const baseOrderTotal = Number(order.estimatedTotal) || itemsSubtotal + deliveryFee;
  const orderTotal = baseOrderTotal + cssAmount;
  const orderDiscountAmount = Math.min(totalSavings, Math.max(0, Number(order.orderDiscountAmount) || 0));
  const totalsRows = 2 + (deliveryFee > 0 ? 1 : 0) + (cssAmount > 0 ? 1 : 0) + (totalSavings > 0 ? 1 : 0) + (orderDiscountAmount > 0 ? 1 : 0);
  const amountInWordsLines = doc.splitTextToSize(text(amountInFrenchWords(orderTotal)), 84);
  const boxHeight = 21 + totalsRows * 7 + amountInWordsLines.length * 4.8;
  if (y + boxHeight + 47 > pageHeight - 18) {
    doc.addPage();
    y = 22;
  }

  const totalsBoxX = pageWidth - margin - 92;
  const totalsBoxWidth = 92;
  doc.setFillColor(pale[0], pale[1], pale[2]);
  doc.roundedRect(totalsBoxX, y, totalsBoxWidth, boxHeight, 2, 2, 'F');
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(ink[0], ink[1], ink[2]);
  let totalY = y + 7;
  doc.text('Sous-total articles', totalsBoxX + 4, totalY);
  doc.text(`${formatPdfAmount(itemsSubtotal)} F CFA`, pageWidth - margin - 4, totalY, { align: 'right' });
  if (cssAmount > 0) {
    totalY += 7;
    doc.text('CSS 1 %', totalsBoxX + 4, totalY);
    doc.text(`${formatPdfAmount(cssAmount)} F CFA`, pageWidth - margin - 4, totalY, { align: 'right' });
  }
  if (deliveryFee > 0) {
    totalY += 7;
    doc.text('Livraison', totalsBoxX + 4, totalY);
    doc.text(`${formatPdfAmount(deliveryFee)} F CFA`, pageWidth - margin - 4, totalY, { align: 'right' });
  }
  if (totalSavings > 0) {
    totalY += 7;
    doc.setTextColor(5, 150, 105);
    doc.text(text(`Remises incluses : -${formatPdfAmount(totalSavings)} F CFA`), totalsBoxX + 4, totalY);
  }
  if (orderDiscountAmount > 0) {
    totalY += 7;
    doc.setTextColor(5, 150, 105);
    doc.text(text(`Dont remise de commande : -${formatPdfAmount(orderDiscountAmount)} F CFA`), totalsBoxX + 4, totalY);
  }
  totalY += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(0, 0, 0);
  doc.text(text('TOTAL ESTIMÉ'), totalsBoxX + 4, totalY);
  doc.text(`${formatPdfAmount(orderTotal)} F CFA`, pageWidth - margin - 4, totalY, { align: 'right' });
  doc.setFontSize(9.5);
  doc.text(amountInWordsLines, totalsBoxX + 4, totalY + 5.5, { lineHeightFactor: 1.0 });

  const signatureTop = y + boxHeight + 6;
  const signatureGap = 8;
  const signatureWidth = (contentWidth - signatureGap) / 2;
  doc.setDrawColor(195, 216, 202);
  doc.roundedRect(margin, signatureTop, signatureWidth, 32, 2, 2, 'S');
  doc.roundedRect(margin + signatureWidth + signatureGap, signatureTop, signatureWidth, 32, 2, 2, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(35, 38, 45);
  doc.text('ACCORD DU CLIENT', margin + 4, signatureTop + 6);
  doc.text('GLORYDAY PHARMA', margin + signatureWidth + signatureGap + 4, signatureTop + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(106, 106, 107);
  doc.text('Date, nom et signature', margin + 4, signatureTop + 27);
  doc.text('Signature et cachet', margin + signatureWidth + signatureGap + 4, signatureTop + 27);

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(muted[0], muted[1], muted[2]);
    doc.text(text('Prix en F CFA hors taxes. Commande à confirmer par Gloryday Pharma.'), margin, pageHeight - 9);
    doc.text(text(`${order.reference} | Page ${page}/${pageCount}`), pageWidth - margin, pageHeight - 9, { align: 'right' });
  }

  const blob = doc.output('blob');
  const dataUrl = await readBlobAsDataUrl(blob);
  return { blob, dataUrl };
}

/**
 * Générateur du Bon de Demande d'Achat & Visa Interne
 * Formaté pour approbation hiérarchique au sein de la clinique/hôpital
 */
export async function generateInternalPurchaseOrderPdf(
  order: Order,
  options?: { department?: string; requesterTitle?: string }
): Promise<{ blob: Blob; dataUrl: string }> {
  const doc = await createJsPdfInstance();
  const logoDataUrl = await loadBrandLogoDataUrl();
  const text = (value: unknown) => normalizePdfText(value);

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const blueDark = [13, 68, 232];
  const graphite = [22, 22, 24];
  const slateMuted = [106, 106, 107];

  // Header Banner
  doc.setFillColor(30, 41, 59); // Slate-800
  doc.rect(0, 0, pageWidth, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  if (logoDataUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(14, 2, 26, 24, 1.5, 1.5, 'F');
    doc.addImage(logoDataUrl, 'PNG', 15, 3, 24, 22, 'GLORYDAY_LOGO', 'FAST');
  }
  doc.text(text("FICHE DE DEMANDE D'ENGAGEMENT & VISA INTERNE"), logoDataUrl ? 44 : 14, 14, {
    maxWidth: pageWidth - (logoDataUrl ? 58 : 28),
  });
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(text('Gloryday Pharma Gabon - Circuit de Validation Hiérarchique Clinique & Hôpital'), logoDataUrl ? 44 : 14, 21, {
    maxWidth: pageWidth - (logoDataUrl ? 58 : 28),
  });
  doc.text(text(`Réf : ${order.reference}`), pageWidth - 14, 21, { align: 'right' });

  // Établissement & Service Demandeur Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, 34, pageWidth - 28, 26, 2, 2, 'FD');

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(graphite[0], graphite[1], graphite[2]);
  doc.text(text('ÉTABLISSEMENT DEMANDEUR :'), 18, 41);
  doc.setFont('helvetica', 'normal');
  doc.text(text(`${order.customer.facilityName || 'Établissement'} (${order.customer.facilityType || 'Clinique'})`), 85, 41);

  doc.setFont('helvetica', 'bold');
  doc.text(text('SERVICE / BLOC OPÉRATOIRE :'), 18, 48);
  doc.setFont('helvetica', 'normal');
  doc.text(text(options?.department || 'Bloc Chirurgical / Pharmacie Centrale'), 85, 48);

  doc.setFont('helvetica', 'bold');
  doc.text(text('RESPONSABLE DEMANDEUR :'), 18, 55);
  doc.setFont('helvetica', 'normal');
  doc.text(text(`${order.customer.contactName || 'Major de Bloc'} (${order.customer.phone})`), 85, 55);

  // Table of Items
  let y = 66;
  doc.setFillColor(30, 41, 59);
  doc.rect(14, y, pageWidth - 28, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(text('Désignation & Spécification Médicale'), 18, y + 5.5);
  doc.text(text('Qté'), 125, y + 5.5, { align: 'center' });
  doc.text('Prix Unit. (F CFA)', 155, y + 5.5, { align: 'right' });
  doc.text('Total (F CFA)', pageWidth - 18, y + 5.5, { align: 'right' });

  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(graphite[0], graphite[1], graphite[2]);

  order.items.forEach((item, index) => {
    if (y > pageHeight - 85) {
      doc.addPage();
      y = 20;
    }
    if (index % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(14, y, pageWidth - 28, 7.5, 'F');
    }
    doc.setFontSize(8);
    const itemLabel = text(formatProductNameWithVariant(item.productName, item.variant));
    const truncatedLabel = doc.splitTextToSize(itemLabel || 'Article', 100);
    doc.text(truncatedLabel[0], 18, y + 5);
    doc.text(String(item.quantity), 125, y + 5, { align: 'center' });
    if (item.isQuote) {
      doc.text('Sur devis', 155, y + 5, { align: 'right' });
      doc.text('Sur devis', pageWidth - 18, y + 5, { align: 'right' });
    } else {
      const unitPrice = Number(item.price) || 0;
      const lineTotal = Number.isFinite(Number(item.total)) ? Number(item.total) : unitPrice * (Number(item.quantity) || 1);
      doc.text(formatPdfAmount(unitPrice), 155, y + 5, { align: 'right' });
      doc.text(formatPdfAmount(lineTotal), pageWidth - 18, y + 5, { align: 'right' });
    }
    y += 7.5;
  });

  // Total Recap Strip
  y += 4;
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, pageWidth - 28, 10, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(graphite[0], graphite[1], graphite[2]);
  doc.text(text('MONTANT TOTAL ESTIMÉ À ENGAGER :'), 18, y + 6.5);
  doc.setTextColor(blueDark[0], blueDark[1], blueDark[2]);
  doc.text(`${formatPdfAmount(order.estimatedTotal)} F CFA`, pageWidth - 18, y + 6.5, { align: 'right' });

  // 3-Signature Approval Block (The core of Internal Validation)
  y += 16;
  if (y > pageHeight - 55) {
    doc.addPage();
    y = 25;
  }

  doc.setTextColor(graphite[0], graphite[1], graphite[2]);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(text('CIRCUIT DES VISAS & BON POUR COMMANDE'), 14, y);

  y += 5;
  const colWidth = (pageWidth - 28 - 8) / 3;
  const boxHeight = 36;

  // Box 1: Visa Demandeur
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, y, colWidth, boxHeight, 2, 2, 'FD');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text(text('1. VISA DEMANDEUR'), 18, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(slateMuted[0], slateMuted[1], slateMuted[2]);
  doc.text(text('Major de Bloc / Surveillant(e)'), 18, y + 10);
  doc.text(text('Date : ____ / ____ / 2026'), 18, y + 26);
  doc.text(text('Signature & Cachet :'), 18, y + 31);

  // Box 2: Visa Direction Médicale
  const box2X = 14 + colWidth + 4;
  doc.setTextColor(graphite[0], graphite[1], graphite[2]);
  doc.roundedRect(box2X, y, colWidth, boxHeight, 2, 2, 'FD');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text(text('2. DIRECTION MÉDICALE'), box2X + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(slateMuted[0], slateMuted[1], slateMuted[2]);
  doc.text(text('Médecin Chef / Pharmacien Gérant'), box2X + 4, y + 10);
  doc.text(text('Date : ____ / ____ / 2026'), box2X + 4, y + 26);
  doc.text(text('Mention "Bon pour accord" :'), box2X + 4, y + 31);

  // Box 3: Visa Direction Financière
  const box3X = box2X + colWidth + 4;
  doc.setTextColor(graphite[0], graphite[1], graphite[2]);
  doc.roundedRect(box3X, y, colWidth, boxHeight, 2, 2, 'FD');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text(text('3. COMPTABILITÉ / DAF'), box3X + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(slateMuted[0], slateMuted[1], slateMuted[2]);
  doc.text(text('Contrôle Budgétaire & Engagement'), box3X + 4, y + 10);
  doc.text(text('Date : ____ / ____ / 2026'), box3X + 4, y + 26);
  doc.text(text('Visa de Paiement Prévu :'), box3X + 4, y + 31);

  const blob = doc.output('blob');
  const dataUrl = await readBlobAsDataUrl(blob);
  return { blob, dataUrl };
}

export async function generateInvoiceProjectPdf(
  order: Order,
  invoice: InvoiceRecord
): Promise<{ blob: Blob; dataUrl: string }> {
  const doc = await createJsPdfInstance();
  const logoDataUrl = await loadBrandLogoDataUrl();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const brandGreen = [26, 104, 56];
  const ink = [35, 38, 45];
  const muted = [105, 108, 116];
  const rule = [195, 216, 202];
  const pale = [242, 249, 244];
  const text = (value: unknown) => normalizePdfText(value);
  const printableAddress = formatConcisePdfAddress(order.customer.deliveryAddress, order.customer.city);
  const title = invoice.type === 'facture' ? 'FACTURE' : 'AVOIR';
  const customerOrderNumber = invoice.customerOrderNumber?.trim() || order.customerOrderNumber?.trim() || '';

  // En-tête sobre, inspiré de la facture papier Gloryday.
  doc.setDrawColor(brandGreen[0], brandGreen[1], brandGreen[2]);
  doc.setLineWidth(0.8);
  doc.line(margin, 9, pageWidth - margin, 9);
  doc.setLineWidth(0.25);
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', margin, 13, 25, 22, 'GLORYDAY_LOGO', 'FAST');
  }
  doc.setTextColor(40, 102, 67);
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.text('Gloryday Pharma', margin + 29, 21);
  doc.setFont('times', 'normal');
  doc.setFontSize(10.8);
  doc.setTextColor(muted[0], muted[1], muted[2]);
  doc.text('Équipements et consommables hospitaliers · Libreville, Gabon', margin + 29, 27);

  doc.setTextColor(ink[0], ink[1], ink[2]);
  doc.setFont('times', 'normal');
  doc.setFontSize(10.6);
  doc.text('NIF : 250301 T', margin, 42);
  doc.text('RCCM : GA.LBV-01 2021-A10-00629', margin, 47);
  doc.text('BP 20350 · Libreville, Gabon', margin, 52);
  doc.text('+241 66 24 03 99 · +241 77 00 30 04', margin, 57);
  doc.setFontSize(6.9);

  const metaX = pageWidth - margin;
  doc.setTextColor(brandGreen[0], brandGreen[1], brandGreen[2]);
  doc.setFont('times', 'bold');
  doc.setFontSize(24);
  doc.text(text(title), metaX, 21, { align: 'right' });
  doc.setTextColor(ink[0], ink[1], ink[2]);
  doc.setFontSize(11);
  const referenceParts = [`N° ${invoice.number}`, customerOrderNumber ? `BC client ${customerOrderNumber}` : ''];
  const referenceLines = doc.splitTextToSize(text(referenceParts.filter(Boolean).join(' / ')), 82);
  doc.text(referenceLines, metaX, 31, { align: 'right', lineHeightFactor: 1.0 });
  const dateY = 31 + Math.max(1, referenceLines.length) * 3.6 + 1;
  const orderY = dateY + 6.5;
  doc.setFont('times', 'normal');
  doc.setFontSize(10.8);
  doc.text(text(`Date : ${formatInvoiceDate(invoice.issueDate)}`), metaX, dateY, { align: 'right' });
  doc.text(text(`Commande : ${invoice.orderReference}`), metaX, orderY, { align: 'right' });
  if (invoice.reason) {
    doc.setFont('times', 'italic');
    doc.setFontSize(7.2);
    doc.text(text(`Motif : ${invoice.reason}`), metaX, orderY + 6.5, { align: 'right', maxWidth: 82 });
  }

  const clientTop = 58;
  const facilityType = order.customer.facilityType === 'Autre'
    ? (order.customer.facilityTypeOther || 'Autre établissement')
    : (order.customer.facilityType || 'Établissement');
  const facilityName = text(invoice.clientFacilityName || order.customer.invoiceName || order.customer.facilityName || 'Établissement');
  const facilityNameWithoutType = facilityName.toLocaleLowerCase().startsWith(text(facilityType).toLocaleLowerCase())
    ? facilityName.slice(text(facilityType).length).trim()
    : facilityName;
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  const facilityNameLines = doc.splitTextToSize(facilityNameWithoutType || facilityName, 65).slice(0, 3);
  doc.setFont('times', 'normal');
  doc.setFontSize(10.8);
  const contactLines = doc.splitTextToSize(
    text(`Responsable : ${order.customer.contactName || 'Non renseigné'}`),
    pageWidth / 2 - margin - 8,
  );
  const phones = [order.customer.phone, order.customer.secondaryPhone].filter(Boolean).join(' | ');
  const phoneLines = doc.splitTextToSize(
    text(`Tél. : ${phones || 'Non renseigné'}`),
    contentWidth - 109,
  );
  const addressLines = doc.splitTextToSize(
    text(`Adresse : ${printableAddress}`),
    contentWidth - 109,
  );
  const contactY = clientTop + 12 + Math.max(1, facilityNameLines.length) * 4.4 + 2.2;
  const addressY = clientTop + 12.5 + Math.max(4.5, phoneLines.length * 4.2) + 2.2;
  const leftContentBottom = contactY + contactLines.length * 4.2;
  const rightContentBottom = addressY + addressLines.length * 4.2;
  const clientHeight = Math.max(27, Math.max(leftContentBottom, rightContentBottom) + 3 - clientTop);
  doc.setFillColor(pale[0], pale[1], pale[2]);
  doc.setDrawColor(rule[0], rule[1], rule[2]);
  doc.setLineWidth(0.25);
  doc.rect(margin, clientTop, contentWidth, clientHeight, 'FD');
  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(brandGreen[0], brandGreen[1], brandGreen[2]);
  doc.text('CLIENT / DESTINATAIRE', margin + 4, clientTop + 6);
  doc.text('CONTACT ET LIVRAISON', margin + 105, clientTop + 6);
  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(brandGreen[0], brandGreen[1], brandGreen[2]);
  doc.text(text(facilityType).toUpperCase(), margin + 4, clientTop + 12.5);
  doc.setFont('times', 'bold');
  doc.setTextColor(ink[0], ink[1], ink[2]);
  doc.setFontSize(12);
  doc.text(facilityNameLines, margin + 34, clientTop + 12.5, { lineHeightFactor: 1.0 });
  doc.setFont('times', 'normal');
  doc.setFontSize(10.8);
  doc.text(contactLines, margin + 4, contactY, { lineHeightFactor: 1.0 });
  doc.text(phoneLines, margin + 105, clientTop + 12.5, { lineHeightFactor: 1.0 });
  doc.text(addressLines, margin + 105, addressY, { lineHeightFactor: 1.0 });

  const columns = [21, 76, 13, 24, 20, 28];
  const x = [margin];
  columns.forEach((width) => x.push(x[x.length - 1] + width));
  const referenceX = x[0] + 3;
  const designationX = x[1] + 3;
  const quantityX = x[2] + columns[2] / 2;
  const unitPriceX = x[4] - 3;
  const discountX = x[5] - 3;
  const totalX = x[6] - 3;
  const drawTableHeader = (top: number) => {
    doc.setFillColor(brandGreen[0], brandGreen[1], brandGreen[2]);
    doc.rect(margin, top, contentWidth, 11, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('times', 'bold');
    doc.setFontSize(11.2);
    doc.text('Référence', referenceX, top + 7.2);
    doc.text('Désignation', designationX, top + 7.2);
    doc.text('Qté', quantityX, top + 7.2, { align: 'center' });
    doc.text('P.U. HT', unitPriceX, top + 7.2, { align: 'right' });
    doc.text('Remise', discountX, top + 7.2, { align: 'right' });
    doc.text('Montant HT', totalX, top + 7.2, { align: 'right' });
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.2);
    x.forEach((edge) => doc.line(edge, top, edge, top + 11));
  };

  const includeStamp = invoice.includeStamp === true;
  const invoiceItems = invoice.lineItems?.length
    ? invoice.lineItems.map((item) => ({
        productId: item.productId,
        productReference: item.productReference || order.items.find((orderItem) => orderItem.productId === item.productId)?.productReference,
        productName: item.productName,
        variant: item.variant,
        quantity: item.quantity,
        price: item.unitPrice,
        total: item.lineTotal,
        savings: item.savings || 0,
        isQuote: item.isQuote || false,
      }))
    : (order.items || []);
  const amountInWordsLines = doc.splitTextToSize(
    text(amountInFrenchWords(invoice.totalTTC)),
    contentWidth - 8,
  );
  const showOrderBalance = invoice.type === 'facture';
  const totalsHeight = showOrderBalance
    ? Math.max(58, 53 + amountInWordsLines.length * 4.2)
    : Math.max(52, 45 + amountInWordsLines.length * 4.2);
  const signatureHeight = 32;
  const finalContentReserve = 7 + totalsHeight + 6 + signatureHeight + 14;
  const finalContentLimit = pageHeight - finalContentReserve;
  let y = clientTop + clientHeight + 5;
  drawTableHeader(y);
  y += 11;
  // Keep long invoices compact on A4 while preserving a readable minimum.
  // Very large or unusually long descriptions continue onto a second page.
  const rowSpace = Math.max(5, (finalContentLimit - y - 2) / Math.max(1, invoiceItems.length));
  const invoiceRowFontSize = Math.max(8.6, Math.min(12.2, (rowSpace - 1) / 0.5));
  const invoiceRowLineHeight = invoiceRowFontSize * 0.4;
  const invoiceMinimumRowHeight = Math.max(4.8, Math.min(10.5, rowSpace));
  invoiceItems.forEach((item, index) => {
    const label = text(formatProductNameWithVariant(item.productName || 'Article', item.variant));
    doc.setFont('times', 'normal');
    doc.setFontSize(invoiceRowFontSize);
    const labelLines = doc.splitTextToSize(label, columns[1] - 7);
    const rowHeight = Math.max(invoiceMinimumRowHeight, labelLines.length * invoiceRowLineHeight + 1);
    if (y + rowHeight > finalContentLimit) {
      doc.addPage();
      y = 20;
      drawTableHeader(y);
      y += 10;
    }
    if (index % 2 === 1) {
      doc.setFillColor(pale[0], pale[1], pale[2]);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setDrawColor(rule[0], rule[1], rule[2]);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
    x.forEach((edge) => doc.line(edge, y, edge, y + rowHeight));
    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.setFont('times', 'normal');
    doc.setFontSize(invoiceRowFontSize);
    const valueY = y + Math.min(rowHeight - 1.1, Math.max(invoiceRowFontSize * 0.62, rowHeight / 2 + invoiceRowFontSize * 0.22));
    const labelTop = y + Math.max(invoiceRowLineHeight, (rowHeight - labelLines.length * invoiceRowLineHeight) / 2 + invoiceRowLineHeight);
    doc.text(text(formatProductReference(item.productReference) || '—'), referenceX, valueY);
    doc.text(labelLines, designationX, labelTop, { lineHeightFactor: 1.0 });
    doc.text(String(item.quantity), quantityX, valueY, { align: 'center' });
    if (item.isQuote) {
      doc.setTextColor(brandGreen[0], brandGreen[1], brandGreen[2]);
      doc.text('Sur devis', unitPriceX, valueY, { align: 'right' });
      doc.text('—', discountX, valueY, { align: 'right' });
      doc.text('Sur devis', totalX, valueY, { align: 'right' });
    } else {
      const unitPrice = Number(item.price) || 0;
      const lineTotal = Number.isFinite(Number(item.total)) ? Number(item.total) : unitPrice * (Number(item.quantity) || 1);
      doc.text(formatPdfAmount(unitPrice), unitPriceX, valueY, { align: 'right' });
      doc.text(formatPdfAmount(Number(item.savings) || 0), discountX, valueY, { align: 'right' });
      doc.text(formatPdfAmount(lineTotal), totalX, valueY, { align: 'right' });
    }
    y += rowHeight;
  });

  const itemRowsEnd = y;
  const tableBottom = itemRowsEnd;
  doc.setDrawColor(rule[0], rule[1], rule[2]);
  x.forEach((edge) => doc.line(edge, itemRowsEnd, edge, tableBottom));
  doc.line(margin, tableBottom, pageWidth - margin, tableBottom);

  let summaryY = tableBottom + 7;
  doc.setFont('times', 'bold');
  doc.setFontSize(11.2);
  const totalsX = margin;
  const totalsWidth = contentWidth;
  if (summaryY + totalsHeight + 6 + signatureHeight > pageHeight - 14) {
    doc.addPage();
    summaryY = 20;
  }
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(rule[0], rule[1], rule[2]);
  doc.rect(totalsX, summaryY, totalsWidth, totalsHeight, 'FD');
  doc.setFillColor(pale[0], pale[1], pale[2]);
  doc.rect(totalsX, summaryY, totalsWidth, 8, 'F');
  doc.setFont('times', 'bold');
  doc.setFontSize(11.2);
  doc.setTextColor(brandGreen[0], brandGreen[1], brandGreen[2]);
  doc.text('RÉCAPITULATIF', totalsX + 4, summaryY + 5.6);
  const totalRow = (label: string, amount: number, top: number, bold = false) => {
    doc.setFont('times', bold ? 'bold' : 'normal');
    doc.text(text(label), totalsX + 4, top);
    doc.text(`${formatPdfAmount(amount)} F CFA`, totalsX + totalsWidth - 4, top, { align: 'right' });
  };
  doc.setFontSize(11);
  doc.setTextColor(ink[0], ink[1], ink[2]);
  totalRow('Total HT', invoice.totalHT, summaryY + 13);
  if (invoice.tvaRate === 0) {
    doc.setFont('times', 'normal');
    doc.text('TVA 0 %', totalsX + 4, summaryY + 19);
  } else {
    totalRow(`TVA (${Math.round(invoice.tvaRate * 100)}%)`, invoice.tvaAmount, summaryY + 19);
  }
  totalRow(`CSS (${Math.round((invoice.cssRate || 0) * 100)}%)`, invoice.cssAmount || 0, summaryY + 25);
  doc.setDrawColor(rule[0], rule[1], rule[2]);
  doc.line(totalsX + 4, summaryY + 29, totalsX + totalsWidth - 4, summaryY + 29);
  doc.setTextColor(ink[0], ink[1], ink[2]);
  doc.setFontSize(18);
  doc.setTextColor(0, 0, 0);
  if (showOrderBalance) {
    const paidAmount = getOrderPaidAmount(order);
    const remainingBalance = getOrderRemainingBalance(order);
    doc.setFont('times', 'bold');
    doc.setFontSize(9.4);
    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.text(text(`Déjà réglé sur la commande : ${formatPdfAmount(paidAmount)} F CFA`), totalsX + 4, summaryY + 34);
    doc.text(text(`Solde actuel à payer : ${formatPdfAmount(remainingBalance)} F CFA`), totalsX + totalsWidth - 4, summaryY + 34, { align: 'right' });
    doc.setDrawColor(rule[0], rule[1], rule[2]);
    doc.line(totalsX + 4, summaryY + 37, totalsX + totalsWidth - 4, summaryY + 37);
    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);
    totalRow('Total TTC', invoice.totalTTC, summaryY + 45, true);
    doc.setFont('times', 'bold');
    doc.setFontSize(12.2);
    doc.setTextColor(0, 0, 0);
    doc.text(amountInWordsLines, totalsX + 4, summaryY + 53, { lineHeightFactor: 1.0 });
  } else {
    doc.setFont('times', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);
    totalRow('Total TTC', invoice.totalTTC, summaryY + 36, true);
    doc.setFont('times', 'bold');
    doc.setFontSize(12.2);
    doc.setTextColor(0, 0, 0);
    doc.text(amountInWordsLines, totalsX + 4, summaryY + 44, { lineHeightFactor: 1.0 });
  }

  const signatureTop = summaryY + totalsHeight + 6;
  const signatureGap = 10;
  const signatureWidth = (contentWidth - signatureGap) / 2;
  const stampX = margin + signatureWidth + signatureGap;
  doc.setDrawColor(rule[0], rule[1], rule[2]);
  doc.setLineWidth(0.35);
  doc.rect(margin, signatureTop, signatureWidth, signatureHeight, 'S');
  doc.rect(stampX, signatureTop, signatureWidth, signatureHeight, 'S');
  doc.setTextColor(muted[0], muted[1], muted[2]);
  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  doc.text('SIGNATURE DU CLIENT', margin + 4, signatureTop + 5.5);
  doc.setFont('times', 'normal');
  doc.setFontSize(9.8);
  doc.text('Nom, date et signature', margin + 4, signatureTop + 27);
  if (includeStamp) {
    doc.setDrawColor(brandGreen[0], brandGreen[1], brandGreen[2]);
    doc.setLineWidth(0.75);
    doc.rect(stampX + 2, signatureTop + 2, signatureWidth - 4, 28, 'S');
    doc.setLineWidth(0.35);
    doc.rect(stampX + 3.2, signatureTop + 3.2, signatureWidth - 6.4, 25.6, 'S');
    doc.setTextColor(brandGreen[0], brandGreen[1], brandGreen[2]);
    doc.setFont('times', 'bold');
    doc.setFontSize(11.4);
    doc.text('GLORYDAY PHARMA', stampX + signatureWidth / 2, signatureTop + 9, { align: 'center' });
    doc.setFont('times', 'normal');
    doc.setFontSize(8.4);
    doc.text(text('Consommables, réactifs, équipements médicaux'), stampX + signatureWidth / 2, signatureTop + 17, { align: 'center' });
    doc.setFontSize(8.4);
    doc.text('+241 77 00 30 04 / +241 66 24 03 99', stampX + signatureWidth / 2, signatureTop + 23, { align: 'center' });
  } else {
    doc.setTextColor(muted[0], muted[1], muted[2]);
    doc.setFont('times', 'bold');
    doc.setFontSize(9.4);
    doc.text('CACHET GLORYDAY PHARMA', stampX + signatureWidth / 2, signatureTop + 10, { align: 'center' });
    doc.setFont('times', 'normal');
    doc.setFontSize(8.8);
    doc.text('Espace réservé au cachet', stampX + signatureWidth / 2, signatureTop + 21, { align: 'center' });
  }
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(rule[0], rule[1], rule[2]);
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(muted[0], muted[1], muted[2]);
    doc.text('Gloryday Pharma · Libreville, Gabon', margin, pageHeight - 8);
    doc.text(text(`${invoice.number} · Page ${page}/${pageCount}`), pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  const blob = doc.output('blob');
  const dataUrl = await readBlobAsDataUrl(blob);
  return { blob, dataUrl };
}

export async function downloadInvoiceProjectPdf(order: Order, invoice: InvoiceRecord): Promise<void> {
  const { blob } = await generateInvoiceProjectPdf(order, invoice);
  const prefix = invoice.type === 'facture' ? 'Facture' : 'Avoir';
  triggerPdfBlobDownload(blob, `${prefix}_${invoice.number}.pdf`);
}

export async function downloadDeliveryNotePdf(order: Order): Promise<void> {
  const doc = await createJsPdfInstance();
  const logoDataUrl = await loadBrandLogoDataUrl();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const green = [26, 104, 56];
  const rule = [195, 216, 202];
  const pale = [242, 249, 244];
  const ink = [22, 22, 24];
  const muted = [100, 116, 139];
  const text = (value: unknown) => normalizePdfText(value);
  const orderDate = new Date(order.createdAt);
  const dateLabel = Number.isNaN(orderDate.getTime())
    ? new Date().toLocaleDateString('fr-FR')
    : orderDate.toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' });
  const customerOrderNumber = order.customerOrderNumber?.trim();

  const drawHeader = (newPage = false, continuation = false) => {
    if (newPage) doc.addPage();
    doc.setFillColor(green[0], green[1], green[2]);
    doc.rect(0, 0, pageWidth, 29, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    if (logoDataUrl) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin, 2.5, 26, 24, 1.5, 1.5, 'F');
      doc.addImage(logoDataUrl, 'PNG', margin + 1, 3, 24, 23, 'GLORYDAY_DELIVERY_LOGO', 'FAST');
      doc.text('GLORYDAY PHARMA', margin + 31, 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text('Distribution médicale · Libreville, Gabon', margin + 31, 20);
    } else {
      doc.text('GLORYDAY PHARMA', margin, 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text('Distribution médicale · Libreville, Gabon', margin, 20);
    }
    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(continuation ? 'BON DE LIVRAISON · SUITE' : 'BON DE LIVRAISON', margin, 39);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(text(`Commande : ${order.reference}`), pageWidth - margin, 37, { align: 'right' });
    doc.text(text(`Date : ${dateLabel}`), pageWidth - margin, 43, { align: 'right' });
    if (!continuation && customerOrderNumber) {
      doc.setFont('helvetica', 'bold');
      doc.text('N° de commande client :', margin, 47);
      doc.setFont('helvetica', 'normal');
      doc.text(text(customerOrderNumber), margin + 34, 47, { maxWidth: contentWidth - 34 });
    }
  };

  drawHeader();
  const recipientPanelTop = customerOrderNumber ? 52 : 47;
  const recipientColumnWidth = contentWidth / 2 - 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const facilityLines = doc.splitTextToSize(
    text(order.customer.facilityName || 'Établissement'),
    recipientColumnWidth,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const contactLines = doc.splitTextToSize(
    text(`${order.customer.contactName || 'Contact'} · ${[order.customer.phone, order.customer.secondaryPhone].filter(Boolean).join(' | ') || 'Téléphone non renseigné'}`),
    recipientColumnWidth,
  );
  const conciseDeliveryAddress = formatConcisePdfAddress(order.customer.deliveryAddress, order.customer.city);
  const printableDeliveryAddress = conciseDeliveryAddress === 'Non renseignée' ? 'Adresse à confirmer' : conciseDeliveryAddress;
  const addressLines = doc.splitTextToSize(text(printableDeliveryAddress), recipientColumnWidth);
  const deliveryModeLines = doc.splitTextToSize(
    text(order.customer.deliveryMode === 'retrait' ? 'Retrait au dépôt' : `Livraison · ${order.courier?.name || 'Coursier à affecter'}`),
    recipientColumnWidth,
  );
  const leftRecipientContentHeight = Math.max(4.5, facilityLines.length * 4.2) + 2 + contactLines.length * 3.8;
  const rightRecipientContentHeight = Math.max(4.5, addressLines.length * 3.8) + 2 + deliveryModeLines.length * 3.8;
  const recipientPanelHeight = Math.max(29, 17 + Math.max(leftRecipientContentHeight, rightRecipientContentHeight));
  doc.setFillColor(pale[0], pale[1], pale[2]);
  doc.roundedRect(margin, recipientPanelTop, contentWidth, recipientPanelHeight, 2, 2, 'F');
  doc.setTextColor(green[0], green[1], green[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('DESTINATAIRE', margin + 4, recipientPanelTop + 7);
  doc.text('LIVRAISON', pageWidth / 2 + 4, recipientPanelTop + 7);
  doc.setTextColor(ink[0], ink[1], ink[2]);
  doc.setFontSize(9.5);
  doc.text(facilityLines, margin + 4, recipientPanelTop + 14, { lineHeightFactor: 1.0 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const contactY = recipientPanelTop + 14 + Math.max(4.5, facilityLines.length * 4.2) + 2;
  const deliveryModeY = recipientPanelTop + 14 + Math.max(4.5, addressLines.length * 3.8) + 2;
  doc.text(contactLines, margin + 4, contactY, { lineHeightFactor: 1.0 });
  doc.text(addressLines, pageWidth / 2 + 4, recipientPanelTop + 14, { lineHeightFactor: 1.0 });
  doc.text(deliveryModeLines, pageWidth / 2 + 4, deliveryModeY, { lineHeightFactor: 1.0 });

  const columns = [21, 75, 15, 24, 19, 28];
  const x = [margin];
  columns.forEach((width) => x.push(x[x.length - 1] + width));
  const referenceX = x[0] + 2.5;
  const designationX = x[1] + 2.5;
  const quantityX = x[2] + columns[2] / 2;
  const deliveredX = x[3] + columns[3] / 2;
  const remainingX = x[4] + columns[4] / 2;
  const drawTableHeader = (top: number) => {
    doc.setFillColor(green[0], green[1], green[2]);
    doc.rect(margin, top, contentWidth, 9, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text('Réf.', referenceX, top + 6);
    doc.text('Produit / conditionnement', designationX, top + 6);
    doc.text('Qté cde', quantityX, top + 6, { align: 'center' });
    doc.text('Remis', deliveredX, top + 6, { align: 'center' });
    doc.text('Reste', remainingX, top + 6, { align: 'center' });
    doc.text('Observation', pageWidth - margin - 3, top + 6, { align: 'right' });
    doc.setDrawColor(255, 255, 255);
    x.forEach((edge) => doc.line(edge, top, edge, top + 9));
  };

  let y = recipientPanelTop + recipientPanelHeight + 8;
  drawTableHeader(y);
  y += 9;
  const deliveryRows = (order.items || []).map((item, index) => {
    const deliveredQuantity = (order.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
      .filter((line) => line.itemIndex === index)
      .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
    const orderedQuantity = Math.max(0, Number(item.quantity) || 0);
    return {
      item,
      index,
      deliveredQuantity,
      remainingQuantity: Math.max(0, orderedQuantity - deliveredQuantity),
      orderedQuantity,
    };
  });
  deliveryRows.forEach(({ item, index, deliveredQuantity, remainingQuantity, orderedQuantity }) => {
    const label = text(formatProductNameWithVariant(item.productName, item.variant));
    const lines = doc.splitTextToSize(label || 'Article', columns[1] - 6);
    const rowHeight = Math.max(10, lines.length * 4.6 + 3.4);
    if (y + rowHeight > pageHeight - 47) {
      drawHeader(true, true);
      y = 51;
      drawTableHeader(y);
      y += 9;
    }
    if (index % 2 === 0) {
      doc.setFillColor(pale[0], pale[1], pale[2]);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.text(lines, designationX, y + 5.3);
    doc.setFontSize(9.2);
    doc.setTextColor(green[0], green[1], green[2]);
    doc.text(text(item.productReference || '—'), referenceX, y + 5.5);
    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.text(String(orderedQuantity), quantityX, y + 5.5, { align: 'center' });
    doc.text(String(deliveredQuantity), deliveredX, y + 5.5, { align: 'center' });
    doc.text(String(remainingQuantity), remainingX, y + 5.5, { align: 'center' });
    doc.setDrawColor(148, 163, 184);
    doc.line(x[5] + 2, y + rowHeight - 2, x[6] - 2, y + rowHeight - 2);
    doc.setDrawColor(rule[0], rule[1], rule[2]);
    x.forEach((edge) => doc.line(edge, y, edge, y + rowHeight));
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
    y += rowHeight;
  });

  const completeLines = deliveryRows.filter((row) => row.orderedQuantity > 0 && row.remainingQuantity === 0).length;
  const remainderLines = deliveryRows.filter((row) => row.remainingQuantity > 0).length;
  const deliverySummaryHeight = 12;
  const signatureHeight = 33;
  if (y + deliverySummaryHeight + 6 + signatureHeight > pageHeight - 18) {
    drawHeader(true, true);
    y = 51;
  }
  doc.setFillColor(pale[0], pale[1], pale[2]);
  doc.setDrawColor(rule[0], rule[1], rule[2]);
  doc.roundedRect(margin, y, contentWidth, deliverySummaryHeight, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(green[0], green[1], green[2]);
  doc.text(`Lignes totalement remises : ${completeLines} / ${deliveryRows.length}`, margin + 4, y + 7);
  doc.setTextColor(remainderLines > 0 ? 156 : green[0], remainderLines > 0 ? 64 : green[1], remainderLines > 0 ? 0 : green[2]);
  doc.text(`Lignes avec reliquat : ${remainderLines}`, pageWidth - margin - 4, y + 7, { align: 'right' });
  y += deliverySummaryHeight + 5;
  doc.setTextColor(muted[0], muted[1], muted[2]);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9.2);
  const instructions = order.isPartialDelivery
    ? 'Livraison partielle : renseignez la quantité remise pour chaque ligne et indiquez les reliquats dans les observations.'
    : 'À la réception, renseignez la quantité remise et signalez tout écart ou colis endommagé.';
  const instructionLines = doc.splitTextToSize(text(instructions), contentWidth);
  doc.text(instructionLines, margin, y + 3);
  y += instructionLines.length * 4.2 + 8;
  if (order.partialDeliveryNotes) {
    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const notes = doc.splitTextToSize(text(`Reliquat / observations : ${order.partialDeliveryNotes}`), contentWidth);
    doc.text(notes, margin, y);
    y += notes.length * 4.2 + 6;
  }

  if (y + signatureHeight > pageHeight - 18) {
    drawHeader(true, true);
    y = 51;
  }

  const signatureTop = y + 2;
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, signatureTop, contentWidth / 2 - 3, 33, 2, 2, 'S');
  doc.roundedRect(pageWidth / 2 + 3, signatureTop, contentWidth / 2 - 3, 33, 2, 2, 'S');
  doc.setTextColor(ink[0], ink[1], ink[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Remis par', margin + 4, signatureTop + 6);
  doc.text('Reçu par', pageWidth / 2 + 7, signatureTop + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(text(order.courier?.name || 'Nom et signature'), margin + 4, signatureTop + 12);
  doc.text(text(order.deliveryProof?.receivedBy || 'Nom et signature du réceptionnaire'), pageWidth / 2 + 7, signatureTop + 12);
  doc.setTextColor(muted[0], muted[1], muted[2]);
  doc.setFontSize(8.2);
  doc.text('Date / signature', margin + 4, signatureTop + 29);
  doc.text('Date / signature / cachet', pageWidth / 2 + 7, signatureTop + 29);

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(rule[0], rule[1], rule[2]);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(muted[0], muted[1], muted[2]);
    doc.text('Bon de livraison · Les quantités remises doivent être vérifiées à la réception.', margin, pageHeight - 7);
    doc.text(text(`${order.reference} · Page ${page}/${pageCount}`), pageWidth - margin, pageHeight - 7, { align: 'right' });
  }

  const safeReference = order.reference.replace(/[^A-Za-z0-9_-]/g, '_');
  triggerPdfBlobDownload(doc.output('blob'), `Bon_de_livraison_${safeReference}.pdf`);
}

export async function downloadOrderPdf(order: Order, existingDataUrl?: string, options?: { applyCss: boolean }): Promise<void> {
  const filename = `Proforma_${order.reference}.pdf`;
  if (!options && existingDataUrl) {
    try {
      triggerPdfBlobDownload(existingDataUrl, filename);
      return;
    } catch {
      // Fallback to fresh generation if stored dataUrl is malformed
    }
  }
  const { blob } = await generateOrderPdf(order, options);
  triggerPdfBlobDownload(blob, filename);
}
