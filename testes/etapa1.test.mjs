/**
 * Etapa 1 — falhas que atrapalham a operação.
 *
 * Só o que ainda estava errado depois de ler o código: numeração, fuso,
 * toque duplo e a regra do fechamento de caixa. O que já estava certo
 * (status com .update, baixa de estoque em transação, troca de usuário)
 * não foi refeito, e não é testado aqui de novo.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const SITE   = readFileSync('index.html', 'utf8');
const PAINEL = readFileSync('gerencial/index.html', 'utf8');
const REGRAS = readFileSync('firestore.rules', 'utf8');

/* ---------------- 5. O DIA DA LOJA ---------------- */
describe('o dia vira à meia-noite de São Paulo, não do aparelho', () => {

  const src = (PAINEL.match(/function localDateStr\(d\)\{[\s\S]*?\n  \}/) || [''])[0];
  // A função usa FUSO_LOJA e _fmtDia, que vivem no escopo do app. Sem eles
  // ela lança ReferenceError, cai no plano B e passa a medir a hora do
  // aparelho — o teste mediria o contrário do que quer provar. Por isso o
  // escopo é recriado aqui, com cache novo a cada chamada.
  const dia = (quando, fusoDoAparelho) => {
    const antes = process.env.TZ;
    if(fusoDoAparelho) process.env.TZ = fusoDoAparelho;
    try{
      const fn = new Function('FUSO_LOJA',
        'let _fmtDia = null; return (' + src.replace('function localDateStr', 'function') + ')'
      )('America/Sao_Paulo');
      return fn(quando);
    } finally { process.env.TZ = antes; }
  };

  test('o teste realmente roda a função, não o plano B', () => {
    // Guarda contra o erro que este teste já cometeu uma vez.
    let caiuNoPlanoB = false;
    const fn = new Function('FUSO_LOJA',
      'let _fmtDia = null; return (' + src.replace('function localDateStr', 'function') + ')'
    )('America/Sao_Paulo');
    const antes = Intl.DateTimeFormat;
    try{
      fn(new Date());
    }catch(e){ caiuNoPlanoB = true; }
    assert.ok(!caiuNoPlanoB, 'a função lançou erro no teste e o resultado não valeria nada');
  });

  test('achei a função nos dois aplicativos, iguais', () => {
    const noSite = (SITE.match(/function localDateStr\(d\)\{[\s\S]*?\n  \}/) || [''])[0];
    assert.ok(src.length > 200, 'localDateStr sumiu do painel');
    assert.strictEqual(noSite.replace(/\s+/g,' '), src.replace(/\s+/g,' '),
      'site e painel voltaram a calcular o dia de formas diferentes');
  });

  test('pedido às 21h30 continua no mesmo dia', () => {
    // 21h30 em São Paulo = 00h30 UTC do dia seguinte. Era aqui que o dia
    // virava sozinho e o contador zerava no meio do movimento.
    assert.strictEqual(dia(new Date('2026-12-27T00:30:00Z')), '2026-12-26');
  });

  test('vira o dia só depois da meia-noite de São Paulo', () => {
    assert.strictEqual(dia(new Date('2026-12-27T02:59:00Z')), '2026-12-26');
    assert.strictEqual(dia(new Date('2026-12-27T03:01:00Z')), '2026-12-27');
  });

  test('aparelho com fuso errado concorda com a loja', () => {
    // Um tablet configurado em Lisboa dava outro dia e zerava o contador
    // antes dos outros — dois pedidos com o mesmo número na cozinha.
    const emLisboa = dia(new Date('2026-12-27T00:30:00Z'), 'Europe/Lisbon');
    assert.strictEqual(emLisboa, '2026-12-26',
      'o fuso do aparelho voltou a mandar no dia da loja');
  });
});

/* ---------------- 4. NUMERAÇÃO ---------------- */
describe('o número do pedido sai de um contador só', () => {

  test('o painel não numera mais contando a lista local', () => {
    assert.ok(!/orders\.filter\([^)]*\)\s*;?\s*\n?\s*return todays\.length \+ 1/.test(PAINEL)
              && !/return todays\.length \+ 1;/.test(PAINEL.split('catch')[0]),
      'voltou a numerar pelo que esta aba carregou');
  });

  test('existe um único dono da numeração, e ele usa transação', () => {
    const m = PAINEL.match(/async function proximoNumeroDoDia\(\)\{[\s\S]*?\n  \}/);
    assert.ok(m, 'proximoNumeroDoDia sumiu');
    assert.match(m[0], /runTransaction/, 'a numeração deixou de ser atômica');
    assert.match(m[0], /counters'\)\.doc\('daily'\)|collection\('counters'\)/,
      'não está mais no contador do servidor');
  });

  test('os dois lançamentos do painel pedem o número ao servidor', () => {
    const usos = (PAINEL.match(/await proximoNumeroDoDia\(\)/g) || []).length;
    assert.strictEqual(usos, 2, 'esperava balcão e checkout usando o contador, achei ' + usos);
    assert.ok(!/nextManualNumber|nextDailyNumber/.test(PAINEL),
      'sobrou um segundo caminho de numeração');
  });

  test('o site usa o mesmo contador', () => {
    const m = SITE.match(/async function generateDailyNumber\(\)\{[\s\S]*?\n  \}/);
    assert.ok(m, 'generateDailyNumber sumiu do site');
    assert.match(m[0], /runTransaction/, 'o site deixou de usar transação');
    assert.match(m[0], /counters/, 'o site numera fora do contador comum');
  });
});

/* ---------------- 3. TOQUE DUPLO ---------------- */
describe('toque duplo não grava duas vezes', () => {

  test('a trava de status é por pedido, não por botão', () => {
    // O mesmo pedido tem botão em várias listas ao mesmo tempo; travar só o
    // botão clicado deixava tocar "Pronto" numa lista e "Entregue" na outra.
    assert.match(PAINEL, /const statusEmAndamento = new Set\(\)/,
      'sumiu a trava de status');
    const m = PAINEL.match(/async function setOrderStatus\(code, status\)\{[\s\S]*?\n  \}/);
    assert.ok(m, 'setOrderStatus sumiu');
    assert.match(m[0], /statusEmAndamento\.has\(code\)/, 'a trava não é consultada');
    assert.match(m[0], /\[data-setstatus="' \+ code \+ '"\]/,
      'não desativa os botões daquele pedido');
  });

  test('erro reativa os botões e avisa', () => {
    const m = PAINEL.match(/async function setOrderStatus\(code, status\)\{[\s\S]*?\n  \}/)[0];
    assert.match(m, /finally\{/, 'sem finally o pedido trava até recarregar a página');
    assert.match(m, /b\.disabled = false/, 'não reativa os botões');
    assert.match(m, /showToast\(/, 'falha silenciosa: o erro não aparece para ninguém');
  });

  test('o Confirmar pedido do site trava e se recupera', () => {
    const bloco = SITE.slice(SITE.indexOf("getElementById('confirmOrderBtn').addEventListener"));
    const trecho = bloco.slice(0, 6000);
    assert.match(trecho, /btn\.disabled = true/, 'o site deixou de travar o botão');
    assert.match(trecho, /btn\.disabled = false/, 'não reativa depois do erro');
  });

  test('o Confirmar pedido do painel trava e se recupera', () => {
    assert.match(PAINEL, /if\(btnConf\.disabled\) return;/,
      'o checkout do painel aceita dois toques — dois números e dois pedidos');
    assert.match(PAINEL, /btnConf\.disabled = false/, 'não reativa o botão do painel');
  });
});

/* ---------------- 6. FECHAMENTO DE CAIXA ---------------- */
describe('fechar o caixa exige permissão no banco, não só na tela', () => {

  test('a regra pede a mesma permissão que o botão', () => {
    const bloco = (REGRAS.match(/match \/closings\/\{doc\} \{[\s\S]*?\n    \}/) || [''])[0];
    assert.ok(bloco, 'o bloco closings sumiu das regras');
    assert.ok(!/allow create: if ehEquipe\(\);/.test(bloco),
      'qualquer conta ativa voltou a poder gravar fechamento');
    assert.match(bloco, /allow create: if temPermissao\('caixa'\) \|\| temPermissao\('financeiro'\)/,
      'a permissão de fechamento não bate com a do botão');
  });

  test('o banco não ficou aberto em lugar nenhum', () => {
    assert.ok(!/allow (read|write|create|update|delete)[^;]*: if true;[^\n]*\n(?![^\n]*\/\/)/.test(
      REGRAS.replace(/allow get: if true;/g, '').replace(/allow read: if true;/g, '')),
      'apareceu uma regra totalmente aberta');
    assert.match(REGRAS, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/,
      'sumiu o bloqueio geral do fim das regras');
  });
});
