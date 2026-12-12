import QRCode from 'qrcode';

/** Vector QR code (inline SVG) so it stays razor sharp in the PDF at any zoom or print size.
 *  Error correction M, 4-module quiet zone (the scanning standard) on a white background. */
export async function qrSvg(text: string): Promise<string> {
  const svg = await QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 4 });
  // drop the XML prolog if any and make the SVG fill its container (size is controlled by CSS)
  return svg.replace(/^<\?xml[^>]*\?>\s*/, '').replace('<svg ', '<svg width="100%" height="100%" preserveAspectRatio="xMidYMid meet" ');
}
