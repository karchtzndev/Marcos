/**
 * O código do pedido é a chave de acesso a ele.
 *
 * A regra do Firestore deixa qualquer um ler /orders/{codigo} sem login —
 * é assim que o cliente acompanha o pedido pelo link, sem ter conta. Então
 * o código É a senha daquele pedido, e o tamanho dele é o que separa o
 * cadastro de clientes de quem quiser varrer a loja inteira.
 *
 * Confirmado contra a loja no ar: /orders/MK-0000 responde NOT_FOUND, não
 * PERMISSION_DENIED — a leitura anônima é mesmo permitida.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const SITE   = readFileSync('index.html', 'utf8');
const PAINEL = readFileSync('gerencial/index.html', 'utf8');
const CAPI   = readFileSync('api/meta-capi.js', 'utf8');

function gerador(fonte, arquivo){
  const m = fonte.match(/function genOrderCode\(\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(m, 'genOrderCode sumiu de ' + arquivo);
  return m[0];
}

// Roda o gerador de verdade, em vez de só olhar o texto.
function rodar(src){
  return new Function('return (' + src.replace(/^function genOrderCode/, 'function') + ')')();
}

describe('o código do pedido', () => {

  const noSite   = gerador(SITE,   'index.html');
  const noPainel = gerador(PAINEL, 'gerencial/index.html');

  test('o site e o painel geram o MESMO formato', () => {
    // Estavam diferentes: o painel já usava 5 caracteres e o site continuava
    // com 4 dígitos. Ninguém percebeu porque cada tela testa a sua.
    assert.strictEqual(
      noSite.replace(/\s+/g, ' '),
      noPainel.replace(/\s+/g, ' '),
      'site e painel voltaram a gerar códigos diferentes');
  });

  test('tem códigos o bastante para não se varrer a loja', () => {
    const fn = rodar(noSite);
    const corpo = fn().slice(3);
    assert.ok(corpo.length >= 5,
      'código curto demais: com 4 dígitos eram 9.000 possibilidades, ' +
      'varridas em minutos — e cada acerto devolve nome, telefone e endereço');
    const alfabeto = new Set();
    for(let i = 0; i < 4000; i++) for(const c of fn().slice(3)) alfabeto.add(c);
    assert.ok(Math.pow(alfabeto.size, corpo.length) > 10e6,
      'menos de 10 milhões de códigos possíveis: ' +
      alfabeto.size + '^' + corpo.length);
  });

  test('não usa I, O, 0 nem 1 — são ditados em voz alta no balcão', () => {
    const fn = rodar(noSite);
    for(let i = 0; i < 2000; i++){
      assert.ok(!/[IO01]/.test(fn().slice(3)),
        'voltou a gerar caractere que se confunde falado');
    }
  });

  test('o código que o site gera é aceito pela Conversions API', () => {
    // Esta é a emenda que faltava: a função do Meta já exigia 5 caracteres,
    // então TODA venda vinda do site era recusada com 400 e a Conversions
    // API nunca contou uma compra. Falha silenciosa — ninguém reclama de um
    // evento que não chegou.
    const m = CAPI.match(/\/\^MK-\[([^\]]+)\]\{(\d+)\}\$\//);
    assert.ok(m, 'a validação do código sumiu de api/meta-capi.js');
    const re = new RegExp('^MK-[' + m[1] + ']{' + m[2] + '}$');
    const fn = rodar(noSite);
    for(let i = 0; i < 2000; i++){
      const c = fn();
      assert.ok(re.test(c), 'a Conversions API recusaria ' + c);
    }
  });

  test('não repete em volume de meses de loja', () => {
    // saveOrder faz doc(code).set(), que sobrescreve sem avisar. Com 9.000
    // códigos, lá pelo pedido 110 já era mais provável haver duas comandas
    // com o mesmo número do que não haver — e a segunda apagava a primeira.
    const fn = rodar(noSite);
    const vistos = new Set();
    for(let i = 0; i < 20000; i++) vistos.add(fn());
    assert.ok(vistos.size > 19980,
      'colidiu ' + (20000 - vistos.size) + ' vez(es) em 20 mil: ' +
      'pedido sobrescrevendo pedido');
  });
});

describe('o que vai parar na internet', () => {

  const IGNORE = readFileSync('.vercelignore', 'utf8');
  const VERCEL = JSON.parse(readFileSync('vercel.json', 'utf8'));

  test('as regras de segurança não são publicadas', () => {
    // Estavam: https://www.markinchefsb.com.br/firestore.rules devolvia os
    // 19 KB inteiros, com os comentários que explicam cada falha já
    // corrigida — um roteiro pronto para procurar a próxima.
    assert.match(IGNORE, /^firestore\.rules$/m,
      'firestore.rules voltou a ser publicado');
  });

  test('a documentação interna e o agente não são publicados', () => {
    assert.match(IGNORE, /^\*\.md$/m, 'os .md voltaram a ser publicados');
    assert.match(IGNORE, /^agente-impressora\/$/m,
      'os arquivos do agente voltaram a ser publicados');
  });

  test('a política de privacidade continua publicada', () => {
    // Ela é obrigatória e é uma página do site, não documentação interna.
    assert.match(IGNORE, /^!privacidade\.html$/m,
      'a privacidade foi varrida junto — a página sairia do ar');
  });

  test('os cabeçalhos de segurança estão no lugar', () => {
    const tudo = VERCEL.headers.find(h => h.source === '/(.*)');
    assert.ok(tudo, 'sumiu o bloco de cabeçalhos que vale para o site todo');
    const nomes = tudo.headers.map(h => h.key);
    for(const obrigatorio of ['X-Content-Type-Options', 'X-Frame-Options',
                              'Referrer-Policy', 'Permissions-Policy']){
      assert.ok(nomes.includes(obrigatorio), 'faltou ' + obrigatorio);
    }
  });

  test('o CSP não é ligado de vez sem alguém olhar antes', () => {
    // CSP errado deixa o site em branco. Enquanto for Report-Only ele
    // registra o que bloquearia sem quebrar nada.
    const tudo = VERCEL.headers.find(h => h.source === '/(.*)');
    const nomes = tudo.headers.map(h => h.key);
    assert.ok(nomes.includes('Content-Security-Policy-Report-Only') ||
              nomes.includes('Content-Security-Policy'),
      'sumiu o CSP');
    const csp = tudo.headers.find(h => h.key.startsWith('Content-Security-Policy'));
    assert.match(csp.value, /connect-src/,
      'sem connect-src o CSP não impede mandar dado para fora');
    assert.match(csp.value, /object-src 'none'/, 'faltou object-src');
  });
});
