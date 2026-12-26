/**
 * A barra de abas recolhida (Etapa 4, item 21).
 *
 * Durante o serviço só quatro telas são usadas. O resto continua existindo —
 * nada foi removido — mas disputava espaço numa barra de 21 botões mais 4 de
 * grupo. O que não pode acontecer: recolher REVELAR uma aba que a função da
 * pessoa não alcança, ou esconder a aba que ela está usando.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const PAINEL = readFileSync('gerencial/index.html', 'utf8');

function fakeBotao(atab, g, opts = {}){
  const cls = new Set(opts.active ? ['admin-tab-btn','active'] : ['admin-tab-btn']);
  return {
    id: opts.id || '',
    dataset: {atab, g, primaria: opts.primaria ? '1' : undefined,
              permitida: opts.permitida === false ? 'nao' : 'sim'},
    style: {display: ''},
    textContent: '',
    classList: {
      contains: c => cls.has(c),
      toggle: (c, on) => { on ? cls.add(c) : cls.delete(c); },
    },
  };
}

function montarCena({expandida, grupoAtivo = 'operacao', botoes}){
  const grupos = {style:{display:''}, offsetParent:{}};
  const btnMais = {textContent:'', id:'btnMais'};
  const doc = {
    querySelectorAll: (sel) => {
      if(sel === '.grupo-btn') return [];
      if(sel === '.admin-tab-btn') return botoes;
      return [];
    },
    querySelector: () => null,
    getElementById: (id) => id === 'gruposNav' ? grupos : (id === 'btnMais' ? btnMais : null),
  };
  const fonte = PAINEL.match(/function aplicarGrupo\(\)\{[\s\S]*?\n  \}/)[0];
  // aplicarGrupo chama atualizarBadgesGrupo e guardar no fim; nada disso é o
  // que este teste mede, então entram como peças de mentira.
  const fn = new Function('document','barraExpandida','grupoAtivo',
    'atualizarBadgesGrupo','guardar',
    'return (' + fonte.replace('function aplicarGrupo', 'function') + ')')(
      doc, expandida, grupoAtivo, () => {}, {salvar: () => {}, ler: () => null});
  fn();
  return {grupos, btnMais};
}

const visiveis = (botoes) => botoes.filter(b => b.style.display !== 'none').map(b => b.dataset.atab);

describe('recolhida', () => {
  const cena = () => [
    fakeBotao('pedidos','operacao',{primaria:true, active:true}),
    fakeBotao('cozinha','operacao',{primaria:true}),
    fakeBotao('mesas','operacao',{primaria:true}),
    fakeBotao('caixa','operacao',{primaria:true}),
    fakeBotao('tv','operacao'),
    fakeBotao('financeiro','gestao'),
    fakeBotao('erros','config'),
  ];

  test('mostra só as quatro do serviço', () => {
    const b = cena();
    montarCena({expandida:false, botoes:b});
    assert.deepStrictEqual(visiveis(b), ['pedidos','cozinha','mesas','caixa']);
  });

  test('a barra de grupos some junto', () => {
    const {grupos, btnMais} = montarCena({expandida:false, botoes:cena()});
    assert.strictEqual(grupos.style.display, 'none');
    assert.strictEqual(btnMais.textContent, '⋯ Mais');
  });

  test('a aba aberta fora das quatro continua visível', () => {
    // Senão a pessoa abriria o Financeiro e o botão sumiria debaixo dela.
    const b = cena();
    b[0].classList.toggle('active', false);
    b[5].classList.toggle('active', true);   // financeiro aberto
    montarCena({expandida:false, botoes:b});
    assert.ok(visiveis(b).includes('financeiro'), 'a aba em uso sumiu da barra');
  });

  test('recolher NUNCA revela aba sem permissão', () => {
    const b = [
      fakeBotao('pedidos','operacao',{primaria:true, active:true}),
      fakeBotao('caixa','operacao',{primaria:true, permitida:false}),
    ];
    montarCena({expandida:false, botoes:b});
    assert.deepStrictEqual(visiveis(b), ['pedidos'],
      'o Caixa apareceu para quem não tem permissão de caixa');
  });
});

describe('expandida', () => {
  const cena = () => [
    fakeBotao('pedidos','operacao',{primaria:true, active:true}),
    fakeBotao('caixa','operacao',{primaria:true}),
    fakeBotao('financeiro','gestao'),
    fakeBotao('erros','config'),
  ];

  test('volta a navegação por grupo que já existia', () => {
    const b = cena();
    const {grupos, btnMais} = montarCena({expandida:true, grupoAtivo:'gestao', botoes:b});
    assert.deepStrictEqual(visiveis(b), ['financeiro']);
    assert.notStrictEqual(grupos.style.display, 'none');
    assert.strictEqual(btnMais.textContent, '✕ Menos');
  });

  test('a permissão continua mandando', () => {
    const b = [fakeBotao('financeiro','gestao',{permitida:false})];
    montarCena({expandida:true, grupoAtivo:'gestao', botoes:b});
    assert.deepStrictEqual(visiveis(b), []);
  });
});

describe('nada foi removido', () => {
  test('as 21 abas continuam na barra', () => {
    const n = (PAINEL.match(/class="admin-tab-btn"[^>]*data-atab=/g) || []).length
            + (PAINEL.match(/class="admin-tab-btn active"[^>]*data-atab=/g) || []).length;
    assert.ok(n >= 20, 'alguma aba desapareceu da barra: ' + n);
  });
  test('o botão Mais não é uma aba', () => {
    assert.ok(!/id="btnMais"[^>]*data-atab/.test(PAINEL),
      'o Mais virou aba e entraria na conta de permissões');
  });
});
