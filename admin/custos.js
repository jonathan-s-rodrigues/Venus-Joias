// Produtos = dados públicos (produtos) + custos (produtos_custo)
import { collection, doc, onSnapshot, writeBatch, deleteField } from "https://www.gstatic.com/firebasejs/9.22.1/firebase-firestore.js";
import { db } from '../js/firebase.js';

const PRIVADOS = ['custo', 'precoSugerido', 'embalagem'];
let migrando = false;

// Move os custos de produtos antigos. Cada lote é tudo ou nada.
async function migrar(lista) {
  const antigos = lista.filter(p => PRIVADOS.some(k => k in p));
  if (migrando || !antigos.length) return;
  migrando = true;
  try {
    for (let i = 0; i < antigos.length; i += 100) {
      const lote = writeBatch(db);
      for (const p of antigos.slice(i, i + 100)) {
        const priv = {}, limpa = {};
        for (const k of PRIVADOS) if (k in p) { if (Number(p[k]) > 0) priv[k] = p[k]; limpa[k] = deleteField(); }
        lote.set(doc(db, 'produtos_custo', p.id), priv, { merge: true });
        lote.update(doc(db, 'produtos', p.id), limpa);
      }
      await lote.commit();
    }
    console.log('[custos] migrados:', antigos.length);
  } catch (e) {
    console.error('[custos] falha na migração', e);
    alert('Não foi possível proteger os custos: ' + e.message);
  } finally { migrando = false; }
}

// Entrega ao painel os produtos já com o custo junto
export function observarProdutos(aoMudar, aoErrar) {
  let publicos = null, privados = null;
  const emitir = () => {
    if (!publicos || !privados) return;
    aoMudar(publicos.map(p => ({ ...p, ...privados.get(p.id), id: p.id })));
  };
  onSnapshot(collection(db, 'produtos'), s => {
    publicos = s.docs.map(d => ({ ...d.data(), id: d.id }));
    emitir(); migrar(publicos);
  }, aoErrar);
  onSnapshot(collection(db, 'produtos_custo'), s => {
    privados = new Map(s.docs.map(d => [d.id, d.data()]));
    emitir();
  }, aoErrar);
}

export async function salvarProduto(id, dados, novo) {
  const publico = { ...dados }, priv = {};
  for (const k of PRIVADOS) if (k in publico) { priv[k] = publico[k]; delete publico[k]; }
  const lote = writeBatch(db), ref = doc(db, 'produtos', id);
  if (novo) lote.set(ref, publico); else lote.update(ref, publico);
  lote.set(doc(db, 'produtos_custo', id), priv, { merge: true });
  await lote.commit();
}

export async function removerProduto(id) {
  const lote = writeBatch(db);
  lote.delete(doc(db, 'produtos', id));
  lote.delete(doc(db, 'produtos_custo', id));
  await lote.commit();
}
