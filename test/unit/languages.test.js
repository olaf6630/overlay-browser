const { test } = require('node:test');
const assert = require('node:assert/strict');
const { matchLanguage } = require('../../languages');

const CODES = ['de', 'en', 'it', 'pt', 'zh-Hans'];
const match = (tags, codes = CODES) => matchLanguage(tags, codes, 'en');

test('matchLanguage: exact tag, then base language', () => {
  assert.equal(match(['it-IT']), 'it');
  assert.equal(match(['pt-BR']), 'pt');
  assert.equal(match(['pt-BR'], ['en', 'pt', 'pt-BR']), 'pt-BR');
  assert.equal(match(['PT-br'], ['en', 'pt-BR']), 'pt-BR');
  assert.equal(match(['de_AT']), 'de');
});

test('matchLanguage: the first system language available, else the fallback', () => {
  assert.equal(match(['ja-JP', 'de-DE', 'it-IT']), 'de');
  assert.equal(match(['ja-JP', 'ko-KR']), 'en');
  assert.equal(match([]), 'en');
});

test('matchLanguage: Chinese by script, else by region', () => {
  for (const tag of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-CN', 'zh-Hans-HK', 'zh_CN']) {
    assert.equal(match([tag]), 'zh-Hans', tag);
  }
  // Traditional Chinese is not Simplified: the next system language, or the fallback.
  for (const tag of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-TW', 'zh-Hant-CN']) {
    assert.equal(match([tag]), 'en', tag);
    assert.equal(match([tag, 'it-IT']), 'it', tag);
    assert.equal(match([tag], [...CODES, 'zh-Hant']), 'zh-Hant', tag);
  }
});
