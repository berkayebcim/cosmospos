import path from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

// `geist/font/sans` resolves to <pkg>/dist/sans.js; the TTF files sit next to it.
const fontDir = path.join(path.dirname(require.resolve('geist/font/sans')), 'fonts/geist-sans');
/** Geist covers Turkish letters (ğ, ş, ı, İ …); PDF standard fonts do not. */
const FONT_REGULAR = path.join(fontDir, 'Geist-Regular.ttf');
const FONT_BOLD = path.join(fontDir, 'Geist-Bold.ttf');

const NAVY = '#172B3A';
const EMERALD = '#0F9D83';

export function qrPng(url: string, size = 768): Promise<Buffer> {
  // Error correction "M": robust against smudges on printed table cards.
  return QRCode.toBuffer(url, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 2,
    width: size,
    color: { dark: NAVY, light: '#FFFFFF' },
  });
}

export interface QrCard {
  url: string;
  tableLabel: string;
  areaName: string | null;
}

/**
 * A4 sheet of table cards (2 × 3 per page), ready for cutting. Each card shows
 * the restaurant, the table, the QR code and a short instruction.
 */
export async function qrSheetPdf(
  restaurant: string,
  branch: string,
  cards: QrCard[],
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: { Title: `${restaurant} — ${branch} masa QR kodları`, Producer: 'ORBITORA' },
  });
  doc.registerFont('regular', FONT_REGULAR);
  doc.registerFont('bold', FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const cols = 2;
  const rows = 3;
  const margin = 28;
  const gap = 16;
  const cardW = (pageW - margin * 2 - gap * (cols - 1)) / cols;
  const cardH = (pageH - margin * 2 - gap * (rows - 1)) / rows;

  for (const [i, card] of cards.entries()) {
    const slot = i % (cols * rows);
    if (i > 0 && slot === 0) doc.addPage({ size: 'A4', margin: 0 });
    const x = margin + (slot % cols) * (cardW + gap);
    const y = margin + Math.floor(slot / cols) * (cardH + gap);

    doc.save();
    doc.roundedRect(x, y, cardW, cardH, 14).lineWidth(1).dash(4, { space: 4 }).stroke('#C9D2D9');
    doc.undash();
    doc.restore();

    doc.font('bold').fontSize(13).fillColor(NAVY);
    doc.text(restaurant, x + 16, y + 16, {
      width: cardW - 32,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });
    doc.font('regular').fontSize(9).fillColor('#5B6B78');
    doc.text(card.areaName ? `${branch} · ${card.areaName}` : branch, x + 16, y + 34, {
      width: cardW - 32,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });

    const qrSize = Math.min(cardW - 80, cardH - 120);
    const png = await qrPng(card.url, 600);
    doc.image(png, x + (cardW - qrSize) / 2, y + 52, { width: qrSize, height: qrSize });

    doc.font('bold').fontSize(18).fillColor(EMERALD);
    doc.text(card.tableLabel, x + 16, y + 56 + qrSize, {
      width: cardW - 32,
      align: 'center',
      lineBreak: false,
    });
    doc.font('regular').fontSize(8.5).fillColor('#5B6B78');
    doc.text('Menüyü görmek ve sipariş vermek için kameranızla okutun', x + 16, y + 80 + qrSize, {
      width: cardW - 32,
      align: 'center',
    });
  }
  doc.end();
  return done;
}
