const { countWords, extractLinkTargets } = require('../resolvers/adf');

function textNode(text) {
  return { type: 'text', text };
}

function linkTextNode(text, href) {
  return { type: 'text', text, marks: [{ type: 'link', attrs: { href } }] };
}

function paragraph(...content) {
  return { type: 'paragraph', content };
}

function doc(...content) {
  return { type: 'doc', content };
}

describe('countWords', () => {
  test('đếm đúng word count từ nhiều text node', () => {
    const adf = doc(paragraph(textNode('Hello world')), paragraph(textNode('foo bar baz')));
    expect(countWords(adf)).toBe(5);
  });

  test('trả 0 khi document rỗng', () => {
    expect(countWords(doc())).toBe(0);
  });

  test('trả 60 words cho page vượt threshold tooShort (kiểm tra không vô tình đếm sai)', () => {
    const words = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
    const adf = doc(paragraph(textNode(words)));
    expect(countWords(adf)).toBe(60);
  });
});

describe('extractLinkTargets', () => {
  test('trích pageId từ text mark type link', () => {
    const adf = doc(
      paragraph(linkTextNode('Setup Guide', 'https://site.atlassian.net/wiki/spaces/ENG/pages/12345/Setup+Guide'))
    );
    expect(extractLinkTargets(adf)).toEqual(['12345']);
  });

  test('trích pageId từ inlineCard/blockCard (Smart Link)', () => {
    const adf = doc(
      paragraph({ type: 'inlineCard', attrs: { url: 'https://site.atlassian.net/wiki/spaces/ENG/pages/999' } }),
      { type: 'blockCard', attrs: { url: 'https://site.atlassian.net/wiki/spaces/ENG/pages/888/Other' } }
    );
    expect(extractLinkTargets(adf).sort()).toEqual(['888', '999']);
  });

  test('bỏ qua URL không phải Confluence page link', () => {
    const adf = doc(paragraph(linkTextNode('External', 'https://example.com/not-a-page')));
    expect(extractLinkTargets(adf)).toEqual([]);
  });

  test('không duplicate khi cùng 1 pageId được link nhiều lần', () => {
    const adf = doc(
      paragraph(linkTextNode('a', 'https://site.atlassian.net/wiki/spaces/ENG/pages/1')),
      paragraph(linkTextNode('b', 'https://site.atlassian.net/wiki/spaces/ENG/pages/1'))
    );
    expect(extractLinkTargets(adf)).toEqual(['1']);
  });
});
