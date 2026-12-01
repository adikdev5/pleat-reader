// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractBlocks } from '../src/content/extract';

beforeEach(() => {
  // jsdom lays nothing out: every element reports a size, so visibility checks pass.
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('whole area selection', () => {
  // @feature READER-01
  it('uses content already extracted by browser reading mode', () => {
    document.body.innerHTML =
      '<nav><p>Site navigation</p></nav><div class="__reading__mode__mainbody"><div class="__reading__mode__extracted__article__body"><h1>Browser title</h1><h3>Overview</h3><p>Browser-extracted article text.</p><ul><li>First useful point</li></ul></div></div>';
    expect(extractBlocks().map(block => block.text)).toEqual([
      'Browser title',
      'Overview',
      'Browser-extracted article text.',
      'First useful point',
    ]);
  });
  // @feature READER-01
  it('uses Readability to separate a long article from page navigation', () => {
    const paragraph =
      'Data systems must balance reliability, scalability, maintainability, consistency, and efficiency. '.repeat(8);
    document.body.innerHTML = `<nav><p>Products Pricing Sign in</p></nav><main><article><h1>Data systems</h1><p>${paragraph}</p><p>${paragraph}</p></article></main><footer><p>Company careers legal privacy</p></footer>`;
    const text = extractBlocks().map(block => block.text);
    expect(text[0]).toBe('Data systems');
    expect(text.join(' ')).toContain('Data systems must balance reliability');
    expect(text.join(' ')).not.toContain('Products Pricing Sign in');
    expect(text.join(' ')).not.toContain('Company careers legal privacy');
  });
  // @feature READER-01
  it('skips hidden and empty articles before the visible article', () => {
    document.body.innerHTML =
      '<article hidden><p>Hidden template.</p></article><article></article><article><h1>Story</h1><p>Visible article text.</p></article>';
    expect(extractBlocks().map(block => block.text)).toEqual(['Story', 'Visible article text.']);
  });
  // @feature READER-01
  it('falls back to main content when an article has only a heading', () => {
    document.body.innerHTML = '<article><h1>Empty card</h1></article><main><p>The actual page content.</p></main>';
    expect(extractBlocks().map(block => block.text)).toEqual(['The actual page content.']);
  });
  // @feature READER-01
  it('falls back to body content when semantic regions are empty', () => {
    document.body.innerHTML =
      '<article></article><main></main><section><p>Readable page text.</p></section><nav><p>Navigation</p></nav>';
    expect(extractBlocks().map(block => block.text)).toEqual(['Readable page text.']);
  });
  // @feature READER-01
  it('includes div prose while excluding promotional sections and orphan attribution headings', () => {
    document.body.innerHTML =
      '<main><h1>Article</h1><div><span>This is the main body of a long article written using generic containers instead of paragraph tags.</span></div><section class="testimonials"><h2>Customers</h2><p>A customer endorsement that does not belong to the article.</p><h3>Julian F.</h3></section><h3>Addison B.</h3><section><h2>Details</h2><p>Useful article details.</p></section></main>';
    expect(extractBlocks().map(block => block.text)).toEqual([
      'Article',
      'This is the main body of a long article written using generic containers instead of paragraph tags.',
      'Details',
      'Useful article details.',
    ]);
  });
  // @feature READER-01
  it('preserves nested list text and table cells without duplicated paragraphs', () => {
    document.body.innerHTML =
      '<main><ol start="3"><li><p>First</p><ul><li>Nested</li></ul></li><li>Second</li></ol><table><tr><th>Name</th><th>Value</th></tr><tr><td><p>Alpha</p></td><td>10</td></tr></table></main>';
    const blocks = extractBlocks();
    expect(blocks.map(block => block.text)).toEqual(['First', 'Nested', 'Second', 'Name Value Alpha 10']);
    expect(blocks.slice(0, 3).map(block => block.marker)).toEqual(['3.', '•', '4.']);
    expect(blocks[3].rows?.[0][0].header).toBe(true);
    expect(blocks[3].rows?.[1][0].text).toBe('Alpha');
  });
  // @feature READER-01
  it('extracts main article blocks while excluding navigation and duplicate list containers', () => {
    document.body.innerHTML =
      '<nav><p>Nav</p></nav><main><header><h1>Title</h1></header><li><p>List text.</p></li><p hidden>Hidden</p><p>Body text.</p></main>';
    expect(extractBlocks().map(b => b.text)).toEqual(['Title', 'List text.', 'Body text.']);
  });
  // @feature READER-02
  it('keeps article illustrations in reading order with useful alternative text', () => {
    document.body.innerHTML =
      '<main><p>Before image.</p><img src="https://example.com/figure.png" alt="A branching diagram"><p>After image.</p></main>';
    const blocks = extractBlocks();
    expect(blocks.map(block => block.text)).toEqual(['Before image.', 'A branching diagram', 'After image.']);
    expect(blocks[1].image).toEqual({ source: 'https://example.com/figure.png', alt: 'A branching diagram' });
  });
  // @feature READER-02
  it('keeps linked lazy and responsive article images', () => {
    document.body.innerHTML =
      '<main><p>Before image.</p><a href="/full"><img src="placeholder.gif" data-src="https://example.com/photo.jpg" alt="Photo"></a><picture><source srcset="https://example.com/chart.png 2x"><img alt="Chart"></picture><p>After image.</p></main>';
    expect(
      extractBlocks()
        .filter(block => block.image)
        .map(block => block.image?.source),
    ).toEqual(['https://example.com/photo.jpg', 'https://example.com/chart.png']);
  });
  // @feature READER-02
  it('preserves CNN-style CDN commas through Readability and picture-only sources', () => {
    const source = 'https://media.cnn.com/api/v1/images/stellar/prod/photo.jpg?c=original&q=w_780,c_fill';
    document.body.innerHTML = `<main><p>${'Article prose with enough detail to be selected by Readability. '.repeat(12)}</p><picture><source srcset="${source}/f_webp"><img src="${source}" alt="Article photograph"></picture><picture><source srcset="${source}/f_avif"><img alt="Responsive photograph"></picture></main>`;
    expect(
      extractBlocks()
        .filter(block => block.image)
        .map(block => block.image?.source),
    ).toEqual([source, source + '/f_avif']);
  });
  // @feature READER-02
  it('restores a lead photo outside the extracted prose without related images', () => {
    document.body.innerHTML = `<article><h1>Article title</h1><div class="image__lede"><picture><img src="https://example.com/lead.jpg" alt="Lead photograph"></picture></div><div class="article__content">${Array.from({ length: 8 }, (_, i) => `<p>Paragraph ${i}. ${'Article prose with enough detail, context, and sentences to score highly. '.repeat(8)}</p>`).join('')}<div class="related-content"><img src="https://example.com/related.jpg"></div></div></article>`;
    const blocks = extractBlocks();
    expect(blocks.filter(block => block.image).map(block => block.image?.source)).toEqual([
      'https://example.com/lead.jpg',
    ]);
    expect(blocks.findIndex(block => block.image)).toBeLessThan(
      blocks.findIndex(block => block.text.startsWith('Paragraph 0.')),
    );
  });
  // @feature READER-02
  it('recovers scroll-loaded CNBC photos from hydration data by caption', () => {
    const photo = (caption: string, body: string) =>
      `<div class="InlineImage-wrapper"><div class="InlineImage-imagePlaceholder">${body}</div><div><div class="InlineImage-imageEmbedCaption">${caption} </div><div class="InlineImage-imageEmbedCredit">Ronen Zvulun | Reuters</div></div></div>`;
    const prose = (label: string) =>
      `<div class="group">${Array.from({ length: 3 }, (_, i) => `<p>${label} ${i}. ${'Article prose with enough detail, context, and sentences to score highly. '.repeat(6)}</p>`).join('')}</div>`;
    const data = {
      page: {
        body: [
          {
            tagName: 'image',
            data: {
              url: 'https://image.cnbcfm.com/api/v1/image/2-netanyahu.jpeg?v=1',
              caption: 'Netanyahu speaks during a press conference. ',
              name: 'Press conference',
            },
          },
          {
            tagName: 'image',
            data: {
              name: 'Rally',
              url: 'https://image.cnbcfm.com/api/v1/image/3-rally.jpeg?v=1',
              caption: 'Eisenkot addresses an election rally.',
            },
          },
        ],
        related: { url: 'https://www.cnbc.com/other-story.html', description: 'Unrelated story.' },
      },
    };
    const script = `window.__s_data=${JSON.stringify(data).replaceAll('/', '\\u002F')};`;
    document.body.innerHTML = `<article><h1>Article title</h1>${photo('An airliner takes off.', '<img src="https://image.cnbcfm.com/api/v1/image/1-plane.jpeg" alt="">')}${prose('First')}${photo('Netanyahu speaks during a press conference.', '<div class="lazyload-placeholder"></div>')}${prose('Second')}<div class="lazyload-placeholder"></div>${photo('Eisenkot addresses an election rally.', '<div class="lazyload-placeholder"></div>')}${prose('Third')}</article><script>${script}</script>`;
    const blocks = extractBlocks();
    expect(blocks.filter(block => block.image).map(block => block.image?.source)).toEqual([
      'https://image.cnbcfm.com/api/v1/image/1-plane.jpeg',
      'https://image.cnbcfm.com/api/v1/image/2-netanyahu.jpeg?v=1',
      'https://image.cnbcfm.com/api/v1/image/3-rally.jpeg?v=1',
    ]);
    const index = (prefix: string) => blocks.findIndex(block => block.text.startsWith(prefix));
    expect(index('First 2.')).toBeLessThan(blocks.findIndex(block => block.image?.alt.startsWith('Netanyahu')));
    expect(blocks.findIndex(block => block.image?.alt.startsWith('Eisenkot'))).toBeLessThan(index('Third 0.'));
  });
  // @feature READER-02
  it('resolves lazy and picture sources when reusing a browser reader article', () => {
    document.body.innerHTML =
      '<div class="__reading__mode__extracted__article__body"><p>Article text.</p><img src="placeholder.gif" data-original="https://example.com/photo.jpg"><picture><source srcset="https://example.com/chart.png 2x"><img></picture><table><tr><td><img src="https://example.com/table.png"></td></tr></table></div>';
    expect(
      extractBlocks()
        .filter(block => block.image)
        .map(block => block.image?.source),
    ).toEqual(['https://example.com/photo.jpg', 'https://example.com/chart.png', 'https://example.com/table.png']);
  });
});

// @feature READER-02
it('keeps a table as the page shows it: header rows, spans, alignment and inline formatting', () => {
  document.body.innerHTML = `<main><p>Before the table.</p><table><caption>Table 1. Variants</caption>
    <thead><tr><th colspan="2" align="center">Alpha</th></tr><tr><th>Group</th><th>Variant</th></tr></thead>
    <tbody><tr><td rowspan="2">Malay</td><td align="center">αα/-<sup>SEA</sup></td></tr><tr><td>H<sub>2</sub>O<br>and <b>bold</b></td></tr></tbody></table></main>`;
  const table = extractBlocks().find(block => block.rows)!;
  expect(table.caption).toBe('Table 1. Variants');
  expect(table.headRows).toBe(2);
  expect(table.rows![0][0]).toMatchObject({ header: true, colspan: 2, align: 'center', text: 'Alpha' });
  expect(table.rows![2][0]).toMatchObject({ rowspan: 2, text: 'Malay' });
  expect(table.rows![2][1].parts).toEqual([{ text: 'αα/-' }, { text: 'SEA', tag: 'sup' }]);
  expect(table.rows![3][0].parts).toEqual([
    { text: 'H' },
    { text: '2', tag: 'sub' },
    { text: 'O' },
    { text: ' ', tag: 'br' },
    { text: 'and ' },
    { text: 'bold', tag: 'b' },
  ]);
  expect(table.text).toBe('Table 1. Variants Alpha Group Variant Malay αα/-SEA H2O and bold');

  // A paper's title and caption above the table, in the table's own wrapper, become its caption.
  document.body.innerHTML = `<main><h2>Results</h2><p>${'Long results text. '.repeat(40)}</p>
    <section class="tw"><h3>Table 2.</h3><div class="caption"><p>Incidence by country.</p></div><div><table><tr><th>Country</th></tr><tr><td>Malaysia</td></tr></table></div></section>
    <p>After the table.</p></main>`;
  const blocks = extractBlocks();
  expect(blocks.find(block => block.rows)?.caption).toBe('Table 2. Incidence by country.');
  expect(blocks.some(block => block.text === 'Table 2.' || block.text === 'Incidence by country.')).toBe(false);
});
