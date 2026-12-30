import test from 'node:test';
import assert from 'node:assert/strict';
import { consejos, evaluar } from '../web/motor.js';
import { convertir, unificar, ahoraColombia } from '../web/secop.js';

const p = (titulo, codigo = '', mas = {}) => ({ titulo, descripcion: titulo, codigo, codigos: [], departamento: 'Boyacá', valor: 100, ...mas });
const a = (mas) => ({ areas: [], palabras: [], nivel: 'equilibrado', ...mas });

test('reconoce el área aunque la entidad use un código equivocado', () => {
  assert.ok(evaluar(p('Prestar el servicio de ALIMENTACIÓN ESCOLAR', '42231800'), a({ areas: ['alimentacion'] })));
  assert.equal(evaluar(p('Prestar el servicio de ALIMENTACIÓN ESCOLAR', '42231800'), a({ areas: ['salud'], nivel: 'amplio' })), null);
});
test('una interventoría no aparece como obra', () => {
  const x = p('Interventoría técnica a la construcción del acueducto', '80101600');
  assert.equal(evaluar(x, a({ areas: ['obra'], nivel: 'amplio' })), null);
  assert.ok(evaluar(x, a({ areas: ['interventoria'] })));
});
test('casos reales que antes fallaban', () => {
  assert.ok(evaluar(p('GESTIÓN VIAL INTEGRAL DEL CORREDOR HONDA - VILLETA', '72103300'), a({ areas: ['obra'] })));
  assert.equal(evaluar(p('Transporte terrestre para los servidores públicos'), a({ areas: ['hardware'] })), null);
  assert.ok(evaluar(p('LP-001', '72141000', { descripcion: 'Contrato de obra para el mejoramiento de la malla vial urbana del municipio de Rivera Huila mediante la reposición del pavimento, sujeto a interventoría' }), a({ areas: ['obra'] })));
});
test('compara palabras completas, sin tildes y con plural', () => {
  assert.equal(evaluar(p('Espacios adecuados'), a({ palabras: ['pae'] })), null);
  assert.ok(evaluar(p('Construcción de puentes'), a({ palabras: ['Puénte'] })));
});
test('el motivo conserva las tildes', () => assert.match(evaluar(p('ADECUACIÓN de sede'), a({ areas: ['obra'] })).motivos[0], /“adecuación”/));
test('una palabra genérica no basta, una frase concreta sí', () => {
  const x = p('Suministro de combustible de aviación');
  assert.equal(evaluar(x, a({ palabras: ['suministro', 'sistema'], nivel: 'amplio' })), null);
  assert.ok(evaluar(x, a({ palabras: ['suministro de combustible'] })));
  assert.ok(evaluar(p('Suministro de computadores'), a({ palabras: ['suministro'], areas: ['hardware'] })));
});
test('avisa de contradicciones y palabras genéricas', () => {
  assert.equal(consejos(a({ palabras: ['Interventoría', 'suministro'], excluir: ['interventoría'] })).length, 2);
  assert.match(consejos(a({ areas: ['software'], excluir: ['Software'] }))[0], /propia del área/);
  assert.deepEqual(consejos(a({ areas: ['software'], palabras: ['modelado BIM'], excluir: ['arriendo'] })), []);
});
test('respeta exclusiones, departamento y presupuesto', () => {
  const x = p('Construcción de cubierta');
  assert.ok(evaluar(x, a({ palabras: ['cubierta'] })));
  for (const f of [{ excluir: ['construccion'] }, { departamentos: ['Meta'] }, { valor_min: 101 }, { valor_max: 99 }, { activa: false }]) assert.equal(evaluar(x, a({ palabras: ['cubierta'], ...f })), null);
  assert.ok(evaluar({ ...x, valor: 0 }, a({ palabras: ['cubierta'], valor_min: 101 })));
});
test('el nivel cambia cuánto deja pasar', () => {
  const soloCodigo = p('LP-ODR-005-2026', '72101500');
  assert.equal(evaluar(soloCodigo, a({ areas: ['obra'] })), null);
  assert.ok(evaluar(soloCodigo, a({ areas: ['obra'], nivel: 'amplio' })));
});
test('unifica las fases de un mismo proceso y limpia los datos', () => {
  const fila = (fase, mas) => convertir({ id_del_portafolio: 'B1', nombre_del_procedimiento: `Obra vial (${fase})`, fase, estado_del_procedimiento: 'Publicado', codigo_principal_de_categoria: 'V1.72101500', categorias_adicionales: 'V172141000, No definido', ...mas });
  const [x, ...otros] = unificar([fila('Presentación de oferta', { urlproceso: { url: 'https://community.secop.gov.co/STS/Users/Login/Index' } }), fila('Presentación de observaciones')]);
  assert.equal(otros.length, 0);
  assert.deepEqual([x.fase, x.titulo, x.codigo, x.codigos, x.url], ['ofertas', 'Obra vial', '72101500', ['72141000'], null]);
});
test('la hora de Colombia es UTC-5', () => assert.equal(ahoraColombia(new Date('2026-12-30T03:00:00Z')), '2026-12-29T22:00:00'));
