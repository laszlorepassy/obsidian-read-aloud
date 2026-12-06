import test from 'node:test';
import assert from 'node:assert';
import * as v from '../src/voices.ts';

const list = [
  { key: 'en_US-amy-low', lang: 'en_US', name: 'amy', quality: 'low', installed: true },
  { key: 'en_US-lessac-medium', lang: 'en_US', name: 'lessac', quality: 'medium', installed: false },
  { key: 'hu_HU-anna-medium', lang: 'hu_HU', name: 'anna', quality: 'medium', installed: true },
  { key: 'hu_HU-imre-medium', lang: 'hu_HU', name: 'imre', quality: 'medium', installed: false },
  { key: 'de_DE-thorsten-high', lang: 'de_DE', name: 'thorsten', quality: 'high', installed: false },
];

test('the chosen voice is kept while it is installed', () => {
  assert.strictEqual(v.chooseVoice(list, 'en_US-amy-low', ['hu-HU']), 'en_US-amy-low');
});

test('otherwise an installed voice in the user\'s language', () => {
  assert.strictEqual(v.chooseVoice(list, '', ['hu-HU', 'en-US']), 'hu_HU-anna-medium');
  assert.strictEqual(v.chooseVoice(list, 'hu_HU-imre-medium', ['en']), 'en_US-amy-low');
  assert.strictEqual(v.chooseVoice(list, '', ['fr-FR']), 'en_US-amy-low');
  assert.strictEqual(v.chooseVoice(list.map((x) => ({ ...x, installed: false })), '', ['en']), null);
});

test('a note\'s lang property: de, de-AT, de_AT, DE-at; nothing else', () => {
  assert.strictEqual(v.noteLanguage({ lang: 'de' }), 'de');
  assert.strictEqual(v.noteLanguage({ lang: ' de-AT ' }), 'de-AT');
  assert.strictEqual(v.noteLanguage({ lang: 'de_AT' }), 'de-AT');
  assert.strictEqual(v.noteLanguage({ lang: 'DE-at' }), 'de-at');
  assert.strictEqual(v.noteLanguage({ lang: 'German' }), null);
  assert.strictEqual(v.noteLanguage({ lang: ['de'] }), null);
  assert.strictEqual(v.noteLanguage({ title: 'x' }), null);
  assert.strictEqual(v.noteLanguage(undefined), null);
});

test('a note in another language is read by an installed voice in it', () => {
  const two = [...list, { key: 'de_DE-thorsten-high', lang: 'de_DE', name: 'thorsten', quality: 'high', installed: true },
    { key: 'de_AT-anna-medium', lang: 'de_AT', name: 'anna', quality: 'medium', installed: true }];
  assert.strictEqual(v.voiceForLanguage(two, 'en_US-amy-low', 'de'), 'de_DE-thorsten-high');
  assert.strictEqual(v.voiceForLanguage(two, 'en_US-amy-low', 'de-DE'), 'de_DE-thorsten-high');
  assert.strictEqual(v.voiceForLanguage(two, 'en_US-amy-low', 'de-at'), 'de_AT-anna-medium');
  assert.strictEqual(v.voiceForLanguage(two, 'de_DE-thorsten-high', 'de-AT'), 'de_DE-thorsten-high', 'the chosen voice speaks it');
  assert.strictEqual(v.voiceForLanguage(two, 'en_US-amy-low', 'en-GB'), 'en_US-amy-low');
  assert.strictEqual(v.voiceForLanguage(two, 'en_US-amy-low', 'hu'), 'hu_HU-anna-medium');
  assert.strictEqual(v.voiceForLanguage(list, 'en_US-amy-low', 'de'), null, 'thorsten is not installed');
  assert.strictEqual(v.voiceForLanguage(list, 'en_US-amy-low', 'fr'), null);
});

test('of several voices in the note\'s language, the better quality reads', () => {
  const german = [...list, { key: 'de_DE-kerstin-low', lang: 'de_DE', name: 'kerstin', quality: 'low', installed: true },
    { key: 'de_DE-mls-medium', lang: 'de_DE', name: 'mls', quality: 'medium', installed: true },
    { key: 'de_DE-eva_k-x_low', lang: 'de_DE', name: 'eva_k', quality: 'x_low', installed: true }];
  assert.strictEqual(v.voiceForLanguage(german, 'en_US-amy-low', 'de'), 'de_DE-mls-medium');
  assert.strictEqual(v.voiceForLanguage(german, 'de_DE-kerstin-low', 'de'), 'de_DE-kerstin-low', 'the chosen one stays');
});

test('preferred language for downloads', () => {
  assert.strictEqual(v.preferredLanguage(list, ['de']), 'de_DE');
  assert.strictEqual(v.preferredLanguage(list, ['hu-HU']), 'hu_HU');
  assert.strictEqual(v.preferredLanguage(list, ['ja']), 'en_US');
});

test('names and samples', () => {
  assert.strictEqual(v.languageName('hu_HU'), 'Hungarian (Hungary)');
  assert.strictEqual(v.voiceLabel(list[2]), 'Hungarian (Hungary) – Anna (medium)');
  assert.strictEqual(v.voiceName({ name: 'en_voice', quality: 'x_low' }), 'En voice (x low)');
  assert.strictEqual(v.sampleText(list[2]), 'Jó napot, így szól ez a hang.');
  assert.deepStrictEqual(v.languages(list).map((l) => l.lang), ['en_US', 'de_DE', 'hu_HU']);
});
