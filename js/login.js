// Login da cliente. Uso: const user = await exigirLogin();  (null se ela fechar a janela)
import { auth } from './firebase.js';
import { GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/9.22.1/firebase-auth.js";

const logada = () => auth.currentUser && !auth.currentUser.isAnonymous;
const campo = 'width:100%;padding:12px 14px;border:1px solid var(--border);border-radius:14px;font:inherit';
const MSG = {
  'auth/invalid-email': 'E-mail inválido.',
  'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
  'auth/email-already-in-use': 'Este e-mail já tem conta. Toque em Entrar.',
  'auth/user-not-found': 'E-mail ou senha incorretos.',
  'auth/wrong-password': 'E-mail ou senha incorretos.',
  'auth/invalid-login-credentials': 'E-mail ou senha incorretos.',
  'auth/invalid-credential': 'E-mail ou senha incorretos.',
  'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Libere pop-ups ou use e-mail e senha.',
  'auth/unauthorized-domain': 'Login indisponível neste endereço. Avise a loja.',
};

export async function exigirLogin() {
  await auth.authStateReady?.();
  if (logada()) return auth.currentUser;
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.style.cssText = 'margin:auto;border:0;border-radius:22px;padding:24px;width:min(360px,92vw)';
    d.innerHTML = `<form style="display:grid;gap:10px">
      <h3 style="font-family:var(--font-heading)">Entre para fazer seu pedido</h3>
      <button type="button" class="btn-secundario" data-a="google">Entrar com Google</button>
      <input name="email" type="email" placeholder="E-mail" autocomplete="email" style="${campo}">
      <input name="senha" type="password" placeholder="Senha" autocomplete="current-password" style="${campo}">
      <button class="btn-checkout dark">Entrar</button>
      <button type="button" class="btn-secundario" data-a="criar">Criar conta</button>
      <button type="button" class="link-btn" data-a="reset">Esqueci a senha</button>
      <button type="button" class="link-btn" data-a="fechar">Continuar olhando</button>
      <p class="erro" role="alert"></p></form>`;
    document.body.appendChild(d);
    const f = d.querySelector('form'), aviso = d.querySelector('.erro');
    const email = () => f.elements.email.value.trim(), senha = () => f.elements.senha.value;
    const acoes = {
      google: () => signInWithPopup(auth, new GoogleAuthProvider()),
      entrar: () => signInWithEmailAndPassword(auth, email(), senha()),
      criar: () => createUserWithEmailAndPassword(auth, email(), senha()),
      reset: () => sendPasswordResetEmail(auth, email()),
    };
    const tentar = async nome => {
      aviso.textContent = '';
      try {
        await acoes[nome]();
        if (nome === 'reset') aviso.textContent = 'Se houver uma conta, você receberá um e-mail.';
        else d.close();
      } catch (e) { aviso.textContent = MSG[e.code] || 'Não foi possível entrar. Tente novamente.'; }
    };
    f.onsubmit = e => { e.preventDefault(); tentar('entrar'); };
    f.onclick = e => { const a = e.target.dataset.a; if (a === 'fechar') d.close(); else if (a) tentar(a); };
    d.onclose = () => { d.remove(); resolve(logada() ? auth.currentUser : null); };
    d.showModal();
  });
}
