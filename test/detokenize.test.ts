import { expect, test } from 'vitest';
import { detokenize } from '@fxembed/atmosphere/helpers';

const answer = (...results: { text?: string; entities?: object }[]) =>
  results.map(result => JSON.stringify({ result })).join('\n');

test('a piece without text, as at each end of a hashtag, adds nothing to the translation', () => {
  const stream = answer(
    { text: 'Snow Sparkle Encore Outfit\n\n' },
    { entities: {} },
    { text: '＃SWEETSTEADY\n' },
    { entities: {} },
    { text: '＃すいすて' },
    { entities: {} }
  );

  expect(detokenize(stream, {})).toMatchObject({
    result: { text: 'Snow Sparkle Encore Outfit\n\n＃SWEETSTEADY\n＃すいすて' }
  });
});

test('a translation can start with a piece without text', () => {
  expect(detokenize(answer({ entities: {} }, { text: '#NHK紅白' }), {})).toMatchObject({
    result: { text: '#NHK紅白' }
  });
});
