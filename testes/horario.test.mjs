/**
 * A loja está aberta agora?
 *
 * Pelo horário cadastrado, no fuso da loja. O caso que quebra implementação
 * ingênua é o expediente que passa da meia-noite: às 00h30 de domingo a loja
 * está aberta pelo expediente de SÁBADO. Comparar só com o dia de hoje diria
 * "fechada" com a chapa ligada e o cliente na porta.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const SITE = readFileSync('index.html', 'utf8');

const pega = (nome) => {
  const m = SITE.match(new RegExp('function ' + nome + '\\([\\s\\S]*?\\n  \\}'));
  assert.ok(m, nome + ' sumiu');
  return m[0].replace('function ' + nome, 'function');
};

// Monta statusDoHorario com um relógio controlado, em vez de esperar
// a hora real passar.
function montar(agora){
  const corpo =
    'const FUSO_LOJA = "America/Sao_Paulo";' +
    'const DIAS_CURTOS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];' +
    'const HORARIO_PADRAO = ' + SITE.match(/const HORARIO_PADRAO = \{[\s\S]*?\};/)[0].replace('const HORARIO_PADRAO = ','') +
    'const emMinutos = ' + pega('emMinutos') + ';' +
    'const agoraNaLoja = () => AGORA;' +
    'const diaDe = ' + pega('diaDe') + ';' +
    'return ' + pega('statusDoHorario') + ';';
  return new Function('AGORA', corpo)(agora);
}

const h = (hora, min) => hora * 60 + min;
// qua/qui/sex/sab/dom abertas 19h–23h; seg e ter fechadas (o padrão da loja)
const PADRAO = null;

describe('dentro e fora do expediente', () => {
  test('quarta às 20h: aberta', () => {
    assert.strictEqual(montar({minutos: h(20,0), dia: 3})(PADRAO).aberta, true);
  });
  test('quarta às 18h59: fechada, e diz que abre às 19:00', () => {
    const r = montar({minutos: h(18,59), dia: 3})(PADRAO);
    assert.strictEqual(r.aberta, false);
    assert.strictEqual(r.abre, '19:00');
  });
  test('quarta às 23h01: fechada', () => {
    assert.strictEqual(montar({minutos: h(23,1), dia: 3})(PADRAO).aberta, false);
  });
  test('segunda, dia fechado: avisa o próximo dia que abre', () => {
    const r = montar({minutos: h(20,0), dia: 1})(PADRAO);
    assert.strictEqual(r.aberta, false);
    assert.strictEqual(r.abre, '19:00');
  });
});

describe('expediente que passa da meia-noite', () => {
  // Sexta e sábado até 01:00 — o caso real de hamburgueria.
  const noite = {
    0:{aberto:false}, 1:{aberto:false}, 2:{aberto:false}, 3:{aberto:false}, 4:{aberto:false},
    5:{aberto:true, abre:'19:00', fecha:'01:00'},
    6:{aberto:true, abre:'19:00', fecha:'01:00'}
  };

  test('sexta às 23h: aberta', () => {
    assert.strictEqual(montar({minutos: h(23,0), dia: 5})(noite).aberta, true);
  });
  test('sábado às 00h30 ainda é o expediente de SEXTA: aberta', () => {
    // Este é o caso que some numa implementação ingênua.
    assert.strictEqual(montar({minutos: h(0,30), dia: 6})(noite).aberta, true);
  });
  test('sábado às 01h00 em ponto: já fechou', () => {
    assert.strictEqual(montar({minutos: h(1,0), dia: 6})(noite).aberta, false);
  });
  test('domingo às 00h30 é o expediente de SÁBADO: aberta', () => {
    assert.strictEqual(montar({minutos: h(0,30), dia: 0})(noite).aberta, true);
  });
  test('domingo às 02h: fechada, e a próxima é sexta', () => {
    const r = montar({minutos: h(2,0), dia: 0})(noite);
    assert.strictEqual(r.aberta, false);
    assert.strictEqual(r.abre, '19:00');
  });
  test('segunda às 20h: fechada, não herda a madrugada de domingo', () => {
    assert.strictEqual(montar({minutos: h(20,0), dia: 1})(noite).aberta, false);
  });
});

describe('horário mal preenchido não trava a loja', () => {
  test('dia aberto sem hora não derruba a conta', () => {
    const ruim = {3:{aberto:true, abre:'', fecha:''}};
    assert.doesNotThrow(() => montar({minutos: h(20,0), dia: 3})(ruim));
  });
  test('loja sem nenhum dia aberto responde fechada, sem próxima', () => {
    const r = montar({minutos: h(20,0), dia: 3})({});
    assert.strictEqual(r.aberta, false);
    assert.strictEqual(r.abre, null);
  });
});

describe('as duas travas da loja', () => {
  const corpo = SITE.match(/function applyStoreStatus\(\)\{[\s\S]*?\n  \}/)[0];

  test('o interruptor do painel fecha, mas não abre fora de hora', () => {
    assert.match(corpo, /porHorario\.aberta && storeIsOpen !== false/,
      'as duas travas precisam deixar passar');
  });
  test('o Confirmar pedido também é bloqueado', () => {
    // Quem já estava com o fechamento aberto quando deu a hora não pode
    // conseguir confirmar.
    assert.match(corpo, /confirmOrderBtn/, 'só o botão de ir ao fechamento era travado');
  });
  test('o aviso diz a que horas voltamos', () => {
    assert.match(corpo, /Estamos fechados, abrimos às/);
  });
  test('a loja fecha sozinha com a página aberta', () => {
    assert.match(SITE, /setInterval\(\(\) => \{ try\{ applyStoreStatus\(\); \}catch\(e\)\{\} \}, 60 \* 1000\)/,
      'sem reavaliar, quem abriu às 22h55 pedia às 23h30');
  });
});

describe('forma de pagamento', () => {
  test('Dinheiro não vem mais pré-marcado', () => {
    const sel = SITE.match(/<select id="ckPayment">[\s\S]*?<\/select>/)[0];
    assert.match(sel, /<option value="" selected disabled>/,
      'voltou a marcar uma forma de pagamento sozinho');
    assert.ok(!/value="dinheiro"[^>]*selected/.test(sel), 'Dinheiro voltou a vir marcado');
  });
  test('e é obrigatório escolher', () => {
    assert.match(SITE, /if\(!payment\)\{ errEl\.textContent = "Escolha como vai pagar\."/,
      'sem a trava, o pedido entraria sem forma de pagamento');
  });
});
