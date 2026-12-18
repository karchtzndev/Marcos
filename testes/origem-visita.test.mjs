/**
 * De onde a visita veio.
 *
 * Leitura de QR code não manda referrer — o celular abre o site do nada.
 * Sem o parâmetro na URL, toda visita vinda do adesivo da parede entrava
 * como "direto", igual a quem digitou o endereço, e não havia como saber
 * se o adesivo valia a parede que ocupa.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const SITE = readFileSync('index.html', 'utf8');

const src = (SITE.match(/function origemDaVisita\(\)\{[\s\S]*?\n  \}/) || [''])[0];

// Roda a função de verdade, com um location e um document de mentira.
function origem({ busca = '', referrer = '' } = {}){
  const fn = new Function('location', 'document', 'URLSearchParams', 'URL',
                          'return (' + src.replace('function origemDaVisita', 'function') + ')')
             (
               { search: busca },
               { referrer },
               URLSearchParams,
               URL
             );
  return fn();
}

describe('origem da visita', () => {

  test('achei a função', () => {
    assert.ok(src.length > 100, 'origemDaVisita sumiu');
  });

  test('é usada nos DOIS lugares que gravam visita', () => {
    // Havia duas gravações quase idênticas. Corrigir só uma deixaria metade
    // das visitas sem origem, e a conta no painel sairia pela metade.
    const usos = (SITE.match(/origem: origemDaVisita\(\)/g) || []).length;
    assert.strictEqual(usos, 2, 'esperava 2 gravações usando a função, achei ' + usos);
    assert.ok(!/origem: document\.referrer/.test(SITE),
      'sobrou uma gravação lendo o referrer direto');
  });

  test('quem chega pelo QR aparece como QR da loja', () => {
    assert.strictEqual(origem({ busca: '?de=qr' }), 'QR da loja');
  });

  test('o QR vence o referrer', () => {
    // Se alguém compartilhar o link do QR, o parâmetro é o que vale.
    assert.strictEqual(origem({ busca: '?de=qr', referrer: 'https://instagram.com/x' }),
                       'QR da loja');
  });

  test('sem parâmetro, continua funcionando como antes', () => {
    assert.strictEqual(origem({ referrer: 'https://www.instagram.com/markin' }),
                       'www.instagram.com');
    assert.strictEqual(origem({}), 'direto');
  });

  test('outro valor de origem passa como veio, para campanhas futuras', () => {
    assert.strictEqual(origem({ busca: '?de=panfleto' }), 'panfleto');
  });

  test('origem gigante é cortada em 100 — a regra do banco recusa mais', () => {
    // hasOnly e o limite de 100 estão em firestore.rules. Passar disso faz
    // o Firestore negar a visita INTEIRA, e o site engole o erro num catch:
    // some a visita, sem aviso nenhum.
    const r = origem({ busca: '?de=' + 'a'.repeat(400) });
    assert.ok(r.length <= 100, 'origem com ' + r.length + ' caracteres: a visita seria negada');
  });

  test('URL quebrada não impede a visita de ser registrada', () => {
    // O trabalho desta função é dizer de onde veio, não derrubar o registro.
    assert.doesNotThrow(() => origem({ referrer: 'isto-nao-e-url' }));
    assert.strictEqual(origem({ referrer: 'isto-nao-e-url' }), 'direto');
  });
});
