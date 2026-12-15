/** Whether pdf.js text is real text (scanned pages give none, or a few stray characters). */
export function hasText(str) {
  return (str || '').replace(/\s+/g, '').length >= 30;
}
