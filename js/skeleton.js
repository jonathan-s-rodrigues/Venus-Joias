// Skeleton loaders: preenchem as áreas enquanto o catálogo e o painel carregam.
// loja.js e admin.js substituem este conteúdo quando os dados chegam.
(() => {
  const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  const rep = (n, html) => html.repeat(n);
  const l = (w, h = 14) => `<span class="sk" style="width:${w};height:${h}px"></span>`;
  const aviso = '<span class="sk-sr" role="status">Carregando…</span>';

  // Loja
  set('products-grid', aviso + rep(8, `<div class="sk-card" aria-hidden="true"><span class="sk sk-foto"></span><div class="sk-corpo">${l('80%', 18)}${l('45%')}${l('60%', 12)}${l('100%', 40)}</div></div>`));
  set('heroTrack', `<div class="slide" aria-hidden="true"><div class="sk-corpo">${l('30%', 12)}${l('90%', 38)}${l('65%', 38)}${l('80%')}${l('160px', 44)}</div><span class="sk sk-banner"></span></div>`);

  // Painel
  set('containerPedidos', aviso + rep(3, `<div class="pedido-salvo sk-corpo" aria-hidden="true"><div class="sk-linha">${l('45%', 18)}${l('90px')}</div><div class="sk-linha">${l('55%')}${l('70px')}</div><div class="sk-linha">${l('40%')}${l('70px')}</div><div class="sk-linha">${l('90px', 30)}${l('120px', 30)}</div></div>`));
  set('listaProdutos', aviso + rep(6, `<div class="produto-card sk-corpo" aria-hidden="true">${l('100%', 180)}${l('75%', 18)}${l('50%')}${l('40%')}${l('100%', 32)}</div>`));
  set('dashboard', aviso + `<div class="dash-kpis" aria-hidden="true">${rep(4, `<div class="kpi sk-corpo">${l('60%', 10)}${l('80%', 26)}</div>`)}</div><div class="dash-grid" aria-hidden="true">${rep(2, `<div class="dash-box">${l('100%', 200)}</div>`)}</div>`);

  // Se o catálogo não responder, a cliente não fica presa na animação
  setTimeout(() => {
    if (document.querySelector('#products-grid .sk'))
      set('products-grid', '<p class="muted" style="grid-column:1/-1">O catálogo está demorando para carregar. <a href="./">Tentar novamente</a></p>');
  }, 20000);
})();
