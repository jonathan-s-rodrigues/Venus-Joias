// Filtro e cores por status na aba Pedidos
const STATUS = {
  novo:      { nome: 'Pendente',   fundo: '#fff1b8', cor: '#6b4e00', borda: '#e0b400' },
  pago:      { nome: 'Pago',       fundo: '#d9f2df', cor: '#17602c', borda: '#2e9e4f' },
  enviado:   { nome: 'Enviado',    fundo: '#dcebfb', cor: '#14508c', borda: '#2f7fd1' },
  entregue:  { nome: 'Entregue',   fundo: '#e9e1f7', cor: '#4b2e83', borda: '#7a55c0' },
  cancelado: { nome: 'Cancelado',  fundo: '#fde3e1', cor: '#9b1c14', borda: '#d0362c' },
  manual:    { nome: 'Sem status', fundo: '#ececec', cor: '#444444', borda: '#999999' },
};
// 'pendente' e 'novo' são o mesmo status
const chaveDe = v => v === 'pendente' ? 'novo' : v;
const lista = document.getElementById('containerPedidos');
const barra = document.createElement('div');
barra.className = 'no-print';
barra.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px';
const vazio = document.createElement('p');
vazio.className = 'vazio';
vazio.textContent = 'Nenhum pedido com este status.';
lista.before(barra, vazio);
let filtro = 'todos';

const pintar = (el, s) => Object.assign(el.style, { background: s.fundo, color: s.cor, borderColor: s.borda });

function aplicar() {
  const cards = [...lista.querySelectorAll('.pedido-salvo')];
  const total = {};
  let visiveis = 0;
  for (const card of cards) {
    const select = card.querySelector('select');
    const chave = select && STATUS[chaveDe(select.value)] ? chaveDe(select.value) : 'manual';
    const s = STATUS[chave];
    total[chave] = (total[chave] || 0) + 1;
    card.style.borderLeft = `6px solid ${s.borda}`;
    if (select) {
      pintar(select, s);
      select.style.fontWeight = '600';
      for (const o of select.options) {
        o.textContent = 'Status: ' + (STATUS[chaveDe(o.value)]?.nome || o.value);
        o.style.cssText = 'background:#fff;color:#1f1f1f';
      }
    }
    const mostrar = filtro === 'todos' || filtro === chave;
    card.style.display = mostrar ? '' : 'none';
    if (mostrar) visiveis++;
  }
  vazio.style.display = cards.length && !visiveis ? '' : 'none';
  barra.replaceChildren(...['todos', ...Object.keys(STATUS)].map(chave => {
    const b = document.createElement('button');
    const s = STATUS[chave] || { nome: 'Todos', fundo: '#fff', cor: '#1f1f1f', borda: '#1f1f1f' };
    b.type = 'button';
    b.className = 'btn-mini';
    b.textContent = `${s.nome} (${chave === 'todos' ? cards.length : total[chave] || 0})`;
    pintar(b, s);
    b.style.borderWidth = '2px';
    b.style.fontWeight = '600';
    if (chave === filtro) b.style.boxShadow = '0 0 0 3px #1f1f1f';
    b.setAttribute('aria-pressed', chave === filtro);
    b.onclick = () => { filtro = chave; aplicar(); };
    return b;
  }));
}

// Reaplica sempre que o painel redesenha a lista
new MutationObserver(aplicar).observe(lista, { childList: true });
aplicar();
