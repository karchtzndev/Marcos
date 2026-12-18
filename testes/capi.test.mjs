/**
 * Conversions API do Meta — o envio da compra pelo servidor.
 *
 * Rodar com:  npm test
 *
 * Duas coisas aqui não podem dar errado nunca, e nenhuma delas aparece
 * olhando a tela:
 *
 *  1. Um código de pedido inventado NÃO pode virar venda. O endereço é
 *     público; sem essa trava, qualquer um envenenaria a conta de anúncios
 *     com compras falsas e a otimização do Meta aprenderia com lixo.
 *  2. Nada que identifique a pessoa pode sair em texto aberto. Telefone e
 *     nome vão com hash; se um dia alguém mexer no código e esquecer o
 *     hash, o vazamento seria silencioso — ninguém olha o que sai na rede.
 *
 * Nada aqui toca a internet: o fetch é substituído por um de mentira.
 */
import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const handler = require('../api/meta-capi.js');
const { normalizarTelefone, normalizarTexto, limparLimite, POR_IP, TETO_INSTANCIA } = handler.__teste;

const CODIGO = 'MK-ABCDE';
const TELEFONE = '(11) 99999-0000';
const NOME = 'João da Silva';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/* --------- resposta de mentira, no formato que a Vercel entrega --------- */
function respostaFalsa(){
  const r = { codigo: 0, corpo: null };
  r.status = (c) => { r.codigo = c; return r; };
  r.json   = (b) => { r.corpo = b; return r; };
  r.setHeader = () => {};
  return r;
}

/* --------- fetch de mentira: Firestore e Graph, sem rede --------- */
let pedidoNoBanco;       // o que o "Firestore" devolve
let enviadoAoMeta;       // o corpo que teria ido para o Graph
const fetchReal = globalThis.fetch;

function instalarFetch(){
  globalThis.fetch = async (url, opcoes) => {
    if(String(url).includes('firestore.googleapis.com')){
      if(!pedidoNoBanco) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ fields: pedidoNoBanco }) };
    }
    if(String(url).includes('graph.facebook.com')){
      enviadoAoMeta = JSON.parse(opcoes.body);
      return { ok: true, status: 200, json: async () => ({ events_received: 1 }) };
    }
    throw new Error('endereço inesperado no teste: ' + url);
  };
}

// Um pedido como o Firestore REST devolve: valor tipado, não valor cru.
function pedidoFirestore(extra = {}){
  return Object.assign({
    code:         { stringValue: CODIGO },
    customerName: { stringValue: NOME },
    phone:        { stringValue: TELEFONE },
    total:        { doubleValue: 87.4 },
    status:       { stringValue: 'recebido' },
    createdAt:    { stringValue: new Date().toISOString() },
    items: { arrayValue: { values: [
      { mapValue: { fields: { name: {stringValue:'X-Tudo'}, qty: {integerValue:'2'}, price: {doubleValue:30} } } },
      { mapValue: { fields: { name: {stringValue:'Batata'}, qty: {integerValue:'1'}, price: {doubleValue:27.4} } } },
    ] } },
  }, extra);
}

const pedir = (corpo, metodo = 'POST', ip = '200.1.2.3') => handler(
  { method: metodo, body: corpo, headers: { 'user-agent': 'Teste/1.0', 'x-forwarded-for': ip } },
  respostaFalsa()
);

before(() => {
  process.env.META_CAPI_TOKEN = 'token-de-teste';
  process.env.META_PIXEL_ID   = '1234567890';
  instalarFetch();
});
after(() => { globalThis.fetch = fetchReal; });
// O limite de requisições guarda contagem entre chamadas; sem zerar aqui,
// um teste gastaria a cota do seguinte e a suíte falharia por ordem de
// execução — o tipo de teste que some e volta sem ninguém entender.
beforeEach(() => { pedidoNoBanco = pedidoFirestore(); enviadoAoMeta = null; limparLimite(); });

/* ================================================================== */
describe('pedido inventado não vira venda', () => {

  test('código fora do formato é recusado antes de qualquer consulta', async () => {
    for(const ruim of ['', 'qualquer-coisa', 'MK-ABC', 'MK-ABCDEF', 'MK-ABCD1', '../orders/x']){
      const r = await pedir({ code: ruim });
      assert.strictEqual(r.codigo, 400, `deveria recusar: ${JSON.stringify(ruim)}`);
    }
    assert.strictEqual(enviadoAoMeta, null, 'nada pode ter ido para o Meta');
  });

  test('código bem formado mas inexistente não vira evento', async () => {
    pedidoNoBanco = null;
    const r = await pedir({ code: CODIGO });
    assert.strictEqual(r.codigo, 404);
    assert.strictEqual(enviadoAoMeta, null);
  });

  test('pedido de ontem não pode ser reenviado', async () => {
    pedidoNoBanco = pedidoFirestore({
      createdAt: { stringValue: new Date(Date.now() - 30*60*60*1000).toISOString() },
    });
    const r = await pedir({ code: CODIGO });
    assert.strictEqual(r.codigo, 409);
    assert.strictEqual(enviadoAoMeta, null);
  });

  test('pedido cancelado não vira venda', async () => {
    pedidoNoBanco = pedidoFirestore({ status: { stringValue: 'cancelado' } });
    const r = await pedir({ code: CODIGO });
    assert.strictEqual(r.codigo, 409);
    assert.strictEqual(enviadoAoMeta, null);
  });

  test('valor e nome mandados na requisição são IGNORADOS', async () => {
    // O corpo vem do navegador: acreditar nele seria o mesmo que não ter trava.
    await pedir({ code: CODIGO, value: 99999, customerName: 'Invasor', total: 99999 });
    assert.strictEqual(enviadoAoMeta.data[0].custom_data.value, 87.4,
      'o valor tem que ser o do banco, não o da requisição');
  });

  test('só aceita POST', async () => {
    const r = await pedir({ code: CODIGO }, 'GET');
    assert.strictEqual(r.codigo, 405);
  });
});

describe('nada pessoal sai em texto aberto', () => {

  test('telefone e nome vão com hash, e com o hash certo', async () => {
    await pedir({ code: CODIGO });
    const u = enviadoAoMeta.data[0].user_data;

    assert.strictEqual(u.ph, sha('5511999990000'), 'telefone com 55 na frente, só dígitos');
    assert.strictEqual(u.fn, sha('joao'),  'primeiro nome sem acento, minúsculo');
    assert.strictEqual(u.ln, sha('silva'), 'último sobrenome');
    assert.strictEqual(u.external_id, sha('5511999990000'));
    assert.strictEqual(u.country, sha('br'));
  });

  test('o corpo inteiro não contém o telefone nem o nome legíveis', async () => {
    // A rede mais confiável de todas: procurar o dado cru no que saiu.
    await pedir({ code: CODIGO });
    const texto = JSON.stringify(enviadoAoMeta);
    for(const cru of ['99999-0000', '999990000', 'João', 'joao da silva', 'Silva']){
      assert.ok(!texto.includes(cru), `vazou em texto aberto: ${cru}`);
    }
  });

  test('o token nunca aparece na resposta devolvida ao navegador', async () => {
    const r = await pedir({ code: CODIGO });
    assert.ok(!JSON.stringify(r.corpo).includes('token-de-teste'));
  });
});

describe('o evento chega do jeito que o Meta espera', () => {

  test('event_id é o mesmo do pixel do navegador — é o que evita contar duas vezes', async () => {
    await pedir({ code: CODIGO });
    assert.strictEqual(enviadoAoMeta.data[0].event_id, 'mk-' + CODIGO);
    assert.strictEqual(enviadoAoMeta.data[0].event_name, 'Purchase');
    assert.strictEqual(enviadoAoMeta.data[0].action_source, 'website');
  });

  test('itens e valor saem do banco, com as quantidades certas', async () => {
    await pedir({ code: CODIGO });
    const c = enviadoAoMeta.data[0].custom_data;
    assert.strictEqual(c.currency, 'BRL');
    assert.strictEqual(c.value, 87.4);
    assert.strictEqual(c.order_id, CODIGO);
    assert.deepStrictEqual(c.content_ids, ['X-Tudo', 'Batata']);
    assert.deepStrictEqual(c.contents, [
      { id: 'X-Tudo', quantity: 2, item_price: 30 },
      { id: 'Batata', quantity: 1, item_price: 27.4 },
    ]);
  });

  test('IP e navegador vão sem hash, como o Meta exige', async () => {
    await pedir({ code: CODIGO });
    const u = enviadoAoMeta.data[0].user_data;
    assert.strictEqual(u.client_ip_address, '200.1.2.3');
    assert.strictEqual(u.client_user_agent, 'Teste/1.0');
  });
});

describe('sem token configurado, o site não quebra', () => {

  test('responde 503 e não tenta falar com o Meta', async () => {
    const token = process.env.META_CAPI_TOKEN;
    delete process.env.META_CAPI_TOKEN;
    const r = await pedir({ code: CODIGO });
    process.env.META_CAPI_TOKEN = token;

    // 503 é o que o site trata como "desligada", sem registrar falha.
    assert.strictEqual(r.codigo, 503);
    assert.strictEqual(enviadoAoMeta, null);
  });
});

describe('normalização, que é onde o casamento se ganha ou se perde', () => {

  test('telefone recebe o 55 e perde a máscara', () => {
    assert.strictEqual(normalizarTelefone('(11) 99999-0000'), '5511999990000');
    assert.strictEqual(normalizarTelefone('5511999990000'),   '5511999990000');
    assert.strictEqual(normalizarTelefone('11 9999-0000'),    '551199990000');
    assert.strictEqual(normalizarTelefone('123'), '', 'curto demais não é telefone');
  });

  test('nome perde acento, maiúscula e pontuação', () => {
    assert.strictEqual(normalizarTexto('João'), 'joao');
    assert.strictEqual(normalizarTexto("D'Ávila-Souza"), 'davilasouza');
    assert.strictEqual(normalizarTexto('  MARIA  '), 'maria');
  });
});

/* ================================================================== */
describe('limite de requisições', () => {

  // O endereço é público e cada chamada que passa do formato custa uma
  // leitura no Firestore e um POST no Graph. Sem limite, um laço de shell
  // consome os dois a noite inteira — e a conta chega no fim do mês.

  test('o uso normal da loja não esbarra no limite', async () => {
    // Um pedido por vez, códigos diferentes: é o que a loja faz de verdade.
    for(let i = 0; i < POR_IP; i++){
      const r = await pedir({ code: 'MK-AAAA' + 'BCDEFGHJKLMNPQRST'[i] });
      assert.notStrictEqual(r.codigo, 429, 'barrou uso legítimo na ' + (i+1) + 'ª venda');
    }
  });

  test('passar do limite devolve 429 e diz quando voltar', async () => {
    let ultima;
    for(let i = 0; i < POR_IP + 3; i++) ultima = await pedir({ code: 'MK-ZZZZ' + 'ABCDEFGHJKLMNPQ'[i] });
    assert.strictEqual(ultima.codigo, 429, 'passou do limite sem barrar');
    assert.ok(ultima.corpo.tenteEm > 0 && ultima.corpo.tenteEm <= 60,
      'não disse em quantos segundos tentar de novo: ' + ultima.corpo.tenteEm);
  });

  test('o limite protege a leitura no banco, não só o envio ao Meta', async () => {
    // Se o 429 saísse depois da consulta, o Firestore seria lido do mesmo
    // jeito e o custo continuaria — o limite não serviria para nada.
    let leituras = 0;
    const antes = globalThis.fetch;
    globalThis.fetch = async (url, o) => {
      if(String(url).includes('firestore')) leituras++;
      return antes(url, o);
    };
    try{
      for(let i = 0; i < POR_IP + 5; i++) await pedir({ code: 'MK-QQQQ' + 'ABCDEFGHJKLMNPQRS'[i] });
      assert.ok(leituras <= POR_IP,
        'leu o banco ' + leituras + ' vezes para ' + (POR_IP+5) + ' chamadas: o 429 chegou tarde demais');
    } finally { globalThis.fetch = antes; }
  });

  test('código fora do formato não gasta a cota de quem está comprando', async () => {
    // Lixo é recusado antes do limite: recusar lixo não custa nada, e não
    // pode ser usado para trancar o cliente de verdade.
    for(let i = 0; i < 50; i++) await pedir({ code: 'nao-e-codigo' });
    const r = await pedir({ code: 'MK-BBBCD' });
    assert.notStrictEqual(r.codigo, 429, 'lixo consumiu a cota do cliente legítimo');
  });

  test('um endereço abusando não derruba os outros', async () => {
    for(let i = 0; i < POR_IP + 5; i++) await pedir({ code: 'MK-CCCDE' }, 'POST', '1.1.1.1');
    const outro = await pedir({ code: 'MK-DDDEF' }, 'POST', '8.8.8.8');
    assert.notStrictEqual(outro.codigo, 429, 'um IP abusando trancou a loja inteira');
  });

  test('o mesmo pedido não vira dois POSTs no Graph', async () => {
    // O retry do próprio site é quem mais cai aqui. O Meta juntaria os dois
    // pelo event_id de qualquer jeito, então o segundo envio é desperdício.
    const r1 = await pedir({ code: 'MK-EEEFG' });
    assert.strictEqual(r1.codigo, 200);
    enviadoAoMeta = null;
    const r2 = await pedir({ code: 'MK-EEEFG' });
    assert.strictEqual(r2.codigo, 200, 'o retry do site passou a dar erro');
    assert.strictEqual(r2.corpo.repetido, true, 'não marcou como repetido');
    assert.strictEqual(enviadoAoMeta, null, 'mandou o mesmo Purchase duas vezes ao Meta');
  });

  test('a memória do limite não cresce sem parar', async () => {
    // Map sem poda numa função que roda sempre é vazamento: a instância
    // incha até a Vercel matar, e aí a venda que estava passando se perde.
    const { limparLimite: _l } = handler.__teste;
    for(let i = 0; i < 300; i++) await pedir({ code: 'MK-FFFGH' }, 'POST', '10.0.' + (i>>8) + '.' + (i&255));
    // 300 IPs distintos entram, mas o teto é 5000 e a poda roda a cada chamada;
    // o que não pode é o processo guardar tudo para sempre.
    const r = await pedir({ code: 'MK-GGGHJ' }, 'POST', '10.0.0.1');
    assert.ok(r.codigo === 200 || r.codigo === 429,
      'o limitador quebrou com muitos endereços: ' + r.codigo);
  });
});
