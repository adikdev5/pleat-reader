// A PDF's address, checked, with the site access needed to read it.

export function pdfSource(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:', 'file:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Use a PDF web address or local file address without a username or password.');
  return { url, permission: { origins: [url.protocol === 'file:' ? 'file:///*' : `${url.origin}/*`] } };
}
