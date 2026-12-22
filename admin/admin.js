import { collection, onSnapshot, query, orderBy, deleteDoc, doc, updateDoc, setDoc, runTransaction, getDocs, writeBatch, deleteField } from "https://www.gstatic.com/firebasejs/9.22.1/firebase-firestore.js";
import { signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/9.22.1/firebase-auth.js";

import { db, auth } from '../js/firebase.js';
const pedidosRef = collection(db, "pedidos");
const produtosRef = collection(db, "produtos");
const custosRef = collection(db, "produtos_custo");
let custosCache = {};
let produtosBrutos = [];
const ADMINS = ['jonathansantos8b@gmail.com'];
const ehAdmin = u => !!u && !u.isAnonymous && ADMINS.includes(String(u.email).toLowerCase());

let itensTemporarios = [];
let pedidosCache = [];
let produtosCache = [];
let produtoEmEdicao = null;
let fotoEmEdicao = null;
let precoFinalEditadoManualmente = false;
let salvandoPedido = false;
let pedidoRascunhoRef = null;
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function hojeLocal() {
    const hoje = new Date();
    return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
}

function statusPedido(texto) {
    document.getElementById('statusPedido').textContent = texto;
}

function totalPedido() {
    return itensTemporarios.reduce((total, item) => total + Math.round(item.valor * 100) * item.qtd, 0) / 100;
}

function renderizarRascunhoPedido() {
    document.getElementById('listaItensTemporaria').innerHTML = itensTemporarios.length ? itensTemporarios.map((item, index) => `
        <div class="item-rascunho">
            <div><strong>${escapeHtml(item.nome)}</strong><small>${moeda.format(item.valor)} por unidade</small></div>
            <label>Qtd<input type="number" min="1" step="1" value="${item.qtd}" data-quantidade="${index}" aria-label="Quantidade de ${escapeHtml(item.nome)}"></label>
            <strong>${moeda.format(item.total)}</strong>
            <button class="btn-mini" data-remover="${index}" aria-label="Remover ${escapeHtml(item.nome)}">Remover</button>
        </div>`).join('') : '<p class="vazio">Nenhuma joia adicionada. Escolha um produto acima para começar.</p>';
    const quantidade = itensTemporarios.reduce((soma, item) => soma + item.qtd, 0);
    document.getElementById('quantidadePedido').textContent = `${quantidade} ${quantidade === 1 ? 'item' : 'itens'}`;
    document.getElementById('totalPedido').textContent = `Total: ${moeda.format(totalPedido())}`;
    document.getElementById('btnFinalizar').disabled = salvandoPedido || !itensTemporarios.length;
}

document.getElementById('data').value = hojeLocal();
document.getElementById('btnAddItem').addEventListener('click', () => {
    if (salvandoPedido) return;
    const nome = document.getElementById('itemNome').value.trim();
    const valor = Math.round(Number(document.getElementById('itemValor').value) * 100) / 100;
    const qtd = Number(document.getElementById('itemQtd').value);
    if (!nome || !Number.isFinite(valor) || valor <= 0 || !Number.isSafeInteger(qtd) || qtd < 1 || !Number.isSafeInteger(Math.round(valor * 100) * qtd)) {
        statusPedido('Informe o nome da joia, um valor maior que zero e uma quantidade inteira positiva.');
        return;
    }
    const produto = produtosCache.find(p => (p.descricao || '').trim().toLowerCase() === nome.toLowerCase());
    itensTemporarios.push({ nome, valor, qtd, total: Math.round(valor * 100) * qtd / 100, produtoId: produto?.id || null });
    renderizarRascunhoPedido();
    document.getElementById('itemNome').value = '';
    document.getElementById('itemValor').value = '';
    document.getElementById('itemQtd').value = '1';
    statusPedido(produto ? 'Item adicionado. O estoque será baixado ao salvar.' : 'Item adicionado. Não está no catálogo, então não mexe no estoque.');
    document.getElementById('itemNome').focus();
});

document.getElementById('listaItensTemporaria').addEventListener('click', e => {
    const botao = e.target.closest('[data-remover]');
    if (!botao || salvandoPedido) return;
    itensTemporarios.splice(Number(botao.dataset.remover), 1);
    renderizarRascunhoPedido();
});

document.getElementById('listaItensTemporaria').addEventListener('change', e => {
    if (!e.target.matches('[data-quantidade]') || salvandoPedido) return;
    const item = itensTemporarios[Number(e.target.dataset.quantidade)];
    const qtd = Number(e.target.value);
    if (Number.isSafeInteger(qtd) && qtd > 0 && Number.isSafeInteger(Math.round(item.valor * 100) * qtd)) {
        item.qtd = qtd;
        item.total = Math.round(item.valor * 100) * qtd / 100;
        statusPedido('Quantidade atualizada.');
    } else statusPedido('A quantidade deve ser um número inteiro positivo.');
    renderizarRascunhoPedido();
});

document.getElementById('btnFinalizar').addEventListener('click', async () => {
    if (salvandoPedido) return;
    const cliente = document.getElementById('cliente').value.trim();
    const data = document.getElementById('data').value;
    if (!cliente || !data || !itensTemporarios.length) {
        statusPedido('Preencha o nome da cliente, a data e adicione pelo menos uma joia.');
        document.getElementById(!cliente ? 'cliente' : !data ? 'data' : 'itemNome').focus();
        return;
    }
    salvandoPedido = true;
    document.querySelectorAll('#aba-pedidos .no-print input, #aba-pedidos .no-print button').forEach(el => el.disabled = true);
    statusPedido('Salvando pedido…');
    try {
        if (!await salvarPedidoManual(cliente, data)) { statusPedido('Pedido não salvo.'); return; }
        itensTemporarios = [];
        pedidoRascunhoRef = null;
        document.getElementById('cliente').value = '';
        document.getElementById('statusNovo').value = 'pendente';
        document.getElementById('data').value = hojeLocal();
        statusPedido('Pedido salvo! Ele já está disponível no histórico abaixo.');
    } catch (error) {
        statusPedido('Não foi possível salvar. O pedido foi mantido para você tentar novamente. ' + error.message);
    } finally {
        salvandoPedido = false;
        document.querySelectorAll('#aba-pedidos .no-print input, #aba-pedidos .no-print button').forEach(el => el.disabled = false);
        renderizarRascunhoPedido();
    }
});

async function salvarPedidoManual(cliente, data) {
    const pedir = {};
    for (const i of itensTemporarios) if (i.produtoId) pedir[i.produtoId] = (pedir[i.produtoId] || 0) + i.qtd;
    const faltas = Object.entries(pedir).flatMap(([id, q]) => {
        const p = produtosCache.find(x => x.id === id), est = parseInt(p?.estoque, 10) || 0;
        return q > est ? [`${p?.descricao}: estoque ${est}, pedido ${q}`] : [];
    });
    if (faltas.length && !confirm(`Estoque insuficiente:\n${faltas.join('\n')}\n\nSalvar mesmo assim (encomenda)?`)) return false;

    pedidoRascunhoRef ||= doc(pedidosRef);
    await runTransaction(db, async t => {
        if ((await t.get(pedidoRascunhoRef)).exists()) return;
        const prods = [];
        for (const [id, q] of Object.entries(pedir)) {
            const ref = doc(db, 'produtos', id);
            prods.push({ id, q, ref, snap: await t.get(ref) });
        }
        const baixa = {};
        for (const { id, q, ref, snap } of prods) {
            if (!snap.exists()) continue;
            const est = parseInt(snap.data().estoque, 10) || 0;
            baixa[id] = Math.min(est, q);
            t.update(ref, { estoque: est - baixa[id] });
        }
        t.set(pedidoRascunhoRef, { cliente, data, itens: itensTemporarios.map(i => ({ ...i })), totalGeral: totalPedido(), createdAt: new Date(), status: document.getElementById('statusNovo').value || 'pendente', estoqueBaixado: true, baixa });
    });
    return true;
}

renderizarRascunhoPedido();

function loga(msg) { console.log(msg); }

const btnLogar = document.getElementById('btnLogar');


if (btnLogar) btnLogar.addEventListener('click', fazerLogin);


function fazerLogin() {
    const email = document.getElementById('login-email').value;
    const senha = document.getElementById('login-senha').value;
    const erroTxt = document.getElementById('login-erro');

    if (email.trim().toLowerCase() === 'teste@venusjoias.com') {
        erroTxt.style.display = 'block';
        erroTxt.innerText = 'O acesso de teste foi desativado. Use sua conta administrativa.';
        return;
    }

    if (!email || !senha) {
        erroTxt.style.display = 'block';
        erroTxt.style.color = 'red';
        erroTxt.innerText = 'Informe e-mail e senha';
        return;
    }

    signInWithEmailAndPassword(auth, email, senha)
        .then((userCredential) => {
            loga('Login bem-sucedido: ' + userCredential.user.email);
            erroTxt.style.display = 'none';
        })
        .catch((error) => {
            loga('Erro no login: ' + error.message);
            erroTxt.style.display = 'block';
            erroTxt.style.color = 'red';
            erroTxt.innerText = 'Falha no acesso: ' + error.message;
        });
}


document.getElementById('btnSair').onclick = () => signOut(auth);

onAuthStateChanged(auth, (user) => {
    const overlay = document.getElementById('login-overlay');
    const btnSair = document.getElementById('btnSair');

    if (user?.email?.toLowerCase() === 'teste@venusjoias.com') {
        overlay.style.display = 'flex';
        btnSair.style.display = 'none';
        signOut(auth);
        return;
    }

    if (ehAdmin(user)) {
        overlay.style.display = 'none';
        btnSair.style.display = 'inline-block';
        carregarPedidosCloud();
        carregarProdutosCloud();
    } else if (user && !user.isAnonymous) {
        signOut(auth);
        document.getElementById('login-erro').style.display = 'block';
        document.getElementById('login-erro').innerText = 'Esta conta não tem acesso ao painel.';
    } else {
        overlay.style.display = 'flex';
        btnSair.style.display = 'none';
    }
});

function statusSelect(p) {
    const lista = p.origem === 'site' ? ['novo', 'pago', 'enviado', 'entregue', 'cancelado'] : ['pendente', 'pago', 'enviado', 'entregue', 'cancelado'];
    const atual = p.status || 'pendente';
    return `<div class="no-print" style="margin-top:8px"><select onchange="mudarStatus('${p.id}', this.value)" style="max-width:240px">${lista.map(x => `<option value="${x}" ${atual === x ? 'selected' : ''}>Status: ${x}</option>`).join('')}</select></div>`;
}

function carregarPedidosCloud() {
    onSnapshot(query(pedidosRef, orderBy('createdAt', 'desc')), (snapshot) => {
        pedidosCache = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
        renderDashboard();
        const container = document.getElementById('containerPedidos');
        if (!pedidosCache.length) {
            container.innerHTML = '<p class="vazio">Nenhum pedido salvo ainda. Monte seu primeiro pedido acima.</p>';
            return;
        }
        container.innerHTML = pedidosCache.map(p => `
            <div class="pedido-salvo">
                <div class="pedido-header"><span>Cliente: ${escapeHtml(p.cliente)}${p.telefone ? ' • ' + escapeHtml(p.telefone) : ''}${p.origem === 'site' ? ' <small>(site)</small>' : ''}</span><span>${escapeHtml(p.data)}</span></div>
                ${p.itens.map(i => `<div class="pedido-item"><span>${escapeHtml(i.nome)}${descPers(i)}</span><span>${i.qtd}x</span><span>R$ ${Number(i.total).toFixed(2)}</span></div>`).join('')}
                ${p.entrega ? `<div style="font-size:.8rem;padding:8px 0">🚚 ${escapeHtml(p.entrega.servicoNome || p.entrega.tipo)}${p.entrega.rua ? ' — ' + escapeHtml(p.entrega.rua + ', ' + p.entrega.numero + ' ' + (p.entrega.bairro || '') + ' ' + (p.entrega.cidade || '') + '/' + (p.entrega.uf || '')) : ''} &nbsp;|&nbsp; 💳 ${escapeHtml(p.pagamento || '-')}${p.obs ? ' &nbsp;|&nbsp; 📝 ' + escapeHtml(p.obs) : ''}</div>` : ''}
                ${statusSelect(p)}
                <div class="pedido-footer">Total Geral: R$ ${Number(p.totalGeral).toFixed(2)}</div>
                <div class="acoes-pedido no-print">
                    <button class="btn-mini btn-whatsapp" onclick="enviarWhatsApp('${p.id}')">WhatsApp</button>
                    <button class="btn-mini" onclick="imprimirPedido('${p.id}')">Imprimir / PDF</button>
                    <button class="btn-mini" style="color:red" onclick="excluirPedido('${p.id}')">Excluir</button>
                </div>
            </div>
        `).join('');
    }, (erro) => {
        console.error('[admin] erro Firestore:', erro);
        const msg = erro?.code === 'permission-denied' ? 'Sem permissão. Confira se as regras do Firestore foram publicadas e se você entrou com e-mail e senha.' : 'Erro ao carregar: ' + (erro?.message || erro);
        document.getElementById('containerPedidos').innerHTML = '<p class="vazio">' + msg + '</p>';
    });
}

function montarProdutos() {
    // junta vitrine + custos (se ainda houver custo no produto, usa como reserva até migrar)
    produtosCache = produtosBrutos.map(p => ({ ...p, custo: custosCache[p.id]?.custo ?? p.custo, precoSugerido: custosCache[p.id]?.precoSugerido ?? p.precoSugerido })).sort((a, b) =>
        categoriaNome(a.categoria).localeCompare(categoriaNome(b.categoria), 'pt-BR') ||
        String(a.descricao || '').localeCompare(String(b.descricao || ''), 'pt-BR', { numeric: true }) || a.id.localeCompare(b.id));
    atualizarFiltroCategorias();
    atualizarListaProdutos();
    atualizarDatalistProdutos();
}

function carregarProdutosCloud() {
    onSnapshot(custosRef, (s) => {
        custosCache = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
        montarProdutos();
    }, (erro) => console.error('[admin] erro ao ler custos:', erro));
    onSnapshot(produtosRef, (snapshot) => {
        produtosBrutos = snapshot.docs.map(docSnap => ({ ...docSnap.data(), id: docSnap.id }));
        montarProdutos();
    }, (erro) => {
        console.error('[admin] erro Firestore:', erro);
        const msg = erro?.code === 'permission-denied' ? 'Sem permissão. Confira se as regras do Firestore foram publicadas e se você entrou com e-mail e senha.' : 'Erro ao carregar: ' + (erro?.message || erro);
        document.getElementById('listaProdutos').innerHTML = '<p class="vazio">' + msg + '</p>';
    });
}

function atualizarDatalistProdutos() {
    renderDashboard();
    const list = document.getElementById('produtosList');
    if (!list) return;
    list.innerHTML = produtosCache
        .filter(p => p && p.descricao)
        .map(p => `<option value="${String(p.descricao).replaceAll('"', '&quot;')}"></option>`)
        .join('');
}

const _est = p => parseInt(p.estoque ?? 0, 10) || 0;
const _preco = p => Number(p.precoFinal) || 0;
const _margem = p => { const v = _preco(p); return v > 0 ? (v - (Number(p.custo) || 0)) / v : 0; };
const _data = p => p.createdAt?.toMillis?.() || 0;
const ORDENS = {
    'preco-maior': (a, b) => _preco(b) - _preco(a),
    'preco-menor': (a, b) => _preco(a) - _preco(b),
    'estoque-maior': (a, b) => _est(b) - _est(a),
    'estoque-menor': (a, b) => _est(a) - _est(b),
    'margem-maior': (a, b) => _margem(b) - _margem(a),
    'margem-menor': (a, b) => _margem(a) - _margem(b),
    'recentes': (a, b) => _data(b) - _data(a),
    'antigos': (a, b) => _data(a) - _data(b),
    'az': (a, b) => String(a.descricao || '').localeCompare(String(b.descricao || ''), 'pt-BR', { numeric: true }),
    'za': (a, b) => String(b.descricao || '').localeCompare(String(a.descricao || ''), 'pt-BR', { numeric: true }),
    'destaque': (a, b) => (b.destaque ? 1 : 0) - (a.destaque ? 1 : 0),
};

function atualizarListaProdutos() {
    const container = document.getElementById('listaProdutos');
    if (!container) return;
    if (!produtosCache.length) {
        container.innerHTML = '<p class="vazio">Nenhum produto cadastrado ainda.</p>';
        return;
    }
    const categoria = document.getElementById('filtroCategoria').value;
const busca = (document.getElementById('buscaProduto')?.value || '').trim().toLowerCase();
const sit = document.getElementById('filtroEstoque')?.value || '';
const ordem = document.getElementById('ordenarProdutos')?.value || 'padrao';
let produtos = produtosCache.filter(p =>
    (!categoria || (p.categoria || 'itens') === categoria) &&
    (!busca || String(p.descricao || '').toLowerCase().includes(busca)) &&
    (!sit || (sit === 'com' ? _est(p) > 0 : sit === 'zero' ? _est(p) === 0 : _est(p) >= 1 && _est(p) <= 2)));
if (ORDENS[ordem]) produtos = [...produtos].sort(ORDENS[ordem]);
const pecas = produtos.reduce((s, p) => s + _est(p), 0);
const resumo = document.getElementById('resumoProdutos');
if (resumo) resumo.textContent = `${produtos.length} produto(s) • ${pecas} peça(s) em estoque`;
if (!produtos.length) { container.innerHTML = '<p class="vazio">Nenhum produto com esses filtros.</p>'; return; }
    container.innerHTML = produtos.map(produto => `
        <div class="produto-card">
            ${produto.foto ? `<img src="${escapeHtml(produto.foto)}" alt="${escapeHtml(produto.descricao)}" class="produto-foto">` : '<div class="produto-foto" style="display:flex;align-items:center;justify-content:center;color:#ccc;">Sem foto</div>'}
            <div class="produto-descricao">${produto.destaque ? '⭐ ' : ''}${escapeHtml(produto.descricao)}</div>
            <div class="produto-preco">
                <div style="margin-bottom:5px;">Categoria: <strong>${escapeHtml(categoriaNome(produto.categoria))}</strong></div>
                <div style="margin-bottom:5px;">Estoque: <strong style="color:${_est(produto) === 0 ? '#b3261e' : _est(produto) <= 2 ? '#a05a00' : 'inherit'}">${_est(produto)}</strong></div>
                <div style="margin-bottom:5px;">Custo: <span class="custo">R$ ${Number(produto.custo || 0).toFixed(2)}</span></div>
                <div style="margin-bottom:5px;">Sugerido: R$ ${Number((produto.precoSugerido ?? produto.precoFinal) || 0).toFixed(2)}</div>
                <div>Preço final: <span class="final">R$ ${Number(produto.precoFinal || 0).toFixed(2)}</span></div>
            </div>
            <div class="produto-acoes">
                <button class="btn-editar" onclick="editarProduto('${produto.id}')">Editar</button>
                <button class="btn-excluir" onclick="excluirProduto('${produto.id}')">Excluir</button>
            </div>
        </div>
    `).join('');
}

function calcularPrecoFinal() {
    const custo = parseFloat(document.getElementById('prodCusto').value) || 0;
    const embalagem = 9.00;
    const passo1 = custo * 1.20;
    document.getElementById('calc1').textContent = passo1.toFixed(2);
    const passo2 = passo1 + embalagem;
    document.getElementById('calc2').textContent = passo2.toFixed(2);
    const passo3 = passo2 * 1.10;
    document.getElementById('calc3').textContent = passo3.toFixed(2);
    const passo4 = passo3 * 1.20;
    document.getElementById('calc4').textContent = passo4.toFixed(2);
    const passo5 = passo4 * 1.10;
    document.getElementById('calc5').textContent = passo5.toFixed(2);
    document.getElementById('precoFinalCalc').textContent = passo5.toFixed(2);
    const inputPrecoFinal = document.getElementById('prodPrecoFinal');
    if (inputPrecoFinal && !precoFinalEditadoManualmente) {
        inputPrecoFinal.value = passo5 ? passo5.toFixed(2) : '';
    }
    return passo5;
}

document.getElementById('prodCusto').addEventListener('input', calcularPrecoFinal);
document.getElementById('prodPrecoFinal')?.addEventListener('input', () => {
    const v = parseFloat(document.getElementById('prodPrecoFinal').value);
    precoFinalEditadoManualmente = !isNaN(v);
});

let salvandoProduto = false;
let processandoFoto = false;
let novoProdutoRef = null;

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function categoriaNome(value) {
    const option = [...document.getElementById('prodCategoria').options].find(o => o.value === (value || 'itens'));
    return option?.textContent || String(value);
}

function atualizarFiltroCategorias() {
    const filtro = document.getElementById('filtroCategoria');
    const anterior = filtro.value;
    const categorias = [...new Set(produtosCache.map(p => p.categoria || 'itens'))];
    filtro.innerHTML = '<option value="">Todas as categorias</option>' + categorias.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(categoriaNome(c))}</option>`).join('');
    filtro.value = categorias.includes(anterior) ? anterior : '';
}
document.getElementById('filtroCategoria').addEventListener('change', atualizarListaProdutos);
['ordenarProdutos', 'filtroEstoque'].forEach(id => document.getElementById(id).addEventListener('change', atualizarListaProdutos));
document.getElementById('buscaProduto').addEventListener('input', atualizarListaProdutos);

function statusProduto(mensagem) {
    document.getElementById('statusProduto').textContent = mensagem;
}

function bloquearEditor(bloquear) {
    document.querySelectorAll('#formProduto input, #formProduto select, #formProduto button').forEach(el => el.disabled = bloquear);
}

async function otimizarFoto(arquivo) {
    if (!arquivo.type.startsWith('image/')) throw new Error('Selecione um arquivo de imagem.');
    if (arquivo.size > 10 * 1024 * 1024) throw new Error('Escolha uma imagem de até 10 MB.');
    const url = URL.createObjectURL(arquivo);
    try {
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = () => reject(new Error('Não foi possível abrir a imagem. Tente um arquivo JPG, PNG ou WebP.'));
            img.src = url;
        });
        const canvas = document.createElement('canvas');
        const escala = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
        canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        // Keep the encoded image below 700 KB, leaving room for Firestore document fields.
        for (const qualidade of [0.85, 0.7, 0.55, 0.4]) {
            const foto = canvas.toDataURL('image/jpeg', qualidade);
            if (foto.length <= 700000) return foto;
        }
        throw new Error('A imagem ainda está muito grande. Escolha uma foto menor.');
    } finally {
        URL.revokeObjectURL(url);
    }
}

document.getElementById('prodFoto').addEventListener('change', async e => {
    const arquivo = e.target.files[0];
    if (!arquivo) return;
    processandoFoto = true;
    bloquearEditor(true);
    statusProduto('Preparando imagem…');
    try {
        fotoEmEdicao = await otimizarFoto(arquivo);
        document.getElementById('imgPreview').src = fotoEmEdicao;
        document.getElementById('imgPreview').style.display = 'block';
        document.getElementById('textoPreview').style.display = 'none';
        statusProduto('Imagem pronta. Clique em salvar para confirmar.');
    } catch (error) {
        e.target.value = '';
        statusProduto(error.message + ' A foto anterior foi mantida.');
    } finally {
        processandoFoto = false;
        bloquearEditor(false);
    }
});

function limparEditorProduto() {
    produtoEmEdicao = null;
    novoProdutoRef = null;
    fotoEmEdicao = null;
    precoFinalEditadoManualmente = false;
    document.getElementById('prodDescricao').value = '';
    document.getElementById('prodCusto').value = '';
    document.getElementById('prodEstoque').value = '0';
    document.getElementById('prodDestaque').checked = false;
    document.getElementById('prodPersonalizacao').value = 'nenhuma';
    document.getElementById('prodGravacaoPreco').value = '20.00';
    document.getElementById('prodFoto').value = '';
    document.getElementById('imgPreview').removeAttribute('src');
    document.getElementById('imgPreview').style.display = 'none';
    document.getElementById('textoPreview').style.display = 'block';
    document.getElementById('textoPreview').textContent = 'Nenhuma imagem selecionada';
    document.getElementById('btnCancelar').style.display = 'none';
    document.getElementById('btnSalvarProduto').textContent = 'Salvar produto';
    calcularPrecoFinal();
    document.getElementById('prodPrecoFinal').value = '';
}

document.getElementById('btnSalvarProduto').addEventListener('click', async () => {
    if (salvandoProduto || processandoFoto) return;
    const descricao = document.getElementById('prodDescricao').value.trim();
    const custo = Number(document.getElementById('prodCusto').value);
    const estoque = Number(document.getElementById('prodEstoque').value);
    if (!descricao || descricao.length > 300 || !Number.isFinite(custo) || custo <= 0) {
        statusProduto('Informe uma descrição de até 300 caracteres e um custo maior que zero.');
        return;
    }
    if (!Number.isSafeInteger(estoque) || estoque < 0) {
        statusProduto('Informe uma quantidade inteira de estoque, igual ou maior que zero.');
        return;
    }
    const precoSugerido = calcularPrecoFinal();
    const precoFinal = Number(document.getElementById('prodPrecoFinal').value);
    if (!Number.isFinite(precoFinal) || precoFinal <= 0) {
        statusProduto('Informe um preço de venda maior que zero.');
        return;
    }
    const gravacaoPreco = Number(document.getElementById('prodGravacaoPreco').value);
    if (!Number.isFinite(gravacaoPreco) || gravacaoPreco < 0) {
        statusProduto('Informe o valor da gravação (zero ou mais).');
        return;
    }
    salvandoProduto = true;
    bloquearEditor(true);
    statusProduto('Salvando produto…');
    const editando = Boolean(produtoEmEdicao);
    try {
        const dados = { descricao, estoque, categoria: document.getElementById('prodCategoria').value || 'itens', precoFinal, destaque: document.getElementById('prodDestaque').checked, personalizacao: document.getElementById('prodPersonalizacao').value, gravacaoPreco, updatedAt: new Date() };
        if (fotoEmEdicao !== null) dados.foto = fotoEmEdicao;
        const id = editando ? produtoEmEdicao : (novoProdutoRef ||= doc(produtosRef)).id;
        const batch = writeBatch(db);
        if (editando) batch.update(doc(db, 'produtos', id), { ...dados, custo: deleteField(), embalagem: deleteField(), precoSugerido: deleteField() });
        else batch.set(doc(db, 'produtos', id), { ...dados, foto: fotoEmEdicao, createdAt: new Date() });
        batch.set(doc(db, 'produtos_custo', id), { custo, embalagem: 9, precoSugerido, updatedAt: new Date() });
        await batch.commit();
        limparEditorProduto();
        statusProduto(editando ? 'Alterações salvas. A foto foi preservada ou atualizada conforme sua escolha.' : 'Produto cadastrado. Você já pode adicionar o próximo.');
    } catch (error) {
        statusProduto('Não foi possível salvar. Seus campos e a foto foram mantidos; tente novamente. ' + error.message);
    } finally {
        salvandoProduto = false;
        bloquearEditor(false);
    }
});

document.getElementById('btnCancelar').addEventListener('click', () => {
    if (salvandoProduto || processandoFoto) return;
    limparEditorProduto();
    statusProduto('Edição cancelada.');
});

window.mudarStatus = async (id, status) => {
    try {
        await runTransaction(db, async t => {
            const pedidoRef = doc(db, 'pedidos', id), snap = await t.get(pedidoRef);
            if (!snap.exists()) return;
            const o = snap.data();
            const upd = { status };
            // O pedido deve estar "com estoque baixado"? Site: só depois de pago. Manual: sempre, exceto cancelado.
            const deve = status !== 'cancelado' && (o.origem !== 'site' || ['pago', 'enviado', 'entregue'].includes(status));
            // Pedido manual antigo (antes do controle de estoque): não mexe no estoque
            const legado = o.origem !== 'site' && o.estoqueBaixado === undefined;
            if (!legado && deve !== !!o.estoqueBaixado) {
                const qtds = {};
                if (!deve && o.baixa) Object.assign(qtds, o.baixa);
                else for (const i of o.itens || []) if (i.produtoId) qtds[i.produtoId] = (qtds[i.produtoId] || 0) + i.qtd;
                const prods = [];
                for (const [pid, q] of Object.entries(qtds)) {
                    const ref = doc(db, 'produtos', pid);
                    prods.push({ pid, q, ref, snap: await t.get(ref) });
                }
                const baixa = {};
                for (const { pid, q, ref, snap: ps } of prods) {
                    if (!ps.exists()) continue;
                    const est = parseInt(ps.data().estoque, 10) || 0;
                    if (deve) { baixa[pid] = Math.min(est, q); t.update(ref, { estoque: est - baixa[pid] }); }
                    else t.update(ref, { estoque: est + q });
                }
                upd.estoqueBaixado = deve;
                upd.baixa = deve ? baixa : deleteField();
            }
            t.update(pedidoRef, upd);
        });
    } catch (e) { alert('Não foi possível alterar o status: ' + e.message); }
};

window.excluirPedido = async (id) => {
    if (!confirm('Excluir este pedido da nuvem?')) return;
    const devolver = pedidosCache.find(x => x.id === id)?.estoqueBaixado && confirm('Devolver as peças ao estoque?\nOK = devolver. Cancelar = manter a baixa.');
    try {
        await runTransaction(db, async t => {
            const pedidoRef = doc(db, 'pedidos', id), pedido = await t.get(pedidoRef);
            if (!pedido.exists()) return;
            const o = pedido.data(), qtds = { ...o.baixa }, prods = [];
            if (!o.baixa) for (const i of o.itens) if (i.produtoId) qtds[i.produtoId] = (qtds[i.produtoId] || 0) + i.qtd;
            if (devolver) for (const [pid, q] of Object.entries(qtds)) {
                const ref = doc(db, 'produtos', pid);
                prods.push({ q, ref, snap: await t.get(ref) });
            }
            for (const { q, ref, snap } of prods) if (snap.exists()) t.update(ref, { estoque: (parseInt(snap.data().estoque, 10) || 0) + q });
            t.delete(pedidoRef);
        });
    } catch (e) { alert('Não foi possível excluir: ' + e.message); }
};

window.enviarWhatsApp = (id) => {
    const pedido = pedidosCache.find(x => x.id === id);
    if (!pedido) return alert('Não foi possível carregar os detalhes do pedido.');
    let texto = `*Vênus Joias — Resumo do Pedido*\n\n*Cliente:* ${pedido.cliente}\n*Data:* ${pedido.data}\n\n`;
    pedido.itens.forEach(i => texto += `• ${i.qtd}x ${i.nome} — ${moeda.format(i.total)}\n`);
    texto += `\n*Total geral:* ${moeda.format(pedido.totalGeral)}\n\nAgradecemos a preferência!`;
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
};

window.editarProduto = (id) => {
    const produto = produtosCache.find(p => p.id === id);
    if (!produto) return;
    if (salvandoProduto || processandoFoto) return;
    produtoEmEdicao = id;
    novoProdutoRef = null;
    document.getElementById('prodFoto').value = '';
    statusProduto('Editando produto. A foto atual será mantida.');

    // Leva o usu�rio ao topo para ver o formul�rio de edi��o
    window.scrollTo({ top: 0, behavior: 'smooth' });

    document.getElementById('prodDescricao').value = produto.descricao;
    document.getElementById('prodCusto').value = produto.custo;
    const catEl = document.getElementById('prodCategoria');
    if (catEl) {
        const categoria = produto.categoria || 'itens';
        if (![...catEl.options].some(o => o.value === categoria)) catEl.add(new Option(categoria, categoria));
        catEl.value = categoria;
    }
    const pfEl = document.getElementById('prodPrecoFinal');
    if (pfEl) pfEl.value = (produto.precoFinal ?? '').toString();
    const estEl = document.getElementById('prodEstoque');
    if (estEl) estEl.value = String(parseInt(produto.estoque ?? 0, 10) || 0);
    document.getElementById('prodDestaque').checked = !!produto.destaque;
    document.getElementById('prodPersonalizacao').value = produto.personalizacao || 'nenhuma';
    document.getElementById('prodGravacaoPreco').value = Number(produto.gravacaoPreco ?? 20).toFixed(2);
    precoFinalEditadoManualmente = true;
    if (produto.foto) {
        document.getElementById('imgPreview').src = produto.foto;
        document.getElementById('imgPreview').style.display = 'block';
        document.getElementById('textoPreview').style.display = 'none';
    } else {
        document.getElementById('imgPreview').style.display = 'none';
        document.getElementById('textoPreview').style.display = 'block';
        document.getElementById('textoPreview').textContent = 'Nenhuma imagem selecionada';
    }
    fotoEmEdicao = null;
    document.getElementById('btnCancelar').style.display = 'inline-block';
    document.getElementById('btnSalvarProduto').textContent = 'Salvar alterações';
    calcularPrecoFinal();

    // Ajuda a deixar claro que o formul�rio est� em edi��o
    document.getElementById('prodDescricao')?.focus?.();
};

window.excluirProduto = async (id) => {
    if (!confirm('Tem certeza que deseja excluir este produto?')) return;
    const b = writeBatch(db);
    b.delete(doc(db, 'produtos', id));
    b.delete(doc(db, 'produtos_custo', id));
    await b.commit();
};

function configurarAbas() {
    document.querySelectorAll('.aba-nav').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const abaClicada = e.target.dataset.aba;
            document.querySelectorAll('.aba-nav').forEach(b => b.classList.remove('aba-ativa'));
            document.querySelectorAll('.aba-conteudo').forEach(aba => aba.style.display = 'none');
            const abaSelecionada = document.getElementById(`aba-${abaClicada}`);
            if (abaSelecionada) abaSelecionada.style.display = 'block';
            e.target.classList.add('aba-ativa');
        });
    });
}

configurarAbas();

// Integra??o: ao escolher um produto cadastrado, preenche o valor unit?rio
document.getElementById('itemNome')?.addEventListener('input', () => {
    const nome = (document.getElementById('itemNome').value || '').trim();
    if (!nome) return;
    const produto = produtosCache.find(p => (p.descricao || '').trim().toLowerCase() === nome.toLowerCase());
    if (!produto) return;
    const valor = Number(produto.precoFinal ?? 0);
    if (valor > 0) document.getElementById('itemValor').value = valor.toFixed(2);
});

// PWA
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw-admin.js', { scope: '/admin/' }).catch(() => {});


// ===== Personalização / impressão individual =====
function descPers(i) {
    const g = i.personalizacao; if (!g) return '';
    const partes = [];
    if (g.tamanho) partes.push('Nº da aliança: ' + escapeHtml(g.tamanho));
    if (g.texto) partes.push('Gravar: “' + escapeHtml(g.texto) + '”');
    return partes.length ? `<small style="display:block;color:#a05a00;font-weight:700">✍️ ${partes.join(' • ')}</small>` : '';
}

window.imprimirPedido = (id) => {
    const p = pedidosCache.find(x => x.id === id); if (!p) return;
    const brl = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
    const e = p.entrega || {};
    const pagto = { pix: 'Pix', cartao: 'Cartão de crédito' }[p.pagamento] || p.pagamento || '-';
    const endereco = e.rua ? `${e.rua}, ${e.numero || ''} ${e.complemento || ''} — ${e.bairro || ''}, ${e.cidade || ''}/${e.uf || ''} — CEP ${e.cep || ''}` : '';
    const linhas = (p.itens || []).map(i => {
        const g = i.personalizacao, partes = [];
        if (g?.tamanho) partes.push('Nº da aliança: <b>' + escapeHtml(g.tamanho) + '</b>');
        if (g?.texto) partes.push('Gravar: <b>“' + escapeHtml(g.texto) + '”</b>');
        const box = partes.length ? `<div class="grav">✍️ GRAVAÇÃO — ${partes.join(' &nbsp;•&nbsp; ')}</div>` : '';
        const unit = i.valor ?? (Number(i.total) / (i.qtd || 1));
        return `<tr><td>${escapeHtml(i.nome)}${box}</td><td class="c">${i.qtd}</td><td class="r">${brl(unit)}</td><td class="r">${brl(i.total)}</td></tr>`;
    }).join('');
    const logo = new URL('../Imagens/venusjoiaslogo.jpeg', location.href).href;
    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Pedido</title><style>
        @page{margin:14mm}*{box-sizing:border-box}body{font:13px/1.5 Arial,Helvetica,sans-serif;color:#1f1f1f;margin:0}
        header{display:flex;align-items:center;gap:14px;border-bottom:2px solid #1f1f1f;padding-bottom:10px;margin-bottom:14px}
        header img{height:64px}header h1{margin:0;font-size:20px;letter-spacing:.08em}header small{display:block;color:#666}
        h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;margin:16px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px}
        table{width:100%;border-collapse:collapse}th{text-align:left;font-size:11px;text-transform:uppercase;border-bottom:1px solid #1f1f1f;padding:6px 4px}
        td{padding:7px 4px;border-bottom:1px solid #ddd;vertical-align:top}.c{text-align:center}.r{text-align:right;white-space:nowrap}
        .grav{margin-top:5px;padding:5px 8px;border:1.5px solid #1f1f1f;border-radius:4px;font-size:13px;background:#f4f0e8}
        .tot{margin-left:auto;width:260px;margin-top:10px}.tot div{display:flex;justify-content:space-between;padding:2px 0}
        .tot .g{font-size:16px;font-weight:700;border-top:2px solid #1f1f1f;margin-top:4px;padding-top:6px}
        .meta{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px}
    </style></head><body>
        <header><img src="${logo}" alt=""><div><h1>VÊNUS JOIAS</h1><small>Pedido • ${escapeHtml(p.data || '')} • #${escapeHtml(String(p.id).slice(0, 6).toUpperCase())}</small></div></header>
        <h2>Cliente</h2>
        <div class="meta"><div><b>Nome:</b> ${escapeHtml(p.cliente)}</div><div><b>Telefone:</b> ${escapeHtml(p.telefone || '-')}</div></div>
        <h2>Itens</h2>
        <table><thead><tr><th>Item</th><th class="c">Qtd</th><th class="r">Unit.</th><th class="r">Total</th></tr></thead><tbody>${linhas}</tbody></table>
        <div class="tot">
            ${p.subtotal !== undefined ? `<div><span>Subtotal</span><span>${brl(p.subtotal)}</span></div>` : ''}
            ${p.desconto ? `<div><span>Desconto Pix</span><span>− ${brl(p.desconto)}</span></div>` : ''}
            ${p.frete ? `<div><span>Frete</span><span>${brl(p.frete)}</span></div>` : ''}
            <div class="g"><span>Total</span><span>${brl(p.totalGeral)}</span></div>
        </div>
        <h2>Entrega e pagamento</h2>
        <div class="meta">
            <div><b>Entrega:</b> ${escapeHtml(e.tipo === 'retirada' ? 'Retirada' : (e.servicoNome || e.tipo || '-'))}${e.prazo ? ' (até ' + escapeHtml(e.prazo) + ' dias úteis)' : ''}</div>
            <div><b>Pagamento:</b> ${escapeHtml(pagto)}${p.status ? ' • Status: ' + escapeHtml(p.status) : ''}</div>
        </div>
        ${endereco ? `<div style="margin-top:4px"><b>Endereço:</b> ${escapeHtml(endereco)}</div>` : ''}
        ${p.obs ? `<div style="margin-top:4px"><b>Obs.:</b> ${escapeHtml(p.obs)}</div>` : ''}
    </body></html>`;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
    const tituloAntigo = document.title;
    document.title = `Pedido ${p.cliente} ${p.data || ''}`.trim();     // nome sugerido do PDF
    const limpar = () => { document.title = tituloAntigo; setTimeout(() => f.remove(), 500); };
    const imprimir = () => { f.contentWindow.focus(); f.contentWindow.addEventListener('afterprint', limpar); f.contentWindow.print(); };
    const img = f.contentDocument.querySelector('img');
    if (img && !img.complete) { img.onload = img.onerror = imprimir; } else { imprimir(); }
};

// ===== Dashboard =====
function renderDashboard() {
    const box = document.getElementById('dashboard'); if (!box) return;
    const brl = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const per = document.getElementById('dashPeriodo')?.value || 'tudo';
    const h = new Date(), ano = String(h.getFullYear()), mesAtual = ano + '-' + String(h.getMonth() + 1).padStart(2, '0');
    const dentro = p => { const d = String(p.data || ''); return per === 'tudo' || (per === 'ano' && d.startsWith(ano)) || (per === 'mes' && d.startsWith(mesAtual)); };
    const valida = p => ['pago', 'enviado', 'entregue'].includes(p.status);
    const receita = p => Math.max(0, Number(p.totalGeral || 0) - Number(p.frete || 0));   // frete não é faturamento
    const vendas = pedidosCache.filter(p => valida(p) && dentro(p));
    const aguardando = pedidosCache.filter(p => !p.status || ['novo', 'pendente'].includes(p.status)).length;

    const meses = {}, prod = {}, cats = {};
    let fat = 0, itensVendidos = 0, gravacoes = 0, qtdGrav = 0, pro = 0, semCusto = 0;
    vendas.forEach(p => {
        const r = receita(p); fat += r;
        const ym = String(p.data || '').slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(ym)) { meses[ym] ||= { fat: 0, n: 0, pro: 0 }; meses[ym].fat += r; meses[ym].n++; }
        (p.itens || []).forEach(i => {
            const nome = String(i.nome || 'Item'), q = Number(i.qtd) || 0, t = Number(i.total) || 0;
            itensVendidos += q;
            prod[nome] ||= { q: 0, t: 0 }; prod[nome].q += q; prod[nome].t += t;
            const pr = produtosCache.find(x => x.id === i.produtoId) || produtosCache.find(x => (x.descricao || '').trim().toLowerCase() === nome.trim().toLowerCase());
            const c = categoriaNome(pr?.categoria || 'itens');
            cats[c] ||= { q: 0, t: 0 }; cats[c].q += q; cats[c].t += t;
            // Pró-labore = degrau de 20% de lucro da fórmula de preço: ((custo × 1,20 + 9) × 1,10) × 0,20 por peça
            const custo = Number(pr?.custo);
            if (custo > 0) { const lp = ((custo * 1.2 + 9) * 1.1) * 0.20 * q; pro += lp; if (meses[ym]) meses[ym].pro += lp; }
            else semCusto += q;
            if (i.gravacaoValor) { gravacoes += Number(i.gravacaoValor) * q; qtdGrav += q; }
        });
    });

    // série mensal (últimos 12 meses do período, incluindo meses sem venda)
    const chaves = Object.keys(meses).sort(); const serie = [];
    if (chaves.length) {
        let [y, m] = chaves[0].split('-').map(Number); const [y2, m2] = chaves[chaves.length - 1].split('-').map(Number);
        while (y < y2 || (y === y2 && m <= m2)) { const k = y + '-' + String(m).padStart(2, '0'); serie.push([k, meses[k] || { fat: 0, n: 0, pro: 0 }]); if (++m > 12) { m = 1; y++; } }
    }
    const ultimos = serie.slice(-12), maxFat = Math.max(1, ...ultimos.map(([, v]) => v.fat));
    const melhor = chaves.length ? chaves.reduce((a, b) => meses[b].fat > meses[a].fat ? b : a) : null;
    const nomeMes = (k, longo) => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', longo ? { month: 'long', year: 'numeric' } : { month: 'short', year: '2-digit' }); };
    const linhas = (obj, n) => Object.entries(obj).sort((a, b) => b[1].q - a[1].q || b[1].t - a[1].t).slice(0, n)
        .map(([nome, v], idx) => `<tr><td>${idx + 1}. ${escapeHtml(nome)}</td><td class="n">${v.q}</td><td class="n">${brl(v.t)}</td></tr>`).join('');

    box.innerHTML = `
        <div class="dash-kpis">
            <div class="kpi"><small>Faturamento</small><strong>${brl(fat)}</strong><em>sem frete</em></div>
            <div class="kpi"><small>Pedidos</small><strong>${vendas.length}</strong><em>${aguardando ? aguardando + ' aguardando pagamento' : 'nenhum aguardando pagamento'}</em></div>
            <div class="kpi"><small>Ticket médio</small><strong>${brl(vendas.length ? fat / vendas.length : 0)}</strong></div>
            <div class="kpi"><small>Peças vendidas</small><strong>${itensVendidos}</strong></div>
            <div class="kpi"><small>Melhor mês</small><strong style="text-transform:capitalize">${melhor ? nomeMes(melhor, true) : '—'}</strong><em>${melhor ? brl(meses[melhor].fat) : ''}</em></div>
            <div class="kpi" style="background:#e8f6ec"><small>Pró-labore (lucro 20%)</small><strong>${brl(pro)}</strong><em>${serie.length ? 'média ' + brl(pro / serie.length) + ' por mês' : ''}</em></div>
            <div class="kpi" style="background:#e8f6ec"><small>Pró-labore do mês atual</small><strong>${brl(meses[mesAtual]?.pro || 0)}</strong><em>${nomeMes(mesAtual, true)}</em></div>
            ${qtdGrav ? `<div class="kpi"><small>Gravações</small><strong>${qtdGrav}</strong><em>${brl(gravacoes)} cobrados</em></div>` : ''}
        </div>
        <div class="dash-grid">
            <div class="dash-box"><h4>Faturamento por mês</h4>${ultimos.length ? `<div class="dash-bars">${ultimos.map(([k, v]) => `<div class="bar ${k === melhor ? 'best' : ''}" title="${nomeMes(k, true)}: ${brl(v.fat)} (${v.n} pedidos)"><span class="bv">${Math.round(v.fat)}</span><div class="bf" style="height:${Math.max(1, v.fat / maxFat * 100)}%"></div><span class="bl">${nomeMes(k)}</span></div>`).join('')}</div>` : '<p class="vazio">Sem vendas no período.</p>'}</div>
            <div class="dash-box"><h4>Pró-labore por mês</h4>${ultimos.length ? `<table><thead><tr><th>Mês</th><th class="n">Pedidos</th><th class="n">Faturamento</th><th class="n">Pró-labore</th></tr></thead><tbody>${[...ultimos].reverse().map(([k, v]) => `<tr><td style="text-transform:capitalize">${nomeMes(k)}</td><td class="n">${v.n}</td><td class="n">${brl(v.fat)}</td><td class="n"><strong>${brl(v.pro)}</strong></td></tr>`).join('')}</tbody></table>` : '<p class="vazio">Sem vendas no período.</p>'}</div>
            <div class="dash-box"><h4>Mais vendidos</h4>${Object.keys(prod).length ? `<table><thead><tr><th>Produto</th><th class="n">Qtd</th><th class="n">Total</th></tr></thead><tbody>${linhas(prod, 10)}</tbody></table>` : '<p class="vazio">Sem vendas no período.</p>'}</div>
            <div class="dash-box"><h4>Por categoria</h4>${Object.keys(cats).length ? `<table><thead><tr><th>Categoria</th><th class="n">Qtd</th><th class="n">Total</th></tr></thead><tbody>${linhas(cats, 10)}</tbody></table>` : '<p class="vazio">Sem vendas no período.</p>'}</div>
        </div>
        <p class="dash-nota"><strong>Pró-labore</strong> = lucro de 20% da sua fórmula de preço, somado por peça vendida: (custo × 1,20 + R$ 9,00) × 1,10 × 0,20. É o valor previsto pela fórmula: não considera desconto no Pix nem preço final ajustado à mão, e a gravação fica de fora.${semCusto ? ` <strong>${semCusto} peça(s) sem custo cadastrado</strong> (produto excluído ou lançamento manual sem produto) ficaram fora do cálculo.` : ''}<br>Contam como venda: pedidos do site já <strong>pagos</strong> (pago, enviado ou entregue) e pedidos lançados aqui no painel (exceto cancelados). O faturamento não inclui frete; os totais por produto e categoria incluem gravação.</p>`;
}
document.getElementById('dashPeriodo')?.addEventListener('change', renderDashboard);

window.migrarCusto = async () => {
    const snap = await getDocs(produtosRef);
    let n = 0;
    for (const d of snap.docs) {
        const x = d.data();
        if (x.custo === undefined && x.precoSugerido === undefined && x.embalagem === undefined) continue;
        const b = writeBatch(db);
        b.set(doc(db, 'produtos_custo', d.id), { custo: x.custo ?? null, embalagem: x.embalagem ?? 9, precoSugerido: x.precoSugerido ?? null, updatedAt: new Date() }, { merge: true });
        b.update(d.ref, { custo: deleteField(), embalagem: deleteField(), precoSugerido: deleteField() });
        await b.commit(); n++;
    }
    alert(`${n} produto(s) migrado(s).`);
};
