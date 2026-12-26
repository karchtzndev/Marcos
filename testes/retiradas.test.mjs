/**
 * Tirar ingrediente do lanche.
 *
 * Substituiu o ponto da carne. O que não pode acontecer, e nada disso
 * aparece olhando a tela: a retirada sumir entre o site e a comanda (a
 * chapa monta errado), dois lanches com escolhas diferentes virarem uma
 * linha só, ou um pedido antigo parar de abrir.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const SITE   = readFileSync('index.html', 'utf8');
const PAINEL = readFileSync('gerencial/index.html', 'utf8');

const pega = (fonte, nome) => {
  const m = fonte.match(new RegExp('function ' + nome + '\\([\\s\\S]*?\\n  \\}'));
  assert.ok(m, nome + ' sumiu');
  return m[0];
};

describe('o ponto da carne saiu do sistema', () => {
  test('não sobrou no site do cliente', () => {
    assert.ok(!/PONTO_PADRAO|pedePonto|trocarPonto|const PONTOS/.test(SITE),
      'sobrou código do ponto no site');
    // Procura só no que o cliente vê. A primeira versão deste teste casava
    // com o meu próprio comentário explicando por que o ponto saiu.
    const semComentarios = SITE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/ponto da carne/i.test(semComentarios),
      'sobrou menção ao ponto da carne no que aparece na tela');
  });

  test('saiu do exemplo das Observações', () => {
    // Era o único lugar que ainda ensinava o cliente a pedir ponto.
    const m = SITE.match(/id="ckNotes" placeholder="([^"]*)"/);
    assert.ok(m, 'o campo de observações sumiu');
    assert.ok(!/ponto/i.test(m[1]), 'o exemplo ainda cita ponto: ' + m[1]);
  });
});

describe('a lista de ingredientes', () => {
  const fn = pega(SITE, 'ingredientesDe');

  const rodar = (produto) => new Function('INGREDIENTES_PADRAO',
    'return (' + fn.replace('function ingredientesDe', 'function') + ')'
  )(JSON.parse(JSON.stringify(PADRAO)))(produto);

  // lê a tabela embutida no site, em vez de repetir ela aqui
  const PADRAO = (() => {
    const bloco = SITE.match(/const INGREDIENTES_PADRAO = \{[\s\S]*?\n  \};/)[0];
    const obj = {};
    // Aspas duplas também: a chave "chef's burguer" tem apóstrofo no meio.
    for(const m of bloco.matchAll(/['"]([^'"]+)['"]:\s*\[([^\]]*)\]/g)){
      obj[m[1]] = m[2].split(',').map(x => x.trim().replace(/^'|'$/g, '')).filter(Boolean);
    }
    return obj;
  })();

  test('veio da lista que a loja passou, não da descrição', () => {
    assert.ok(!/desc/.test(fn), 'voltou a derivar da descrição em texto');
    assert.strictEqual(PADRAO['prime chicken'].includes('ovo'), false,
      'o "ovo" falso do provolone voltou');
    assert.deepStrictEqual(PADRAO['classic burguer'], ['cheddar']);
    assert.strictEqual(Object.keys(PADRAO).length, 10, 'esperava os 10 lanches');
  });

  test('produto sem lista não mostra botão nenhum', () => {
    assert.deepStrictEqual(rodar({name: 'Coca-Cola Lata', cat: 'bebidas'}), []);
    assert.deepStrictEqual(rodar(null), []);
  });

  test('a lista salva no painel manda sobre a padrão', () => {
    assert.deepStrictEqual(rodar({name: 'Classic Burguer', ingredientes: ['cheddar','bacon']}),
                           ['cheddar','bacon']);
  });

  test('lista apagada de propósito deixa o lanche sem botões', () => {
    // Quem esvaziar a lista no painel quer o lanche sem botão — não quer
    // que a padrão volte por baixo.
    assert.deepStrictEqual(rodar({name: 'Classic Burguer', ingredientes: []}), []);
  });
});

describe('dois lanches iguais com escolhas diferentes', () => {
  // O ';' do fim da declaração entrava dentro dos parênteses e quebrava a
  // função — o conjunto inteiro estourava antes de rodar e mesmo assim o
  // resumo dizia "10 passando". Teste que não roda é pior que teste que falta.
  const fonteChave = (SITE.match(/const chaveItem = \([\s\S]*?\);\n/) || [''])[0]
    .replace('const chaveItem =', '').trim().replace(/;$/, '');
  const chave = new Function('return (' + fonteChave + ')')();

  test('o teste conseguiu extrair a função', () => {
    assert.ok(fonteChave.includes('=>'), 'não achei chaveItem no site');
    assert.strictEqual(typeof chave, 'function');
  });

  test('ficam em linhas separadas', () => {
    assert.notStrictEqual(chave('p1', '', ['cebola']), chave('p1', '', []));
  });

  test('a mesma escolha em ordem diferente é a MESMA linha', () => {
    // Senão "sem cebola, sem picles" e "sem picles, sem cebola" viravam
    // duas linhas e a cozinha montava dois lanches iguais.
    assert.strictEqual(chave('p1', '', ['cebola','picles']),
                       chave('p1', '', ['picles','cebola']));
  });

  test('sem retirada nenhuma continua juntando', () => {
    assert.strictEqual(chave('p1', '', []), chave('p1', '', undefined));
  });
});

describe('a retirada chega até a chapa', () => {
  const fn = pega(PAINEL, 'textoRetiradas');
  const rodar = new Function('return (' + fn.replace('function textoRetiradas', 'function') + ')')();

  test('sai em destaque, como a cozinha lê de longe', () => {
    assert.strictEqual(rodar({retirar: ['cebola']}), 'SEM CEBOLA');
    assert.strictEqual(rodar({retirar: ['cebola','picles']}), 'SEM CEBOLA, SEM PICLES');
  });

  test('pedido sem retirada não polui a comanda', () => {
    assert.strictEqual(rodar({retirar: []}), '');
    assert.strictEqual(rodar({}), '');
    assert.strictEqual(rodar(null), '');
  });

  test('pedido ANTIGO, com ponto gravado, continua imprimindo', () => {
    // Eles já estão no banco. Sumir com o ponto de um pedido que está na
    // cozinha agora seria trocar o lanche de alguém.
    assert.strictEqual(rodar({ponto: 'Mal passado'}), 'MAL PASSADO');
  });

  test('a comanda e a cozinha usam esse mesmo texto', () => {
    // Três telas montando o texto à mão foi como o ponto acabou escrito de
    // um jeito na comanda e de outro na cozinha.
    const usos = (PAINEL.match(/textoRetiradas\(/g) || []).length;
    assert.ok(usos >= 4, 'esperava a função usada na lista, comanda e cozinha; achei ' + usos);
    assert.ok(!/p\.ponto\.toUpperCase/.test(PAINEL), 'sobrou o ponto montado à mão');
  });
});

describe('site e painel não podem divergir', () => {
  const tabela = (fonte, arquivo) => {
    const bloco = fonte.match(/const INGREDIENTES_PADRAO = \{[\s\S]*?\n  \};/);
    assert.ok(bloco, 'INGREDIENTES_PADRAO sumiu de ' + arquivo);
    const obj = {};
    for(const m of bloco[0].matchAll(/['"]([^'"]+)['"]:\s*\[([^\]]*)\]/g)){
      obj[m[1]] = m[2].split(',').map(x => x.trim().replace(/^'|'$/g, '')).filter(Boolean);
    }
    return obj;
  };

  test('as duas listas de ingredientes são idênticas', () => {
    // Divergir aqui é silencioso: o balcão ofereceria tirar uma coisa que o
    // site não oferece para o mesmo lanche, e ninguém compara dois arquivos
    // de 130 KB a olho.
    assert.deepStrictEqual(tabela(PAINEL, 'painel'), tabela(SITE, 'site'));
  });

  test('o painel define o que usa', () => {
    // Já aconteceu de uma tela usar função que só existia no outro arquivo:
    // JavaScript válido, que só quebra na loja.
    assert.match(PAINEL, /function ingredientesDe\(p\)\{/,
      'o painel usa ingredientesDe sem definir');
  });
});

describe('uma comanda por pedido', () => {
  const fn = PAINEL.match(/function printComanda\(code, origem\)\{[\s\S]*?\n    const area/)[0];

  test('a impressão automática não repete o mesmo pedido', () => {
    // Ela dispara de três lugares que não sabem um do outro. Dois caminhos
    // coincidindo mandavam a mesma comanda duas vezes e a cozinha montava o
    // lanche duas vezes.
    assert.match(fn, /if\(automatico && jaImpressos\.has\(code\)\) return;/,
      'voltou a poder imprimir o mesmo pedido duas vezes sozinho');
  });

  test('todas as chamadas automáticas se identificam como automáticas', () => {
    const autos = (PAINEL.match(/printComanda\([^)]*'auto'\)/g) || []).length;
    assert.ok(autos >= 2, 'alguma impressão automática não se identificou: ' + autos);
  });

  test('o botão continua reimprimindo, e a segunda via sai marcada', () => {
    assert.match(PAINEL, /\$\{reimpressao \? '<div class="p-num">2ª VIA<\/div>' : ''\}/,
      'a segunda via não sai marcada — não dá para distinguir de pedido novo');
  });
});
