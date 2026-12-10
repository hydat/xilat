const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/game.js');
const { cards } = require('./helpers.js');

test('bộ bài có 52 lá khác nhau, xáo không mất lá', () => {
  const key = (d) => d.map((c) => c.rank + c.suit).sort();
  const deck = G.shuffle(G.newDeck());
  assert.equal(new Set(key(deck)).size, 52);
  assert.deepEqual(key(deck), key(G.newDeck()));
});

test('tính điểm, gồm giá trị Át theo số lá', () => {
  const table = [
    ['K♠ 7♥', 17],
    ['A♠ 4♥', 15], // 2 lá: Át = 11
    ['A♠ 5♥ 5♦', 20], // 3 lá: Át = 10
    ['A♠ K♥ 5♦', 16], // 3 lá: Át = 1 để không quắc
    ['A♠ A♥ 9♦', 20],
    ['A♠ 5♥ 5♦ 2♣', 13], // 4 lá: Át = 1
    ['A♠ A♥ A♦ A♣ 2♠', 6],
  ];
  for (const [hand, expected] of table) assert.equal(G.points(cards(hand)), expected, hand);
});

test('phân loại bài', () => {
  const name = (h) => G.classify(cards(h)).name;
  assert.equal(name('A♠ A♥'), 'Xì bàn');
  assert.equal(name('A♠ K♥'), 'Xì dách');
  assert.equal(name('10♠ A♥'), 'Xì dách');
  assert.equal(name('K♠ Q♥ 5♦'), 'Quắc');
  assert.equal(name('2♠ 3♥ 4♦ 2♣ 5♣'), 'Ngũ linh');
  assert.equal(name('K♠ Q♥ 2♦ 2♣ 5♣'), 'Quắc');
  assert.equal(name('7♠ 7♥ 7♦'), '21 điểm'); // 21 bằng 3 lá không phải xì dách
});

test('điều kiện dằn: người chơi 16, nhà cái 15, hoặc đủ 5 lá', () => {
  assert.equal(G.canStand(cards('K♠ 5♥'), false), false);
  assert.equal(G.canStand(cards('K♠ 6♥'), false), true);
  assert.equal(G.canStand(cards('K♠ 4♥'), true), false);
  assert.equal(G.canStand(cards('K♠ 5♥'), true), true);
  assert.equal(G.canStand(cards('2♠ 2♥ 2♦ 2♣ 3♠'), false), true);
});

test('hết giờ: chưa đủ điểm thì rút, đủ hoặc quắc thì dằn', () => {
  assert.equal(G.autoAction(cards('K♠ 5♥'), false), 'hit');
  assert.equal(G.autoAction(cards('K♠ 5♥'), true), 'stand');
  assert.equal(G.autoAction(cards('K♠ 6♥'), false), 'stand');
  assert.equal(G.autoAction(cards('K♠ Q♥ 5♦'), false), 'stand');
});

test('so bài và hệ số thưởng', () => {
  const table = [
    ['K♠ 9♥', 'K♦ 8♥', 'win', 1],
    ['K♠ 8♥', 'K♦ 9♥', 'lose', 1],
    ['K♠ 9♥', 'Q♦ 9♦', 'draw', 0],
    ['A♠ K♥', 'K♦ 9♥', 'win', 2],
    ['K♠ 9♥', 'A♦ A♥', 'lose', 3],
    ['A♠ A♣', 'A♦ K♥', 'win', 3],
    ['A♠ K♣', 'A♦ Q♥', 'draw', 0],
    ['2♠ 3♥ 4♦ 2♣ 5♣', '7♠ 7♥ 7♦', 'win', 2], // ngũ linh thắng 21 thường
    ['2♠ 3♥ 4♦ 2♣ 5♣', 'A♦ K♥', 'lose', 2], // thua xì dách
    ['K♠ Q♥ 5♦', 'K♦ 7♥', 'lose', 1],
    ['K♠ 7♥', 'K♦ Q♥ 5♣', 'win', 1],
    ['K♠ Q♥ 5♦', 'K♦ Q♣ 5♣', 'lose', 1], // cùng quắc: nhà cái ăn
  ];
  for (const [p, d, result, mult] of table)
    assert.deepEqual(G.compare(cards(p), cards(d)), { result, mult }, `${p} vs ${d}`);
});

test('tiền cược: số nguyên từ 1 đến 1000', () => {
  for (const ok of ['1', '50', '1000', ' 7 ']) assert.equal(G.parseBet(ok), Number(ok), ok);
  for (const bad of ['0', '1001', '-5', '2.5', '1e2', 'abc', '']) assert.equal(G.parseBet(bad), null, bad);
  assert.equal(G.isValidBet('50'), false);
});
