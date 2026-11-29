import { initError, cotarFrete, carregarItens, HttpErr } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido' });
  if (initError) return res.status(500).json({ erro: 'Configuração do servidor incompleta', detalhe: initError });
  try {
    const cep = String(req.body?.cep || '').replace(/\D/g, '');
    if (cep.length !== 8) return res.status(400).json({ erro: 'CEP inválido' });
    const { itens, sub } = await carregarItens(req.body?.itens);
    return res.json({ opcoes: await cotarFrete({ cep, itens, sub }) });
  } catch (e) {
    if (e instanceof HttpErr) return res.status(e.status).json({ erro: e.message });
    console.error('[frete]', e);
    return res.status(502).json({ erro: 'Não foi possível calcular o frete agora', detalhe: String(e.message).slice(0, 300) });
  }
}
