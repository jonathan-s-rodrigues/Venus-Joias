// Avisos de pedido. Ative um ou mais canais pelas variáveis de ambiente (veja .env.example).
const brl = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');

export function canaisAtivos() {
  const c = [];
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) c.push('telegram');
  if (process.env.RESEND_API_KEY && process.env.NOTIFY_EMAIL) c.push('email');
  if (process.env.CALLMEBOT_PHONE && process.env.CALLMEBOT_APIKEY) c.push('whatsapp');
  return c;
}

export function resumoPedido(titulo, id, o, site = '') {
  const L = [titulo, `Pedido #${String(id).slice(0, 6).toUpperCase()}`, `Cliente: ${o.cliente}${o.telefone ? ' • ' + o.telefone : ''}`, ''];
  for (const i of o.itens || []) {
    L.push(`• ${i.qtd}x ${i.nome} — ${brl(i.total)}`);
    const g = i.personalizacao;
    if (g) { const p = []; if (g.tamanho) p.push(`Nº aliança: ${g.tamanho}`); if (g.texto) p.push(`Gravar: "${g.texto}"`); if (p.length) L.push(`   ✍️ ${p.join(' • ')}`); }
  }
  const e = o.entrega || {};
  L.push('', e.tipo === 'retirada' ? 'Entrega: Retirada' : `Envio: ${e.servicoNome || 'Frete'} — ${[e.rua, e.numero, e.bairro, e.cidade && `${e.cidade}/${e.uf}`, e.cep && `CEP ${e.cep}`].filter(Boolean).join(', ')}`);
  L.push(`Pagamento: ${o.pagamento === 'pix' ? 'Pix' : 'Cartão'} • Total: ${brl(o.totalGeral)}`);
  if (o.obs) L.push(`Obs: ${o.obs}`);
  if (site) L.push('', `${site}/admin/`);
  return L.join('\n');
}

async function tenta(nome, fn) { try { const r = await fn(); if (!r.ok) console.error('[notificar]', nome, r.status, (await r.text()).slice(0, 150)); } catch (e) { console.error('[notificar]', nome, e.message); } }

export async function notificar(texto) {
  const env = process.env, jobs = [];
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID)
    jobs.push(tenta('telegram', () => fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: texto }) })));
  if (env.RESEND_API_KEY && env.NOTIFY_EMAIL)
    jobs.push(tenta('email', () => fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: env.EMAIL_FROM || 'Vênus Joias <onboarding@resend.dev>', to: env.NOTIFY_EMAIL.split(',').map(s => s.trim()), subject: texto.split('\n')[0], text: texto }) })));
  if (env.CALLMEBOT_PHONE && env.CALLMEBOT_APIKEY)
    jobs.push(tenta('whatsapp', () => fetch(`https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(env.CALLMEBOT_PHONE)}&text=${encodeURIComponent(texto)}&apikey=${encodeURIComponent(env.CALLMEBOT_APIKEY)}`)));
  await Promise.all(jobs);
}
