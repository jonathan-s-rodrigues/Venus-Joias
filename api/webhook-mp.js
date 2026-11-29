import { db, initError, mp, siteUrl } from './_lib.js';
import { notificar, resumoPedido } from './_notificar.js';

export default async function handler(req, res) {
  if (initError || !process.env.MP_ACCESS_TOKEN) return res.status(500).end();
  try {
    const type = req.query.type || req.body?.type || req.query.topic;
    const id = req.query['data.id'] || req.body?.data?.id || (req.query.topic === 'payment' ? req.query.id : null);
    if (type !== 'payment' || !id) return res.status(200).end();

    // Nunca confia no corpo da notificação: consulta o pagamento direto no Mercado Pago
    const pay = await mp(`/v1/payments/${encodeURIComponent(id)}`);
    const orderId = pay.external_reference;
    if (!orderId) return res.status(200).end();
    const ref = db.collection('pedidos').doc(orderId);
    let pagouAgora = false, pedido = null;

    await db.runTransaction(async t => {
      const snap = await t.get(ref); if (!snap.exists) return;
      const o = snap.data();
      const upd = { mpPaymentId: String(pay.id), mpStatus: pay.status, mpMetodo: pay.payment_type_id || null };

      if (pay.status === 'approved' && o.status !== 'pago') {
        if (Math.abs(Number(pay.transaction_amount) - Number(o.totalGeral)) > 0.01) {
          upd.mpStatus = 'valor_divergente';           // não confirma: conferir manualmente
          return t.update(ref, upd);
        }
        // Estoque: soma por produto (peças personalizadas ficam em linhas separadas)
        const qtdPorProduto = {};
        if (!o.estoqueBaixado) for (const i of o.itens) qtdPorProduto[i.produtoId] = (qtdPorProduto[i.produtoId] || 0) + i.qtd;
        const prods = [];
        for (const pid of Object.keys(qtdPorProduto)) { const pr = db.collection('produtos').doc(pid); prods.push({ pr, q: qtdPorProduto[pid], snap: await t.get(pr) }); }
        for (const { pr, q, snap: ps } of prods) if (ps.exists) t.update(pr, { estoque: Math.max(0, (parseInt(ps.data().estoque, 10) || 0) - q) });
        Object.assign(upd, { status: 'pago', estoqueBaixado: true });
        pagouAgora = true; pedido = o;
      }
      t.update(ref, upd);
    });
    if (pagouAgora) await notificar(resumoPedido('✅ PEDIDO PAGO', orderId, pedido, siteUrl(req)));
    return res.status(200).end();
  } catch (e) {
    console.error('[webhook-mp]', e);
    return res.status(500).end();     // Mercado Pago tenta novamente
  }
}
