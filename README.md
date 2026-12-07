# Super Turing OpenCode QA

Contrato y runner portables para validar cambios con una selección explícita de
pruebas. Master-QA coordina la validación; `planner-qa` prepara el plan. Una
persona o CI puede ejecutar el runner sin ninguno de los dos.

**Estado: bootstrap sintético.** La CLI y el catálogo de ejemplo se ejecutan sin
red, navegador, dependencias de npm ni credenciales. Los planes de tickets se
pueden validar por estructura, pero su ejecución se bloquea. No se incluye un
conector de PR, Playwright-BDD activo, Jira, BBDD ni integración con entornos.

## Probarlo

Requiere Node.js 22 o posterior:

```sh
node bin/qa.mjs plan examples/synthetic/plan.json
node bin/qa.mjs run examples/synthetic/plan.json
node bin/qa.mjs run examples/synthetic/plan.json --json
npm test
```

El ejemplo comprueba un registro ficticio y deja un segundo escenario como
omitido por decisión explícita. Un verde en este modo no verifica un ticket ni
una pantalla real.

`plan` comprueba la estructura sin ejecutar escenarios. `run` devuelve un
resumen breve o, con `--json`, un resultado por escenario en stdout. Códigos:
`0` éxito, `1` aserción fallida, `2` bloqueo/error interno, `64` entrada inválida.
Un `plan` válido para un ticket sólo confirma estructura, no habilitación.

## Qué versiona cada capa

- **Este repo:** [contrato](docs/contract.md), [schemas](contracts/), CLI
  genérica y catálogo sintético. Los [perfiles candidatos de OpenCode](adapters/opencode/agents/)
  no se instalan ni se activan automáticamente.
- **El consumidor:** `.feature`, pasos, fixtures, catálogo, destinos y motor.
  Puede fijar una revisión de este repo sin que el runner conozca su producto.
  Para Playwright-BDD, el `.feature` y los pasos son fuente; los specs generados
  no se editan ni versionan. No hace falta regenerarlos por cada escenario.
- **Una corrida:** plan aprobado, resultado y evidencia local por intento.
  No versionar estos archivos ni credenciales en este repo público.

Para Claude Code, Codex y AgY, el camino portable disponible hoy es ejecutar
la misma CLI con el mismo plan, dentro de los permisos de cada cliente. No se
incluye un instalador ni se promete equivalencia de agentes, MCP o sesiones.

Licencia [MIT](LICENSE). `"private": true` en `package.json` evita publicar
accidentalmente el paquete en npm; no define la visibilidad del repositorio.
