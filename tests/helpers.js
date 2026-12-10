// "10♠" -> { rank: '10', suit: '♠' }
const card = (s) => ({ rank: s.slice(0, -1), suit: s.slice(-1) });
const cards = (text) => text.split(' ').map(card);

// Bộ bài xếp sẵn: viết theo đúng thứ tự sẽ được rút
const stacked = (text) => () => [...Array(30).fill(card('2♠')), ...cards(text).reverse()];

module.exports = { card, cards, stacked };
