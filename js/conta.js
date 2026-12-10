// Vênus Joias — conta da cliente (login, cadastro, Google, meus pedidos, dados salvos)
import { auth, db } from './firebase.js';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPopup, GoogleAuthProvider, signOut, signInAnonymously,
  onAuthStateChanged, sendPasswordResetEmail, sendEmailVerification, updateProfile } from "https://www.gstatic.com/firebasejs/9.22.1/firebase-auth.js";
import { doc, getDoc, setDoc, collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/9.22.1/firebase-firestore.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const ERR = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.', 'auth/wrong-password': 'E-mail ou senha incorretos.', 'auth/user-not-found': 'E-mail ou senha incorretos.',
  'auth/invalid-email': 'E-mail inválido.', 'auth/email-already-in-use': 'Já existe uma conta com este e-mail. Tente entrar.',
  'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.', 'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos.',
  'auth/network-request-failed': 'Sem conexão. Tente novamente.', 'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '', 'auth/unauthorized-domain': 'Domínio não autorizado no Firebase (Authentication → Settings → Authorized domains).'
};
const STATUS = { novo: 'Aguardando pagamento', pago: 'Pago', enviado: 'Enviado', entregue: 'Entregue', cancelado: 'Cancelado' };
const logada = u => !!u && !u.isAnonymous;
let modo = 'login', perfil = null;

function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2200); }

// ---- UI ----
const btn = document.createElement('button');
btn.id = 'acct-btn'; btn.className = 'icon-btn'; btn.setAttribute('aria-label', 'Minha conta'); btn.innerHTML = '<i class="fa-solid fa-user"></i>';
document.querySelector('.nav-menu')?.insertBefore(btn, $('cart-btn'));
document.body.insertAdjacentHTML('beforeend', `<div id="acct" class="acct-modal"><div class="acct-box" role="dialog" aria-modal="true" aria-label="Minha conta"><button class="close-btn acct-close" id="acctClose" aria-label="Fechar">&times;</button><div id="acctBody"></div></div></div>`);
const open = () => { $('acct').classList.add('open'); render(); }, close = () => $('acct').classList.remove('open');
btn.onclick = open; $('acctClose').onclick = close;
$('acct').addEventListener('click', e => { if (e.target === $('acct')) close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

function render() {
  const u = auth.currentUser, b = $('acctBody');
  if (!logada(u)) {
    const reset = modo === 'reset', cad = modo === 'cadastro';
    b.innerHTML = `<h3>${reset ? 'Recuperar senha' : 'Minha conta'}</h3>
      ${reset ? '' : `<div class="acct-tabs"><button data-m="login" class="${!cad ? 'on' : ''}">Entrar</button><button data-m="cadastro" class="${cad ? 'on' : ''}">Criar conta</button></div>`}
      <form id="acctForm" class="acct-form" autocomplete="on">
        ${cad ? '<input id="aNome" placeholder="Nome completo" autocomplete="name" required>' : ''}
        <input id="aEmail" type="email" placeholder="E-mail" autocomplete="email" required>
        ${reset ? '' : `<input id="aSenha" type="password" placeholder="Senha${cad ? ' (mín. 6 caracteres)' : ''}" autocomplete="${cad ? 'new-password' : 'current-password'}" minlength="6" required>`}
        <p id="aErro" class="erro" role="alert"></p>
        <button class="btn-checkout dark" id="aSubmit" type="submit">${reset ? 'Enviar link de recuperação' : cad ? 'Criar minha conta' : 'Entrar'}</button>
        ${reset ? '<button type="button" class="link-btn" data-m="login">← Voltar</button>' : `
          ${cad ? '' : '<button type="button" class="link-btn" data-m="reset">Esqueci minha senha</button>'}
          <div class="acct-or"><span>ou</span></div>
          <button type="button" class="acct-google" id="aGoogle"><i class="fa-brands fa-google"></i> Continuar com Google</button>`}
      </form>`;
    return;
  }
  const nome = perfil?.nome || u.displayName || u.email.split('@')[0];
  b.innerHTML = `<h3>Olá, ${esc(nome.split(' ')[0])}</h3><p class="muted">${esc(u.email)}${u.emailVerified ? '' : ' • e-mail não confirmado'}</p>
    <div class="acct-tabs"><button data-m="pedidos" class="${modo !== 'dados' ? 'on' : ''}">Meus pedidos</button><button data-m="dados" class="${modo === 'dados' ? 'on' : ''}">Meus dados</button></div>
    <div id="acctPane"></div><button class="link-btn" id="aSair" type="button">Sair da conta</button>`;
  modo === 'dados' ? paneDados() : panePedidos();
}

async function panePedidos() {
  const pane = $('acctPane'); pane.innerHTML = '<p class="muted">Carregando pedidos…</p>';
  try {
    const snap = await getDocs(query(collection(db, 'pedidos'), where('uid', '==', auth.currentUser.uid)));
    const l = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    pane.innerHTML = l.length ? l.map(p => `<div class="acct-ped"><div><strong>#${esc(p.id.slice(0, 6).toUpperCase())}</strong> <span class="muted">${esc(p.data || '')}</span><span class="acct-st st-${esc(p.status || 'novo')}">${esc(STATUS[p.status] || p.status || '—')}</span></div>
      <small class="muted">${(p.itens || []).map(i => `${i.qtd}x ${esc(i.nome)}`).join(' • ')}</small><div><strong>${BRL.format(p.totalGeral || 0)}</strong></div></div>`).join('')
      : '<p class="muted">Você ainda não fez pedidos logada. Pedidos feitos como visitante não aparecem aqui.</p>';
  } catch (e) { console.error(e); pane.innerHTML = '<p class="erro">Não foi possível carregar seus pedidos agora.</p>'; }
}

function paneDados() {
  const p = perfil || {}, f = (id, ph, v, extra = '') => `<input id="${id}" placeholder="${ph}" value="${esc(v)}" ${extra}>`;
  $('acctPane').innerHTML = `<form id="dadosForm" class="acct-form"><p class="muted">Salvamos para preencher o checkout automaticamente.</p>
    ${f('dNome', 'Nome completo', p.nome || auth.currentUser.displayName || '', 'autocomplete="name"')}${f('dFone', 'WhatsApp com DDD', p.telefone, 'inputmode="tel" autocomplete="tel"')}
    ${f('dCep', 'CEP', p.cep, 'inputmode="numeric" maxlength="9" autocomplete="postal-code"')}${f('dRua', 'Rua', p.rua)}
    <div class="two">${f('dNum', 'Número', p.numero)}${f('dComp', 'Complemento', p.complemento)}</div>${f('dBairro', 'Bairro', p.bairro)}
    <div class="two">${f('dCidade', 'Cidade', p.cidade)}${f('dUf', 'UF', p.uf, 'maxlength="2"')}</div>
    <p id="dMsg" class="erro" role="status"></p><button class="btn-checkout dark" type="submit">Salvar dados</button></form>`;
}

// ---- Eventos ----
$('acct').addEventListener('click', e => {
  const m = e.target.closest('[data-m]'); if (m) { modo = m.dataset.m; render(); }
  if (e.target.closest('#aSair')) sair();
  if (e.target.closest('#aGoogle')) google();
});
$('acct').addEventListener('input', async e => {
  if (e.target.id !== 'dCep') return;
  const v = e.target.value.replace(/\D/g, '').slice(0, 8); e.target.value = v.length > 5 ? v.slice(0, 5) + '-' + v.slice(5) : v;
  if (v.length !== 8) return;
  try { const r = await (await fetch(`https://viacep.com.br/ws/${v}/json/`)).json(); if (r.erro) return;
    $('dRua').value = r.logradouro || ''; $('dBairro').value = r.bairro || ''; $('dCidade').value = r.localidade || ''; $('dUf').value = r.uf || ''; $('dNum').focus(); } catch { }
});
$('acct').addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'acctForm') return enviar();
  if (e.target.id === 'dadosForm') return salvarDados();
});

async function enviar() {
  const erro = m => { $('aErro').textContent = m; }, bt = $('aSubmit'); erro('');
  const email = $('aEmail').value.trim(), senha = $('aSenha')?.value || '';
  bt.disabled = true;
  try {
    if (modo === 'reset') { await sendPasswordResetEmail(auth, email); erro(''); $('aErro').style.color = 'inherit'; $('aErro').textContent = 'Se o e-mail estiver cadastrado, enviamos o link de recuperação.'; return; }
    if (modo === 'cadastro') {
      const nome = $('aNome').value.trim(); if (nome.length < 3) return erro('Informe seu nome completo.');
      const c = await createUserWithEmailAndPassword(auth, email, senha);
      await updateProfile(c.user, { displayName: nome });
      perfil = { nome, email }; await setDoc(doc(db, 'clientes', c.user.uid), { nome, email, criadoEm: new Date() }, { merge: true });
      sendEmailVerification(c.user).catch(() => { });
      toast('Conta criada! Enviamos um e-mail de confirmação.');
    } else { await signInWithEmailAndPassword(auth, email, senha); toast('Bem-vinda de volta!'); }
    modo = 'pedidos'; close();
  } catch (x) { erro(x.code in ERR ? ERR[x.code] : 'Não foi possível concluir. Tente novamente.'); console.error(x); }
  finally { bt.disabled = false; }
}

async function google() {
  try {
    const c = await signInWithPopup(auth, new GoogleAuthProvider());
    await setDoc(doc(db, 'clientes', c.user.uid), { nome: c.user.displayName || '', email: c.user.email || '' }, { merge: true });
    modo = 'pedidos'; close(); toast('Login realizado!');
  } catch (x) { const m = ERR[x.code]; if (m !== '') { const el = $('aErro'); if (el) el.textContent = m ?? 'Não foi possível entrar com o Google.'; } console.error(x); }
}

async function salvarDados() {
  const v = id => $(id).value.trim(), msg = $('dMsg');
  const d = { nome: v('dNome'), telefone: v('dFone'), cep: v('dCep'), rua: v('dRua'), numero: v('dNum'), complemento: v('dComp'), bairro: v('dBairro'), cidade: v('dCidade'), uf: v('dUf').toUpperCase().slice(0, 2), email: auth.currentUser.email };
  try { await setDoc(doc(db, 'clientes', auth.currentUser.uid), d, { merge: true }); perfil = { ...perfil, ...d }; msg.style.color = 'inherit'; msg.textContent = 'Dados salvos!'; }
  catch (x) { console.error(x); msg.style.color = ''; msg.textContent = 'Não foi possível salvar agora.'; }
}

async function sair() { await signOut(auth); perfil = null; try { await signInAnonymously(auth); } catch { } modo = 'login'; close(); toast('Você saiu da conta.'); }

// ---- Sessão ----
onAuthStateChanged(auth, async u => {
  btn.classList.toggle('logada', logada(u)); btn.title = logada(u) ? 'Minha conta' : 'Entrar';
  perfil = null;
  if (logada(u)) { try { const s = await getDoc(doc(db, 'clientes', u.uid)); perfil = s.exists() ? s.data() : null; } catch { } }
  if ($('acct').classList.contains('open')) render();
});

// ---- Checkout: preenche com os dados salvos (só campos vazios) ----
$('goCheckout')?.addEventListener('click', () => {
  const u = auth.currentUser; if (!logada(u)) return;
  const set = (id, v) => { const el = $(id); if (el && !el.value && v) el.value = v; };
  set('coNome', perfil?.nome || u.displayName); set('coFone', perfil?.telefone);
  if (perfil?.cep && !$('coCep').value) { set('coCep', perfil.cep); set('coRua', perfil.rua); set('coNum', perfil.numero); set('coComp', perfil.complemento); set('coBairro', perfil.bairro); set('coCidade', perfil.cidade); set('coUf', perfil.uf); }
});
