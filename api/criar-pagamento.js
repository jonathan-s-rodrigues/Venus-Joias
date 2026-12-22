import { getAuth } from 'firebase-admin/auth';
import { db, initError, mp, CFG, r2, siteUrl, cotarFrete, carregarItens, HttpErr } from './_lib.js';
import { notificar, resumoPedido } from './_notificar.js';

const erro = (res, s, m, detalhe) => res.status(s).json({ erro: m, detalhe });

export default async function handler(req, res) {
  if (req.method !== 'POST') return erro(res, 405, 'Método não permitido');
  if (initError) return erro(res, 500, 'Configuração do servidor incompleta', initError);
  if (!process.env.MP_ACCESS_TOKEN) return erro(res, 500, 'Configuração do servidor incompleta', 'MP_ACCESS_TOKEN ausente');
  try {
    const orderId = req.body?.orderId;
    if (typeof orderId !== 'string' || !orderId) return erro(res, 400, 'Pedido inválido');
    const ref = db.collection('pedidos').doc(orderId), snap = await ref.get();
    if (!snap.exists) return erro(res, 404, 'Pedido não encontrado');
    const o = snap.data();
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const user = await getAuth().verifyIdToken(token).catch(() => null);
    if (!user || user.uid !== o.uid) return erro(res, 401, 'Entre na sua conta para pagar');
    if (o.origem !== 'site' || !['pix', 'cartao'].includes(o.pagamento)) return erro(res, 400, 'Pedido não é elegível para pagamento online');
    if (o.status === 'pago') return erro(res, 409, 'Pedido já pago');
    if (o.mpInitPoint) return res.json({ url: o.mpInitPoint });

    // Recalcula TUDO no servidor a partir do catálogo (preço, estoque e gravação)
    const { itens, sub } = await carregarItens(o.itens);
    const desconto = o.pagamento === 'pix' ? r2(sub * CFG.DESCONTO_PIX) : 0;
    let frete = 0, servico = null;
    if (o.entrega?.tipo === 'frete') {
      const cep = String(o.entrega.cep || '').replace(/\D/g, '');
      if (cep.length !== 8 || !o.entrega.servicoId) return erro(res, 400, 'Informe o CEP e escolha o frete');
      servico = (await cotarFrete({ cep, itens, sub })).find(x => x.id === String(o.entrega.servicoId));
      if (!servico) return erro(res, 409, 'Frete indisponível. Escolha novamente.');
      frete = servico.preco;
    }
    const total = r2(sub - desconto + frete);
    if (!(total > 0)) return erro(res, 400, 'Total inválido');

    const site = siteUrl(req), https = site.startsWith('https://');
    const back = s => `${site}/?mp=${s}&pedido=${orderId}`;
    const excluidos = o.pagamento === 'pix'
      ? ['credit_card', 'debit_card', 'ticket', 'prepaid_card']       // só Pix (saldo MP não pode ser excluído)
      : ['ticket', 'bank_transfer', 'prepaid_card'];                  // só cartão
    const qtdTotal = itens.reduce((s, i) => s + i.qtd, 0);
    const pref = await mp('/checkout/preferences', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ id: orderId, title: `Pedido Vênus Joias (${qtdTotal} ${qtdTotal === 1 ? 'item' : 'itens'})`, quantity: 1, unit_price: total, currency_id: 'BRL' }],
        external_reference: orderId,
        statement_descriptor: 'VENUS JOIAS',
        notification_url: https ? `${site}/api/webhook-mp` : undefined,
        back_urls: { success: back('ok'), pending: back('pendente'), failure: back('falhou') },
        ...(https ? { auto_return: 'approved' } : {}),
        payment_methods: { excluded_payment_types: excluidos.map(id => ({ id })), installments: o.pagamento === 'cartao' ? CFG.PARCELAS_MAX : 1 },
      }),
    });

    const entrega = servico ? { ...o.entrega, servicoNome: servico.nome, prazo: servico.prazo ?? null } : o.entrega;
    await ref.update({ entrega, itens, subtotal: sub, desconto, frete, totalGeral: total, mpPreferenceId: pref.id, mpInitPoint: pref.init_point, mpStatus: 'aguardando' });
    await notificar(resumoPedido('🛍️ NOVO PEDIDO — aguardando pagamento', orderId, { ...o, entrega, itens, totalGeral: total }, site));
    return res.json({ url: pref.init_point });
  } catch (e) {
    if (e instanceof HttpErr) return erro(res, e.status, e.message);
    console.error('[criar-pagamento]', e);
    return erro(res, 500, 'Não foi possível iniciar o pagamento', String(e.message).slice(0, 300));
  }
}
