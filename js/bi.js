// Fonte de dados para Power BI (Web). Protegida por token.
// Uso: https://SEU-SITE/api/bi?tabela=itens&token=SEU_BI_TOKEN        (CSV, ideal p/ Power BI)
// tabelas: pedidos | itens | produtos     formato: ?formato=json opcional
import { db, initError } from './_lib.js';
import { timingSafeEqual } from 'node:crypto';

const igual = (a, b) => { const A = Buffer.from(String(a)), B = Buffer.from(String(b)); return A.length === B.length && timingSafeEqual(A, B); };
const csv = rows => {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cel = v => { const s = v == null ? '' : String(v); return /[";\n,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '\uFEFF' + [cols.join(','), ...rows.map(r => cols.map(c => cel(r[c])).join(','))].join('\n');
};
const vendaValida = p => p.origem === 'site' ? ['pago', 'enviado', 'entregue'].includes(p.status) : p.status !== 'cancelado';

export default async function handler(req, res) {
  if (initError) return res.status(500).json({ erro: 'Servidor sem Firebase' });
  if (!process.env.BI_TOKEN || !igual(req.query.token || '', process.env.BI_TOKEN)) return res.status(401).json({ erro: 'Não autorizado' });
  try {
    const tabela = req.query.tabela || 'itens';
    let rows = [];
    if (tabela === 'produtos') {
      rows = (await db.collection('produtos').get()).docs.map(d => { const x = d.data(); return {
        produto_id: d.id, descricao: x.descricao, categoria: x.categoria || 'itens', custo: x.custo || 0, preco_final: x.precoFinal || 0,
        estoque: x.estoque || 0, destaque: x.destaque ? 1 : 0, personalizacao: x.personalizacao || 'nenhuma',
        margem_pct: x.precoFinal > 0 ? Math.round((1 - (x.custo || 0) / x.precoFinal) * 1000) / 10 : 0 }; });
    } else {
      const peds = (await db.collection('pedidos').get()).docs.map(d => ({ id: d.id, ...d.data() }));
      const prods = Object.fromEntries((await db.collection('produtos').get()).docs.map(d => [d.id, d.data()]));
      if (tabela === 'pedidos') rows = peds.map(p => ({
        pedido_id: p.id, data: p.data, cliente: p.cliente, origem: p.origem || 'painel', status: p.status || 'manual', venda_valida: vendaValida(p) ? 1 : 0,
        pagamento: p.pagamento || '', entrega: p.entrega?.tipo || '', cidade: p.entrega?.cidade || '', uf: p.entrega?.uf || '',
        subtotal: p.subtotal ?? p.totalGeral ?? 0, desconto: p.desconto || 0, frete: p.frete || 0, total: p.totalGeral || 0 }));
      else rows = peds.flatMap(p => (p.itens || []).map(i => { const pr = prods[i.produtoId] || {}, custo = Number(pr.custo) || 0, q = Number(i.qtd) || 0; return {
        pedido_id: p.id, data: p.data, venda_valida: vendaValida(p) ? 1 : 0, produto_id: i.produtoId || '', produto: i.nome, categoria: pr.categoria || 'itens',
        qtd: q, valor_unit: i.valor ?? 0, total: i.total ?? 0, custo_unit: custo, gravacao: i.gravacaoValor || 0,
        pro_labore: custo > 0 ? Math.round(((custo * 1.2 + 9) * 1.1) * 0.2 * q * 100) / 100 : 0 }; }));
    }
    if (req.query.formato === 'json') return res.json(rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(csv(rows));
  } catch (e) { console.error('[bi]', e); return res.status(500).json({ erro: 'Falha ao gerar dados' }); }
}
