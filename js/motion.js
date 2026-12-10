// Vênus Joias — comportamento de movimento (não altera lógica da loja)
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = s => document.querySelector(s);

// Header + barra de progresso
const bar = Object.assign(document.createElement('div'), { id: 'scrollbar' });
document.body.appendChild(bar);
const onScroll = () => {
  const y = scrollY, h = document.documentElement.scrollHeight - innerHeight;
  $('.header')?.classList.toggle('scrolled', y > 24);
  bar.style.width = h > 0 ? (y / h * 100) + '%' : '0';
};
addEventListener('scroll', onScroll, { passive: true }); onScroll();

// Revelar ao rolar (inclui cards criados depois pelo loja.js)
const io = reduce ? null : new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}), { threshold: .12, rootMargin: '0px 0px -40px 0px' });

function tag(root = document) {
  root.querySelectorAll?.('.product-card:not(.rv), .sec-head:not(.rv), .perks li:not(.rv), .toolbar:not(.rv)').forEach((el, i) => {
    el.classList.add('rv');
    el.style.setProperty('--d', Math.min(i % 8, 7) * 70 + 'ms');
    io ? io.observe(el) : el.classList.add('in');
  });
}
tag();
new MutationObserver(m => m.forEach(r => r.addedNodes.forEach(n => n.nodeType === 1 && (n.matches?.('.product-card') ? tag(n.parentNode) : tag(n)))))
  .observe(document.body, { childList: true, subtree: true });

// Contador da sacola "pula" quando muda
const cc = $('#cart-count');
if (cc) new MutationObserver(() => { cc.classList.remove('bump'); void cc.offsetWidth; cc.classList.add('bump'); })
  .observe(cc, { childList: true, characterData: true, subtree: true });

// Inclinação sutil da imagem do hero seguindo o mouse (só desktop)
if (!reduce && matchMedia('(hover:hover)').matches) {
  const hero = $('#hero');
  hero?.addEventListener('pointermove', e => {
    const r = hero.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    hero.querySelectorAll('.slide img').forEach(img => img.style.translate = `${x * -14}px ${y * -10}px`);
  });
  hero?.addEventListener('pointerleave', () => hero.querySelectorAll('.slide img').forEach(i => i.style.translate = ''));
}
