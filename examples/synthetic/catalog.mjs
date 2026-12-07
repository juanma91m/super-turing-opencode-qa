import assert from 'node:assert/strict';

// Datos ficticios. No se provisionan servicios, navegadores ni archivos.
const items = Object.freeze(['Registro de ejemplo']);
const list = (query) => items.filter((item) => item.includes(query));

export const syntheticScenarios = Object.freeze({
  'registro-visible': () => assert.deepEqual(list('ejemplo'), ['Registro de ejemplo']),
  'registro-inexistente': () => {
    assert.deepEqual(list('ejemplo'), ['Registro de ejemplo']);
    assert.deepEqual(list('inexistente'), []);
  },
});
