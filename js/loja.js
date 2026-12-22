import { db, auth } from './firebase.js';
import { collection, getDocs, addDoc } from "https://www.gstatic.com/firebasejs/9.22.1/firebase-firestore.js";
import { exigirLogin } from './login.js';
import { CONFIG as C } from './config.js';
import { truckStart } from './truck.js';

const $ = id => document.getElementById(id) || (console.warn('[loja] elemento ausente no HTML:', id), document.createElement('div'));
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CAT = { pulseiras: 'Pulseiras', colares: 'Colares', brincos: 'Brincos', conjuntos: 'Conjuntos', correntes: 'Correntes', tornozeleiras: 'Tornozeleiras', acessorios: 'Acessórios', itens: 'Itens' };
const catLabel = c => CAT[c] || (c.charAt(0).toUpperCase() + c.slice(1));
const normCat = c => String(c || 'itens').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_') || 'itens';
const linkEncomenda = p => `https://api.whatsapp.com/send?phone=${C.WHATSAPP}&text=${encodeURIComponent(`Olá! Quero encomendar: ${p.nome} (${catLabel(p.categoria)}). Pode me informar preço e prazo?${p.personalizacao === 'alianca' ? ' Número da aliança: ' : ''}`)}`;

let PRODUCTS = [], cat = 'todos', termo = '', ordem = 'rel', pdpId = null, pdpQtd = 1, lastOrder = null;
let cart = new Map(Object.entries(JSON.parse(localStorage.getItem('venus_cart') || '{}')));
let freteSel = null, freteOpts = [];
const save = () => localStorage.setItem('venus_cart', JSON.stringify(Object.fromEntries(cart)));

function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 1800); }

/* ---------- Carrossel genérico ---------- */
function carousel(root, track, dotsEl, auto = 0) {
  const slides = [...track.children]; if (!slides.length) return;
  dotsEl.innerHTML = slides.map((_, i) => `<button aria-label="Slide ${i + 1}"></button>`).join('');
  const dots = [...dotsEl.children]; let idx = 0, timer;
  const go = i => { idx = (i + slides.length) % slides.length; track.scrollTo({ left: idx * track.clientWidth, behavior: 'smooth' }); };
  const mark = () => { idx = Math.round(track.scrollLeft / track.clientWidth); dots.forEach((d, i) => d.classList.toggle('on', i === idx)); };
  track.addEventListener('scroll', mark, { passive: true }); mark();
  dots.forEach((d, i) => d.onclick = () => go(i));
  root.querySelector('.prev').onclick = () => go(idx - 1);
  root.querySelector('.next').onclick = () => go(idx + 1);
  const start = () => { if (auto) { clearInterval(timer); timer = setInterval(() => go(idx + 1), auto); } };
  ['pointerdown', 'mouseenter', 'focusin'].forEach(e => root.addEventListener(e, () => clearInterval(timer)));
  ['mouseleave', 'pointerup'].forEach(e => root.addEventListener(e, start)); start();
}

function renderHero() {
  const dest = PRODUCTS.filter(p => p.destaque && p.imagem).slice(0, 4);
  const brand = `<div class="slide brand"><div><span class="tag">Vênus Joias</span><h1>Detalhes que contam histórias</h1><p>Uma seleção curada de joias com acabamento delicado, feita para elevar o seu dia a dia com sofisticação.</p><a href="#catalogo" class="btn btn-primary"><i class="fa-solid fa-gem"></i> Ver coleção</a></div><img src="Imagens/venusjoiaslogo.jpeg" alt="Vênus Joias"></div>`;
  const items = dest.map(p => `<div class="slide"><div><span class="tag">Destaque • ${esc(catLabel(p.categoria))}</span><h1>${esc(p.nome)}</h1><p>${p.estoque > 0 ? `${BRL.format(p.preco)} • ou ${C.PARCELAS_MAX}x de ${BRL.format(p.preco / C.PARCELAS_MAX)}` : 'Sob encomenda: consulte preço e prazo'}</p><button class="btn btn-primary" data-open="${p.id}">Ver detalhes</button></div><img src="${p.imagem}" alt="${esc(p.nome)}"></div>`).join('');
  $('heroTrack').innerHTML = brand + items;
  carousel($('hero'), $('heroTrack'), $('heroDots'), 6000);
}

/* ---------- Catálogo ---------- */
const card = p => {
  const ok = p.estoque > 0, low = ok && p.estoque <= 2;
  return `<article class="product-card" data-open="${p.id}">
    ${!ok ? '<span class="badge">Sob encomenda</span>' : p.destaque ? '<span class="badge">Destaque</span>' : low ? '<span class="badge">Últimas unidades</span>' : ''}
    <img class="product-img" src="${p.imagem || ''}" alt="${esc(p.nome)}" loading="lazy">
    <div class="product-info"><div>
      <div class="product-title">${esc(p.nome)}</div>
      <div class="product-meta"><div class="product-cat">${esc(catLabel(p.categoria))}</div>${ok ? `<div class="product-price">${BRL.format(p.preco)}</div>` : ''}</div>
      ${ok ? `<div class="product-sub">ou ${C.PARCELAS_MAX}x de ${BRL.format(p.preco / C.PARCELAS_MAX)}</div>` : '<div class="product-sub">Consulte preço e prazo</div>'}${p.personalizacao !== 'nenhuma' ? '<div class="product-sub">✍️ Personalizável</div>' : ''}</div>
      ${ok ? `<button class="btn-add" data-add="${p.id}">Adicionar à sacola</button>` : `<a class="btn-add btn-encomendar" data-encomendar href="${esc(linkEncomenda(p))}" target="_blank" rel="noopener">Encomendar</a>`}</div></article>`;
};

function filtered() {
  let l = PRODUCTS.filter(p => (cat === 'todos' || p.categoria === cat) && (!termo || (p.nome + ' ' + catLabel(p.categoria)).toLowerCase().includes(termo)));
  if (ordem === 'menor') l.sort((a, b) => (a.estoque <= 0) - (b.estoque <= 0) || (a.estoque > 0 ? a.preco - b.preco : 0));
  else if (ordem === 'maior') l.sort((a, b) => (a.estoque <= 0) - (b.estoque <= 0) || (a.estoque > 0 ? b.preco - a.preco : 0));
  else if (ordem === 'az') l.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  else l.sort((a, b) => (b.estoque > 0) - (a.estoque > 0) || b.destaque - a.destaque || b.created - a.created);
  return l;
}

function renderCatalog() {
  const l = filtered();
  $('resultCount').textContent = `${l.length} ${l.length === 1 ? 'peça' : 'peças'}`;
  $('products-grid').innerHTML = l.length ? l.map(card).join('') : '<p class="muted" style="grid-column:1/-1">Nenhuma peça encontrada. Tente outra busca ou categoria.</p>';
}

function renderFilters() {
  const cats = ['todos', ...[...new Set(PRODUCTS.map(p => p.categoria))].sort((a, b) => catLabel(a).localeCompare(catLabel(b), 'pt-BR'))];
  const mk = (cls) => cats.map(c => `<button class="${cls} ${c === cat ? 'active' : ''}" data-cat="${c}">${c === 'todos' ? 'Todos' : esc(catLabel(c))}</button>`).join('');
  $('filters').innerHTML = mk('filter-btn'); $('menu-categories').innerHTML = mk('menu-filter-btn');
}

function renderDestaques() {
  const d = PRODUCTS.filter(p => p.destaque && p.estoque > 0);
  $('destaques-sec').hidden = !d.length;
  $('destaquesTrack').innerHTML = d.map(card).join('');
}

/* ---------- Detalhe ---------- */
function openPdp(id) {
  const p = PRODUCTS.find(x => x.id === id); if (!p) return; pdpId = id; pdpQtd = 1;
  $('pdpImg').src = p.imagem || ''; $('pdpImg').alt = p.nome; $('pdpCat').textContent = catLabel(p.categoria); $('pdpNome').textContent = p.nome;
  $('pdpPreco').textContent = BRL.format(p.preco);
  $('pdpParc').textContent = `ou ${C.PARCELAS_MAX}x de ${BRL.format(p.preco / C.PARCELAS_MAX)} no cartão`;
  $('pdpPix').textContent = C.DESCONTO_PIX ? `${BRL.format(p.preco * (1 - C.DESCONTO_PIX))} no Pix (${Math.round(C.DESCONTO_PIX * 100)}% off)` : '';
  $('pdpEstoque').innerHTML = p.estoque > 0 ? `<span class="stock-badge">Em estoque: ${p.estoque}</span>` : '<span class="stock-badge out">Esgotado</span>';
  $('pdpAdd').disabled = p.estoque <= 0; $('pdpQtd').textContent = 1;
  const pers = p.personalizacao !== 'nenhuma';
  $('pdpPers').hidden = !pers; $('pdpQtyBox').hidden = pers;      // peça personalizada: 1 por vez
  $('pdpTamBox').hidden = p.personalizacao !== 'alianca'; $('pdpGravBox').hidden = true;
  $('pdpGravar').checked = false; $('pdpTamanho').value = ''; $('pdpGravTexto').value = ''; $('pdpPersErro').textContent = '';
  $('pdpGravPreco').textContent = `(+ ${BRL.format(p.gravacaoPreco)})`;
  const ok = p.estoque > 0;
  $('pdpAdd').hidden = !ok; $('pdpEncomendar').hidden = ok;
  if (!ok) {
    ['pdpPreco', 'pdpParc', 'pdpPix'].forEach(i => $(i).textContent = '');
    $('pdpPers').hidden = true; $('pdpQtyBox').hidden = true;
    $('pdpEstoque').innerHTML = '<span class="stock-badge">Sob encomenda: consulte preço e prazo</span>';
    $('pdpEncomendar').href = linkEncomenda(p);
  }
  $('pdp').classList.add('open');
}
$('pdpMais').onclick = () => { const p = PRODUCTS.find(x => x.id === pdpId); if (p && pdpQtd < p.estoque) $('pdpQtd').textContent = ++pdpQtd; };
$('pdpMenos').onclick = () => { if (pdpQtd > 1) $('pdpQtd').textContent = --pdpQtd; };
$('pdpGravar').onchange = () => { $('pdpGravBox').hidden = !$('pdpGravar').checked; };
$('pdpAdd').onclick = () => {
  const p = PRODUCTS.find(x => x.id === pdpId); if (!p) return;
  let grav = null;
  if (p.personalizacao !== 'nenhuma') {
    const e = m => { $('pdpPersErro').textContent = m; };
    const tam = $('pdpTamanho').value.trim(), gravar = $('pdpGravar').checked, texto = $('pdpGravTexto').value.trim();
    if (p.personalizacao === 'alianca' && !/^\d{1,2}$/.test(tam)) return e('Informe o número da aliança (somente números).');
    if (gravar && texto.length < 2) return e('Digite o texto que será gravado.');
    if (p.personalizacao === 'alianca' || gravar) grav = { tamanho: p.personalizacao === 'alianca' ? tam : '', texto: gravar ? texto : '' };
  }
  addToCart(pdpId, grav ? 1 : pdpQtd, grav); $('pdp').classList.remove('open');
};
$('pdpClose').onclick = () => $('pdp').classList.remove('open');
$('pdp').onclick = e => { if (e.target === $('pdp')) $('pdp').classList.remove('open'); };

/* ---------- Sacola ---------- */
const qtdNoCarrinho = id => [...cart.values()].filter(c => c.id === id).reduce((n, c) => n + c.qtd, 0);
function addToCart(id, q = 1, grav = null) {
  const p = PRODUCTS.find(x => x.id === id); if (!p || p.estoque <= 0) return;
  const tem = qtdNoCarrinho(id);
  if (tem + q > p.estoque) { toast(`Só temos ${p.estoque} em estoque`); q = p.estoque - tem; if (q <= 0) return; }
  if (grav) { const key = id + '#' + Math.random().toString(36).slice(2, 8); cart.set(key, { key, id, qtd: 1, grav }); }
  else { const cur = cart.get(id); cart.set(id, { key: id, id, qtd: (cur?.qtd || 0) + q, grav: null }); }
  save(); renderCart(); view('cart'); openCart();
}
const items = () => [...cart.entries()].map(([key, c]) => {
  const p = PRODUCTS.find(x => x.id === c.id); if (!p) return null;
  const grav = c.grav && (c.grav.texto || c.grav.tamanho) ? c.grav : null;
  const gravPreco = grav?.texto ? p.gravacaoPreco : 0;
  return { ...p, key, qtd: Math.min(c.qtd, p.estoque), grav, gravPreco, precoUnit: Math.round((p.preco + gravPreco) * 100) / 100 };
}).filter(i => i && i.qtd > 0);
const subtotal = () => Math.round(items().reduce((s, i) => s + Math.round(i.precoUnit * 100) * i.qtd, 0)) / 100;
const persTxt = i => i.grav ? `<span class="cart-pers">✍️ ${[i.grav.tamanho && 'Nº ' + esc(i.grav.tamanho), i.grav.texto && `Gravar: “${esc(i.grav.texto)}” (+${BRL.format(i.gravPreco)})`].filter(Boolean).join(' • ')}</span>` : '';

function renderCart() {
  const its = items(), count = its.reduce((s, i) => s + i.qtd, 0);
  $('cart-count').textContent = count; $('cart-total').textContent = BRL.format(subtotal()); $('goCheckout').disabled = !its.length;
  $('cart-items').innerHTML = its.length ? its.map(i => `
    <div class="cart-item"><div style="display:flex;gap:12px"><img class="cart-thumb" src="${i.imagem || ''}" alt="">
      <div><strong>${esc(i.nome)}</strong><small>${BRL.format(i.precoUnit)}</small>${persTxt(i)}
        ${i.grav ? '' : `<div style="margin-top:8px" class="qty-controls"><button class="qty-btn" data-dec="${i.key}">−</button><strong>${i.qtd}</strong><button class="qty-btn" data-inc="${i.key}" ${qtdNoCarrinho(i.id) >= i.estoque ? 'disabled' : ''}>+</button></div>`}</div></div>
      <div style="display:grid;gap:10px;justify-items:end;align-content:start"><strong>${BRL.format(i.qtd * i.precoUnit)}</strong><button class="remove-btn" data-rm="${i.key}">Remover</button></div></div>`).join('')
    : '<div class="muted" style="padding:18px;border:1px dashed var(--border);border-radius:16px">Sua sacola está vazia. Escolha uma joia para continuar.</div>';
}
const view = v => { $('viewCart').hidden = v !== 'cart'; $('viewCheckout').hidden = v !== 'checkout'; $('viewOk').hidden = v !== 'ok'; $('cartTitle').textContent = v === 'checkout' ? 'Finalizar pedido' : v === 'ok' ? 'Pedido enviado' : 'Sua Sacola'; };
const openCart = () => $('cart-modal').classList.add('open'), closeCart = () => $('cart-modal').classList.remove('open');

/* ---------- Checkout: entrega + pagamento ---------- */
const radio = n => document.querySelector(`input[name=${n}]:checked`).value;
function totals() {
  const sub = subtotal(), ent = radio('entrega'), pag = radio('pag');
  const desc = pag === 'pix' ? Math.round(sub * C.DESCONTO_PIX * 100) / 100 : 0;
  let frete = 0, freteTxt = 'Grátis';
  if (ent === 'frete') { frete = freteSel ? freteSel.preco : 0; freteTxt = !freteSel ? 'Informe o CEP' : frete ? BRL.format(frete) : 'Grátis'; }
  return { sub, desc, frete, freteTxt, total: Math.round((sub - desc + frete) * 100) / 100, ent, pag };
}
function renderTotals() {
  const t = totals();
  $('sumSub').textContent = BRL.format(t.sub); $('sumDesc').textContent = '− ' + BRL.format(t.desc); $('rowDesc').hidden = !t.desc;
  $('sumFrete').textContent = t.freteTxt; $('sumTotal').textContent = BRL.format(t.total);
  $('endBox').hidden = t.ent === 'retirada';
  $('btnPedido').textContent = 'Pagar agora';
}
$('viewCheckout').addEventListener('change', e => { if (e.target.name === 'servico') freteSel = freteOpts.find(o => o.id === e.target.value) || freteSel; renderTotals(); });

$('coCep').addEventListener('input', async e => {
  let v = e.target.value.replace(/\D/g, '').slice(0, 8); e.target.value = v.length > 5 ? v.slice(0, 5) + '-' + v.slice(5) : v;
  if (v.length !== 8) { freteSel = null; freteOpts = []; $('freteOpcoes').innerHTML = ''; renderTotals(); return; }
  try { const r = await (await fetch(`https://viacep.com.br/ws/${v}/json/`)).json(); if (r.erro) return;
    $('coRua').value = r.logradouro || ''; $('coBairro').value = r.bairro || ''; $('coCidade').value = r.localidade || ''; $('coUf').value = r.uf || ''; $('coNum').focus(); } catch { }
  cotarFrete();
});

async function cotarFrete() {
  const cep = $('coCep').value.replace(/\D/g, ''); if (cep.length !== 8) return;
  const box = $('freteOpcoes'); box.innerHTML = '<small class="muted">Calculando frete…</small>'; freteSel = null; renderTotals();
  try {
    const r = await fetch('/api/frete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cep, itens: items().map(i => ({ produtoId: i.id, qtd: i.qtd, personalizacao: i.grav })) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.opcoes) throw new Error(j.erro || 'Não foi possível calcular o frete agora.');
    freteOpts = j.opcoes; freteSel = freteOpts[0];
    box.innerHTML = freteOpts.map((o, i) => `<label class="opt"><input type="radio" name="servico" value="${esc(o.id)}" ${i === 0 ? 'checked' : ''}><span><strong>${esc(o.nome)}</strong><small>${o.preco ? BRL.format(o.preco) : 'Grátis'}${o.prazo ? ` • até ${o.prazo} dias úteis` : ''}</small></span></label>`).join('');
  } catch (e) { freteOpts = []; box.innerHTML = `<small class="erro">${esc(e.message)}</small>`; }
  renderTotals();
}

function summaryText(o) {
  const L = ['*Vênus Joias — Novo pedido*', '', `*Cliente:* ${o.cliente}`, `*WhatsApp:* ${o.telefone}`, ''];
  o.itens.forEach(i => { L.push(`• ${i.qtd}x ${i.nome} — ${BRL.format(i.total)}`); if (i.personalizacao) L.push(`   ✍️ ${[i.personalizacao.tamanho && 'Nº aliança: ' + i.personalizacao.tamanho, i.personalizacao.texto && 'Gravar: "' + i.personalizacao.texto + '"'].filter(Boolean).join(' • ')}`); });
  L.push('', `Subtotal: ${BRL.format(o.subtotal)}`);
  if (o.desconto) L.push(`Desconto Pix: − ${BRL.format(o.desconto)}`);
  L.push(`Frete: ${BRL.format(o.frete)}`, `*Total:* ${BRL.format(o.totalGeral)}`, '');
  const e = o.entrega;
  L.push(e.tipo === 'retirada' ? '*Entrega:* Retirada' : `*Envio:* ${e.rua}, ${e.numero}${e.complemento ? ' ' + e.complemento : ''} — ${e.bairro}, ${e.cidade}/${e.uf} — CEP ${e.cep}`);
  L.push(`*Pagamento:* ${{ pix: 'Pix', cartao: 'Cartão de crédito' }[o.pagamento]}`);
  if (o.obs) L.push(`*Obs:* ${o.obs}`);
  return L.join('\n');
}

$('viewCheckout').addEventListener('submit', async ev => {
  ev.preventDefault(); const erro = m => $('coErro').textContent = m; erro('');
  if (!auth.currentUser || auth.currentUser.isAnonymous) return erro('Entre na sua conta para fazer o pedido.');
  const t = totals(), its = items(); if (!its.length) return erro('Sua sacola está vazia.');
  const nome = $('coNome').value.trim(), fone = $('coFone').value.replace(/\D/g, '');
  if (nome.length < 3) return erro('Informe seu nome completo.');
  if (fone.length < 10) return erro('Informe um WhatsApp válido com DDD.');
  let end = { tipo: t.ent };
  if (t.ent !== 'retirada') {
    end = { tipo: t.ent, cep: $('coCep').value, rua: $('coRua').value.trim(), numero: $('coNum').value.trim(), complemento: $('coComp').value.trim(), bairro: $('coBairro').value.trim(), cidade: $('coCidade').value.trim(), uf: $('coUf').value.trim().toUpperCase() };
    if (!end.rua || !end.numero || !end.cidade || end.cep.replace(/\D/g, '').length !== 8) return erro('Preencha CEP, rua, número e cidade para a entrega.');
  }
  if (t.ent === 'frete') { if (!freteSel) return erro('Informe o CEP e escolha o frete.'); end.servicoId = freteSel.id; end.servicoNome = freteSel.nome; end.prazo = freteSel.prazo ?? null; }
  const d = new Date(), data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const order = {
    uid: auth.currentUser.uid,
    cliente: nome, telefone: $('coFone').value.trim(), data, origem: 'site', status: 'novo', pagamento: t.pag, entrega: end, obs: $('coObs').value.trim(),
    itens: its.map(i => ({ produtoId: i.id, nome: i.nome, valor: i.precoUnit, qtd: i.qtd, total: Math.round(i.precoUnit * 100) * i.qtd / 100, personalizacao: i.grav || null, gravacaoValor: i.gravPreco })),
    subtotal: t.sub, desconto: t.desc, frete: t.frete, totalGeral: t.total, createdAt: new Date()
  };
    const btn = $('btnPedido'); btn.disabled = true; btn.textContent = 'Enviando…';
  const anim = truckStart(btn);
  let salvo = true, ref = null; try { ref = await addDoc(collection(db, 'pedidos'), order); } catch (e) { salvo = false; console.error(e); }
  if (!ref) anim.stop();
  // Pix / cartão: segue para o pagamento seguro do Mercado Pago
  if (ref && ['pix', 'cartao'].includes(t.pag)) {
    btn.textContent = 'Abrindo pagamento…';
    try {
      const [r] = await Promise.all([fetch('/api/criar-pagamento', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await auth.currentUser.getIdToken()}` }, body: JSON.stringify({ orderId: ref.id }) }), anim.min]);
      const j = await r.json().catch(() => ({ erro: `Servidor de pagamento indisponível (código ${r.status}). Confira se o site foi publicado na Vercel com a pasta api/.` }));
      if (!r.ok) console.error('[pagamento]', r.status, j);
      if (r.ok && j.url) { await anim.success(); cart.clear(); save(); location.href = j.url; return; }
      erro((j.erro || 'Não foi possível abrir o pagamento.') + (j.detalhe ? ` [${j.detalhe}]` : ''));
    } catch (e) { console.error(e); erro('Não foi possível abrir o pagamento.'); }
    anim.stop();
    btn.disabled = false; btn.textContent = 'Pagar agora';
    $('coErro').textContent += ' Tente novamente em instantes.';
    return;
  
  }
  btn.disabled = false; btn.textContent = 'Enviar pedido';
  lastOrder = order; cart.clear(); save(); renderCart();
  $('okMsg').textContent = salvo ? 'Seu pedido foi registrado. Agora é só enviá-lo pelo WhatsApp para confirmarmos tudo.' : 'Não conseguimos registrar online, mas você pode enviar o pedido pelo WhatsApp abaixo.';
  $('pixBox').hidden = t.pag !== 'pix'; $('pixChave').textContent = C.PIX_CHAVE; $('pixValor').textContent = `${C.PIX_NOME} • ${BRL.format(t.total)}`;
  $('okWhats').href = `https://api.whatsapp.com/send?phone=${C.WHATSAPP}&text=${encodeURIComponent(summaryText(order))}`;
  view('ok');
});
$('copyPix').onclick = () => navigator.clipboard?.writeText(C.PIX_CHAVE).then(() => toast('Chave Pix copiada'));
$('goCheckout').onclick = async () => {
  if (!items().length) return;
  closeCart();
  const u = await exigirLogin();
  openCart();
  if (!u) return;
  if (!$('coNome').value) $('coNome').value = u.displayName || '';
  view('checkout'); renderTotals(); cotarFrete();
};
$('backCart').onclick = () => view('cart');
$('okFechar').onclick = () => { closeCart(); view('cart'); };

/* ---------- Eventos ---------- */
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('[data-encomendar]')) return;
  const add = t.closest('[data-add]'); if (add) { e.stopPropagation(); const pr = PRODUCTS.find(x => x.id === add.dataset.add); return pr && pr.personalizacao !== 'nenhuma' ? openPdp(pr.id) : addToCart(add.dataset.add); }
  const open = t.closest('[data-open]'); if (open) return openPdp(open.dataset.open);
  const c = t.closest('[data-cat]'); if (c) { cat = c.dataset.cat; renderFilters(); renderCatalog(); $('mobile-menu-modal').classList.remove('open'); return; }
  const inc = t.closest('[data-inc]'); if (inc) { const i = cart.get(inc.dataset.inc), pr = i && PRODUCTS.find(x => x.id === i.id); if (i && pr && qtdNoCarrinho(i.id) < pr.estoque) { i.qtd++; save(); } return renderCart(); }
  const dec = t.closest('[data-dec]'); if (dec) { const i = cart.get(dec.dataset.dec); if (i && --i.qtd <= 0) cart.delete(dec.dataset.dec); save(); return renderCart(); }
  const rm = t.closest('[data-rm]'); if (rm) { cart.delete(rm.dataset.rm); save(); return renderCart(); }
  const row = t.closest('[data-row]'); if (row) $('destaquesTrack').scrollBy({ left: row.dataset.row * 260, behavior: 'smooth' });
});
$('busca').oninput = e => { termo = e.target.value.trim().toLowerCase(); renderCatalog(); };
$('ordenar').onchange = e => { ordem = e.target.value; renderCatalog(); };
$('cart-btn').onclick = () => { view('cart'); openCart(); };
$('close-cart').onclick = closeCart;
$('cart-modal').onclick = e => { if (e.target === $('cart-modal')) closeCart(); };
$('menu-btn').onclick = () => $('mobile-menu-modal').classList.add('open');
$('close-menu').onclick = () => $('mobile-menu-modal').classList.remove('open');
$('mobile-menu-modal').onclick = e => { if (e.target === $('mobile-menu-modal')) e.target.classList.remove('open'); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeCart(); $('pdp').classList.remove('open'); $('mobile-menu-modal').classList.remove('open'); } });

/* ---------- Textos dinâmicos ---------- */
$('perkPix').textContent = C.DESCONTO_PIX ? `${Math.round(C.DESCONTO_PIX * 100)}% de desconto no pagamento` : 'Pagamento instantâneo';
$('perkParc').textContent = C.PARCELAS_MAX;
$('perkFrete').textContent = C.FRETE_GRATIS_ACIMA ? `Frete grátis acima de ${BRL.format(C.FRETE_GRATIS_ACIMA)}` : 'Consulte o frete';
$('optFrete').textContent = 'Correios (PAC/SEDEX) calculado pelo CEP' + (C.FRETE_GRATIS_ACIMA ? ` • grátis acima de ${BRL.format(C.FRETE_GRATIS_ACIMA)}` : '');
$('optRetirada').textContent = 'Grátis • ' + C.RETIRADA_ENDERECO;
$('optPix').textContent = (C.DESCONTO_PIX ? `${Math.round(C.DESCONTO_PIX * 100)}% de desconto • ` : '') + 'QR Code ou copia-e-cola, aprovação na hora';
$('optCartao').textContent = `Até ${C.PARCELAS_MAX}x no cartão • ambiente seguro do Mercado Pago`;

/* ---------- Dados ---------- */
async function load() {
  try {
    const snap = await getDocs(collection(db, 'produtos'));
    PRODUCTS = snap.docs.map(d => { const x = d.data() || {}; const preco = Number(x.precoFinal ?? 0);
      return { id: d.id, nome: String(x.descricao || 'Produto').trim(), preco: isFinite(preco) ? preco : 0, categoria: normCat(x.categoria), imagem: x.foto || '', estoque: parseInt(x.estoque ?? 0, 10) || 0, destaque: !!x.destaque, personalizacao: ['nome', 'alianca'].includes(x.personalizacao) ? x.personalizacao : 'nenhuma', gravacaoPreco: Number.isFinite(Number(x.gravacaoPreco ?? 20)) ? Number(x.gravacaoPreco ?? 20) : 20, created: x.createdAt?.toMillis?.() || 0 }; })
      .filter(p => p.preco > 0);
    renderHero(); renderDestaques(); renderFilters(); renderCatalog(); renderCart();
  } catch (e) {
    console.error(e);
    const cod = e?.code || e?.message || 'erro desconhecido';
    $('products-grid').innerHTML = `<p class="muted" style="grid-column:1/-1">Não foi possível carregar o catálogo agora.<br><small>Motivo: ${esc(cod)}${/permission/i.test(cod) ? ' — confira as regras do Firestore e o login Anônimo no Firebase.' : ''}</small></p>`;
    renderHero();
  }
}
renderCart(); load();

/* ---------- Retorno do Mercado Pago ---------- */
(() => {
  const q = new URLSearchParams(location.search), s = q.get('mp'); if (!s) return;
  const m = { ok: ['✅ Pagamento aprovado! Obrigada pela compra — já vamos separar seu pedido.', 'ok'], pendente: ['⏳ Pagamento pendente. Assim que for confirmado, avisamos você pelo WhatsApp.', 'warn'], falhou: ['❌ O pagamento não foi concluído. Você pode tentar novamente pela sacola.', 'err'] }[s];
  if (m) { const b = $('mpBanner'); b.textContent = m[0]; b.className = 'mp-banner ' + m[1]; b.hidden = false; }
  history.replaceState(null, '', location.pathname);
})();

/* ---------- PWA ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => { });
let deferred; window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('install-btn').hidden = false; });
$('install-btn').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('install-btn').hidden = true; };
