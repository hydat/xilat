/*
 * bot.js — bot quyết định rút hay dằn.
 * Bot chỉ nhìn bài của chính nó, không biết bài người khác.
 */
(function (root) {
  const G = root.XiLat || require('./game.js');

  // Xác suất rút thêm khi điểm nằm trong "vùng xám" (đã được phép dằn)
  const DRAW_CHANCE = { 15: 0.6, 16: 0.5, 17: 0.3, 18: 0.1 };

  /** @returns {'draw'|'stand'} */
  function decide(cards, isDealer, rng = Math.random) {
    const pts = G.points(cards);
    if (pts > 21 || cards.length >= 5) return 'stand';

    const minStand = isDealer ? 15 : 16;
    if (pts < minStand) return 'draw'; // "non", bắt buộc rút

    let chance = DRAW_CHANCE[pts] || 0;
    // Đang có 4 lá và điểm thấp: thử vận may ngũ linh
    if (cards.length === 4 && pts <= 17) chance += 0.2;
    return rng() < chance ? 'draw' : 'stand';
  }

  const api = { decide };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.XiLatBot = api;
})(typeof window !== 'undefined' ? window : globalThis);
