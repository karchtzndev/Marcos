/**
 * A tela da cozinha.
 *
 * Quem lê esta tela está a dois metros dela, de mão suja, com pressa. O que
 * não pode acontecer: carne faltar na conta da chapa, pedido sumir de um
 * filtro, ou o cartão nunca ficar vermelho.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const PAINEL = readFileSync('gerencial/index.html', 'utf8');

const corpo = (nome) => {
  const m = PAINEL.match(new RegExp('function ' + nome + '\\([\\s\\S]*?\\n  \\}'));
  assert.ok(m, nome + ' sumiu');
  return m[0].replace('function ' + nome, 'function');
};

// Cardápio de mentira, com as carnes que o painel agora deixa editar.
const PRODUTOS = [
  {name:'Classic Burguer', cat:'burguers', carneTipo:'bovina', carneQtd:1},
  {name:'Big Chef',        cat:'burguers', carneTipo:'bovina', carneQtd:1},
  {name:'Prime Chicken',   cat:'burguers', carneTipo:'frango', carneQtd:1},
  {name:'Duplo',           cat:'burguers', carneTipo:'bovina', carneQtd:2},
  {name:'Carne extra',     cat:'adicionais', carneTipo:'bovina', carneQtd:1},
  {name:'Cheddar extra',   cat:'adicionais', carneTipo:'', carneQtd:0},
  {name:'Porção de Batata',cat:'entradas'},
  {name:'Refrigerante',    cat:'bebidas'},
];

const monta = (nome, extra = '') => new Function('products', extra +
  'const estacaoDoItem = ' + corpo('estacaoDoItem') + ';' +
  'return ' + corpo(nome) + ';')(PRODUTOS);

describe('em que estação cada item é feito', () => {
  const est = monta('estacaoDoItem');
  test('lanche vai para a chapa', () => {
    assert.strictEqual(est({name:'Classic Burguer'}), 'chapa');
  });
  test('o adicional de carne TAMBÉM é chapa', () => {
    // Ele ocupa a chapa igual. Esquecer dele é o que faz faltar carne no
    // meio do movimento.
    assert.strictEqual(est({name:'Carne extra'}), 'chapa');
  });
  test('adicional sem carne não é chapa', () => {
    assert.strictEqual(est({name:'Cheddar extra'}), 'montagem');
  });
  test('porção vai para a fritadeira, bebida para a montagem', () => {
    assert.strictEqual(est({name:'Porção de Batata'}), 'fritadeira');
    assert.strictEqual(est({name:'Refrigerante'}), 'montagem');
  });
  test('produto que saiu do cardápio não quebra a tela', () => {
    // Pedido antigo pode citar um produto já excluído.
    assert.strictEqual(est({name:'Burguer Antigo'}), 'chapa');
    assert.strictEqual(est({name:'Coisa Desconhecida'}), 'montagem');
  });
});

describe('a soma da chapa e da fritadeira', () => {
  const resumo = monta('resumoDaEstacao');

  const pedidos = [
    {items:[{name:'Classic Burguer', qty:2}, {name:'Porção de Batata', qty:1}]},
    {items:[{name:'Prime Chicken', qty:1}, {name:'Carne extra', qty:1, forItem:'Prime Chicken'}]},
    {items:[{name:'Duplo', qty:1}, {name:'Refrigerante', qty:3}]},
  ];

  test('conta as carnes, não os lanches', () => {
    // 2 Classic (2) + 1 Duplo (2 carnes) + 1 Carne extra = 5 bovinas; 1 frango
    const linhas = resumo(pedidos, 'chapa');
    assert.ok(linhas.some(l => /^5 carnes bovina/.test(l)), 'bovinas erradas: ' + linhas.join(' | '));
    assert.ok(linhas.some(l => /^1 carne de frango/.test(l)), 'frango errado: ' + linhas.join(' | '));
  });

  test('o adicional de hambúrguer entra na conta', () => {
    const semExtra = resumo([{items:[{name:'Prime Chicken', qty:1}]}], 'chapa');
    const comExtra = resumo([{items:[{name:'Prime Chicken', qty:1},
                                     {name:'Carne extra', qty:1, forItem:'Prime Chicken'}]}], 'chapa');
    assert.notDeepStrictEqual(semExtra, comExtra,
      'o adicional de carne sumiu da conta da chapa');
  });

  test('a fritadeira soma por produto', () => {
    assert.deepStrictEqual(resumo(pedidos, 'fritadeira'), ['1x Porção de Batata']);
  });

  test('bebida não aparece na chapa nem na fritadeira', () => {
    const tudo = resumo(pedidos, 'chapa').join(' ') + resumo(pedidos, 'fritadeira').join(' ');
    assert.ok(!/Refrigerante/.test(tudo));
  });

  test('fila vazia não inventa linha', () => {
    assert.deepStrictEqual(resumo([], 'chapa'), []);
    assert.deepStrictEqual(resumo([], 'fritadeira'), []);
  });
});

describe('o filtro não some com pedido', () => {
  const itens = new Function('products',
    'const estacaoDoItem = ' + corpo('estacaoDoItem') + ';' +
    'return ' + corpo('itensDaEstacao') + ';')(PRODUTOS);

  const pedido = {items:[{name:'Classic Burguer', qty:1}, {name:'Refrigerante', qty:1}]};

  test('"Tudo" mostra o pedido inteiro', () => {
    assert.strictEqual(itens(pedido, 'tudo').length, 2);
  });
  test('cada estação mostra só o que é dela', () => {
    assert.deepStrictEqual(itens(pedido, 'chapa').map(i => i.name), ['Classic Burguer']);
    assert.deepStrictEqual(itens(pedido, 'montagem').map(i => i.name), ['Refrigerante']);
    assert.deepStrictEqual(itens(pedido, 'fritadeira'), []);
  });
});

describe('tempo, desfazer e prontos', () => {
  test('os limites saem das configurações, com 10 e 20 de padrão', () => {
    assert.match(PAINEL, /const limiteAmarelo = \(\) => Number\(features\.cozinhaAmarelo\) \|\| 10;/);
    assert.match(PAINEL, /const limiteVermelho = \(\) => Number\(features\.cozinhaVermelho\) \|\| 20;/);
    assert.match(PAINEL, /id="lojaCozAmarelo"/, 'o ajuste não aparece nas configurações');
  });

  test('vermelho nunca pode ser menor que amarelo', () => {
    // Senão o cartão ficaria amarelo e nunca vermelho — o atraso grave
    // deixaria de ter cor própria.
    assert.match(PAINEL, /Math\.max\(amarelo \+ 1,/,
      'dá para salvar vermelho menor que amarelo');
  });

  test('a cozinha vê o pedido desde que ele chega', () => {
    // Obrigar alguém a ir na aba Pedidos aceitar um por um é o passo que
    // some no movimento.
    assert.match(PAINEL, /\['recebido','aceito','preparo'\]\.includes\(o\.status\)/,
      'a cozinha voltou a só ver o que já foi aceito');
  });

  test('o desfazer existe e volta pelo caminho normal', () => {
    assert.match(PAINEL, /const SEGUNDOS_DESFAZER = 8;/);
    const fn = corpo('mudarStatusComDesfazer');
    assert.match(fn, /setOrderStatus\(code, para\)/, 'não muda o status');
    assert.match(PAINEL, /setOrderStatus\(alvo\.code, alvo\.de\)/,
      'o desfazer não volta ao status anterior');
  });

  test('a lista do garçom mostra só número e mesa', () => {
    const fn = corpo('renderProntosParaLevar');
    assert.match(fn, /o\.status === 'caminho' && o\.orderType === 'mesa'/);
    assert.ok(!/customerName|phone|address/.test(fn),
      'entrou dado do cliente numa lista que é só para o garçom olhar de passagem');
  });
});

describe('som e tela acesa', () => {
  test('reusa o som que o painel já tinha, sem declarar outro', () => {
    // Uma segunda declaração de audioCtx quebrava o arquivo inteiro.
    assert.strictEqual((PAINEL.match(/let audioCtx = null;/g) || []).length, 1,
      'voltou a existir mais de um contexto de áudio');
  });
  test('avisa quando um pedido fica pronto', () => {
    assert.match(PAINEL, /function apitarPronto\(\)\{/);
    assert.match(PAINEL, /avisarProntoNaCozinha\(\);/, 'o aviso não foi ligado ao watcher');
  });
  test('a primeira carga não dispara um apito por pedido', () => {
    const fn = corpo('avisarProntoNaCozinha');
    assert.match(fn, /primeiraVez/, 'abrir a tela com pedidos prontos apitaria para cada um');
  });
  test('mantém a tela acesa e repede depois de trocar de aba', () => {
    assert.match(PAINEL, /navigator\.wakeLock\.request\('screen'\)/);
    assert.match(PAINEL, /visibilityState === 'visible' && soundEnabled\) manterTelaAcesa/,
      'o bloqueio cai na troca de aba e a tela apaga');
  });
});
