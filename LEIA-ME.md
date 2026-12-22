# Vênus Joias — projeto unificado
- `/` loja (PWA instalável) · `/admin/` painel (PWA) · `js/config.js` ajustes da loja
## Antes de publicar
1. **js/config.js**: coloque sua chave Pix (`PIX_CHAVE`), frete e desconto.
2. **Firebase → Firestore → Regras**: cole o conteúdo de `firestore.rules` e publique.
3. **Authentication → Sign-in method**: ative *Google* e *E-mail/senha*; em *Authorized domains* adicione seu domínio. Para liberar o painel, crie no Firestore um documento `admins/{UID}` para cada administrador (use o UID exibido em Authentication → Users). O login anônimo não é necessário para a loja.
4. Publique a pasta inteira na Vercel (raiz = esta pasta). Precisa ser HTTPS para instalar como app.
## Como funciona
- Produto marcado com ⭐ no painel aparece em **Destaques** e no **carrossel**.
- Pedido do site cai em **Pedidos** (origem "site") com entrega, pagamento e status. Ao marcar **pago**, o estoque baixa sozinho.
- Cartão: a loja envia o link de pagamento no WhatsApp (gateway automático = próxima etapa, exige backend).
- Ícones do app gerados da logo em `/icons` (192, 512, maskable, Apple).

## Mercado Pago (Pix e cartão automáticos)
Fluxo: cliente escolhe Pix ou cartão → pedido é salvo → site abre o Checkout do Mercado Pago → ao aprovar, o webhook marca o pedido como **pago** e baixa o estoque.
1. **Credenciais**: Mercado Pago → *Suas integrações* → crie uma aplicação (Checkout Pro) → copie o **Access Token**. Comece com o de **teste**; troque pelo de produção quando for vender de verdade.
2. **Conta de serviço**: Firebase → ⚙️ Configurações do projeto → *Contas de serviço* → *Gerar nova chave privada*. Cole o JSON inteiro (uma linha) na variável `FIREBASE_SERVICE_ACCOUNT`.
3. **Vercel → Settings → Environment Variables**: crie `MP_ACCESS_TOKEN`, `FIREBASE_SERVICE_ACCOUNT` e (opcional) `SITE_URL`. Veja `.env.example`. Refaça o deploy depois.
4. **Webhook**: Mercado Pago → sua aplicação → *Webhooks* → URL `https://SEU-SITE/api/webhook-mp` → evento **Pagamentos**.
5. `DESCONTO_PIX`, `FRETE_ENVIO`, `FRETE_GRATIS_ACIMA` e `PARCELAS_MAX` existem em `js/config.js` (exibição) e nas variáveis da Vercel (cálculo real). **Mantenha os dois iguais**; o servidor sempre recalcula os valores.
- Entrega: **Retirada** (grátis) ou **Frete** (valor fixo `FRETE_ENVIO`, grátis acima de `FRETE_GRATIS_ACIMA`). Pagamento só online (Pix ou cartão).

## Frete real (Melhor Envio)
1. Melhor Envio → *Integrações → Área do desenvolvedor* → crie um app e gere um **token** (sandbox em sandbox.melhorenvio.com.br; produção em melhorenvio.com.br). Marque o escopo de **cálculo de fretes** (shipping-calculate).
2. Vercel: crie `MELHORENVIO_TOKEN`, `MELHORENVIO_ENV` (`sandbox` ou `producao`), `CEP_ORIGEM`, `CONTATO_EMAIL` e, se quiser, `PACOTE_*` (padrão 16×11×2 cm, 100 g). Faça novo deploy e confira em `/api/status`.
3. A cliente digita o CEP → vê PAC/SEDEX com preço e prazo. O servidor recalcula o frete na hora do pagamento. Frete grátis acima do valor configurado vale para a opção mais barata.

## Personalização (pulseiras e alianças)
- No painel → Produtos, escolha **Personalização**: *Gravação de nome* (pulseiras etc.) ou *Aliança* (número obrigatório + gravação opcional).
- **Valor da gravação** (padrão R$ 20,00) é por produto e pode ser alterado a qualquer momento. O servidor sempre usa o valor do catálogo.
- Na loja, o produto personalizável abre a janela de detalhes com os campos. Cada peça personalizada vai para a sacola em uma linha própria (para casais: adicione cada aliança separadamente).
- O pedido, o aviso e o PDF mostram a gravação em destaque para o gravador.

## Avisos de pedido novo e pedido pago
Ative um ou mais canais na Vercel (variáveis em `.env.example`): **Telegram** (grátis), **e-mail via Resend** ou **WhatsApp via CallMeBot** (não oficial, só para o seu número). Depois de um novo deploy, confira o campo `AVISOS` em `/api/status`. Para testar: defina `NOTIFY_TEST_KEY` e abra `/api/status?testar=SEU_VALOR`.

## Painel: impressão e dashboard
- **Imprimir / PDF** gera uma folha só do pedido escolhido (logo, itens, gravação, endereço, pagamento).
- **Dashboard**: faturamento (sem frete), pedidos, ticket médio, peças vendidas, melhor mês, mais vendidos e categorias. Conta pedido do site só depois de pago.

## Pró-labore (dashboard)
Pró-labore = lucro de 20% da fórmula de preço, por peça vendida: `(custo × 1,20 + 9) × 1,10 × 0,20`. O dashboard mostra o total do período, a média por mês, o valor do mês atual e uma tabela mês a mês. Peças sem custo cadastrado ficam fora (o painel avisa).
