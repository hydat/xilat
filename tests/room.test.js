const test = require('node:test');
const assert = require('node:assert/strict');
const { Room, MAX_GUESTS } = require('../js/room.js');
const { stacked } = require('./helpers.js');

// Thứ tự chia: khách 1, khách 2, nhà cái, rồi lặp lại; sau đó là các lá rút thêm
function setup(deck, names = ['a']) {
  const room = new Room('Cái', stacked(deck));
  for (const id of names) {
    room.addPlayer(id, id.toUpperCase());
    room.setReady(id, true);
  }
  return room;
}
const player = (room, id) => room.find(id);

test('tối đa 4 khách, không trùng id, tên được cắt gọn', () => {
  const room = new Room('Cái');
  for (let i = 0; i < MAX_GUESTS; i++) assert.equal(room.addPlayer('p' + i, 'x'.repeat(40)), true);
  assert.equal(room.addPlayer('p9', 'thừa'), false);
  assert.equal(room.addPlayer('p0', 'trùng'), false);
  assert.equal(player(room, 'p0').name.length, 16);
});

test('chỉ chia bài khi tất cả khách đã sẵn sàng', () => {
  const room = new Room('Cái');
  assert.equal(room.startRound(), false, 'chưa có khách');
  room.addPlayer('a', 'A');
  room.addPlayer('b', 'B');
  room.setReady('a', true);
  assert.equal(room.startRound(), false);
  room.setReady('b', true);
  assert.equal(room.startRound(), true);
  assert.ok(room.guests.every((p) => !p.ready), 'ván sau phải sẵn sàng lại');
});

test('một ván: theo lượt, nhà cái sau cùng, tính tiền từ 0 và cho phép âm', () => {
  const room = setup('10♠ 9♠ 10♥ 10♦ 9♦ 8♥', ['a', 'b']); // a=20, b=18, cái=18
  assert.equal(player(room, 'a').chips, 0);
  room.setBet('b', 70);
  room.startRound();
  assert.equal(room.turnId, 'a');
  assert.equal(room.stand('b'), false, 'chưa tới lượt');
  assert.equal(room.stand('a'), true);
  assert.equal(room.turnId, 'b');
  room.stand('b');
  assert.equal(room.turnId, 'host');
  room.stand('host');
  assert.equal(room.phase, 'ended');
  assert.equal(player(room, 'a').chips, 50);
  assert.equal(player(room, 'b').chips, 0); // hoà
  assert.equal(room.dealerNet, -50);
});

test('thua thì số tiền âm', () => {
  const room = setup('10♠ 10♥ 7♠ 9♥');
  room.setBet('a', 1000);
  room.startRound();
  room.stand('a');
  room.stand('host');
  assert.equal(player(room, 'a').chips, -1000);
  assert.equal(room.dealerNet, 1000);
});

test('không cho dằn khi chưa đủ điểm', () => {
  const room = setup('10♠ 10♥ 5♠ 9♥');
  room.startRound();
  assert.equal(room.stand('a'), false);
});

test('quắc dưới 5 lá: giữ lượt, không rút thêm, đếm lại giờ', () => {
  const room = setup('10♠ 10♥ 5♠ 9♥ K♣');
  room.startRound();
  const seq = room.turnSeq;
  assert.equal(room.hit('a'), true);
  assert.equal(room.turnId, 'a');
  assert.ok(room.turnSeq > seq);
  assert.equal(room.hit('a'), false);
  room.autoAct();
  assert.equal(room.turnId, 'host');
});

test('đủ 5 lá thì tự qua lượt, dù ngũ linh hay quắc', () => {
  for (const last of ['3♠', 'K♠']) {
    const room = setup(`2♠ 10♦ 2♥ 8♦ 2♦ 2♣ ${last}`);
    room.startRound();
    room.hit('a');
    room.hit('a');
    room.hit('a');
    assert.equal(player(room, 'a').hand.length, 5);
    assert.equal(room.turnId, 'host', last);
  }
});

test('hết giờ: rút khi non, dằn khi đủ', () => {
  const room = setup('10♠ 10♥ 3♠ 9♥ 4♣');
  room.startRound(); // a = 13
  room.autoAct();
  assert.equal(player(room, 'a').hand.length, 3); // 17 điểm
  assert.equal(room.turnId, 'a');
  room.autoAct();
  assert.equal(room.turnId, 'host');
});

test('nhà cái có xì dách: lật ngay, không ai được rút', () => {
  const room = setup('10♠ A♥ 5♠ K♥');
  room.startRound();
  assert.equal(room.phase, 'ended');
  assert.equal(room.hit('a'), false);
  assert.equal(player(room, 'a').chips, -100);
});

test('khách có xì dách thì bỏ qua lượt của họ', () => {
  const room = setup('A♠ 10♥ 10♠ K♠ 7♥ 8♥', ['a', 'b']);
  room.startRound();
  assert.equal(room.turnId, 'b');
});

test('bài chưa lật của người khác không có trong bản nhìn', () => {
  const room = setup('10♠ 9♠ 10♥ 10♦ 9♦ 8♥', ['a', 'b']);
  room.startRound();
  const seen = room.viewFor('a').players;
  assert.equal(seen.find((p) => p.id === 'a').cards.length, 2);
  for (const id of ['b', 'host']) {
    assert.equal(seen.find((p) => p.id === id).cards, null);
    assert.equal(seen.find((p) => p.id === id).count, 2);
  }
  room.stand('a'); room.stand('b'); room.stand('host');
  assert.ok(room.viewFor('a').players.every((p) => p.cards.length === 2));
});

test('tiền cược không hợp lệ hoặc đổi giữa ván bị từ chối', () => {
  const room = setup('10♠ 10♥ 7♠ 9♥');
  for (const bad of [0, 1001, -1, 2.5, '50', NaN]) assert.equal(room.setBet('a', bad), false, String(bad));
  assert.equal(room.setBet('host', 50), false);
  room.startRound();
  assert.equal(room.setBet('a', 10), false);
});

test('mời ra: chỉ giữa các ván, không mời được nhà cái', () => {
  const room = setup('10♠ 9♠ 10♥ 10♦ 9♦ 8♥', ['a', 'b']);
  assert.equal(room.kick('host'), false);
  room.startRound();
  assert.equal(room.kick('a'), false);
  room.stand('a'); room.stand('b'); room.stand('host');
  assert.equal(room.kick('a'), true);
  assert.equal(room.find('a'), undefined);
});

test('người đang tới lượt rời đi: chuyển lượt', () => {
  const room = setup('10♠ 9♠ 10♥ 10♦ 9♦ 8♥', ['a', 'b']);
  room.startRound();
  room.removePlayer('a');
  assert.equal(room.turnId, 'b');
});

test('mọi người chơi rời giữa ván: ván bị huỷ', () => {
  const room = setup('10♠ 10♥ 7♠ 9♥');
  room.startRound();
  room.removePlayer('a');
  assert.equal(room.phase, 'waiting');
  assert.equal(room.turnId, null);
  assert.equal(room.dealerNet, 0);
});

test('vào giữa ván thì đứng ngoài đến ván sau', () => {
  const room = setup('10♠ 10♥ 7♠ 9♥');
  room.startRound();
  room.addPlayer('b', 'B');
  assert.equal(player(room, 'b').hand.length, 0);
  assert.equal(room.setReady('b', true), false);
  room.stand('a'); room.stand('host');
  assert.equal(player(room, 'b').result, null);
  assert.equal(player(room, 'b').chips, 0);
});
