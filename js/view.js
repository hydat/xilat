/*
 * view.js — hàm vẽ dùng chung cho chơi với máy và chơi với người.
 */
(function (root) {
  const G = root.XiLat;

  // Tên và dữ liệu từ máy khác gửi tới phải được escape trước khi đưa vào HTML
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function cardHTML(c, faceUp = true) {
    if (!faceUp || !c) return '<div class="card back"></div>';
    const red = c.suit === '♥' || c.suit === '♦' ? ' red' : '';
    return `<div class="card${red}"><span class="r">${esc(c.rank)}</span><span class="s">${esc(c.suit)}</span></div>`;
  }

  function scoreLabel(cards) {
    if (!cards.length) return '';
    const c = G.classify(cards);
    if (c.level === G.LEVEL.QUAC) return `Quắc (${c.points})`;
    if (c.level === G.LEVEL.NGU_LINH) return `Ngũ linh (${c.points})`;
    return c.name;
  }

  // Tiền ăn/thua: xanh khi dương, đỏ khi âm
  function money(value) {
    const n = Number(value);
    const kind = n > 0 ? 'pos' : n < 0 ? 'neg' : 'zero';
    return `<b class="money ${kind}">${n > 0 ? '+' : ''}${n}</b>`;
  }

  root.XiLatView = { esc, cardHTML, scoreLabel, money };
})(window);
