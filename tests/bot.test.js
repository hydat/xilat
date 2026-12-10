const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/game.js');
const Bot = require('../js/bot.js');
const { cards } = require('./helpers.js');

const always = () => 0; // luôn chọn rút nếu còn được chọn
const never = () => 0.999;

test('chưa đủ điểm thì bắt buộc rút', () => {
  assert.equal(Bot.decide(cards('K♠ 5♥'), false, never), 'draw');
  assert.equal(Bot.decide(cards('K♠ 4♥'), true, never), 'draw');
});

test('từ 19 điểm, quắc hoặc đủ 5 lá thì dằn', () => {
  for (const hand of ['K♠ 9♥', 'K♠ Q♥ 5♦', '2♠ 2♥ 2♦ 2♣ 3♠'])
    assert.equal(Bot.decide(cards(hand), false, always), 'stand', hand);
});

test('vùng 15-18 điểm quyết định theo xác suất', () => {
  assert.equal(Bot.decide(cards('K♠ 5♥'), true, always), 'draw');
  assert.equal(Bot.decide(cards('K♠ 5♥'), true, never), 'stand');
});

test('chơi 5000 tay ngẫu nhiên: không quá 5 lá, không dằn khi non', () => {
  for (let i = 0; i < 5000; i++) {
    const deck = G.shuffle(G.newDeck());
    const hand = [deck.pop(), deck.pop()];
    while (!G.isFinished(hand) && Bot.decide(hand, false) === 'draw') hand.push(deck.pop());
    assert.ok(hand.length <= 5);
    assert.ok(G.isFinished(hand) || G.canStand(hand, false));
  }
});
