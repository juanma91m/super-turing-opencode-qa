# Super Turing OpenCode QA

Contrato y runner portables para validar cambios con una selección explícita de
pruebas. Master-QA coordina; `planner-qa` diseña los casos y prepara los datos;
`exec-qa` ejecuta el guion y devuelve la evidencia. Una persona o CI puede
ejecutar el runner sin agentes.

**Estado: bootstrap sintético.** La CLI y el catálogo de ejemplo se ejecutan sin
red, navegador, dependencias de npm ni credenciales. Los planes de tickets se
pueden validar por estructura, pero su ejecución se bloquea. No se incluye un
conector de PR, Playwright-BDD activo, Jira, BBDD ni integración con entornos.

Para un ticket, el [contrato](docs/contract.md#decidir-qué-se-puede-probar-ya)
separa el criterio principal, las regresiones y la validación del runner.
Una prueba humana autorizada puede aportar evidencia aunque este bootstrap
no pueda ejecutar el ticket. No se cambian el destino ni los datos por
defecto para conseguir una corrida.

Para evaluar la selección de casos y no sólo el cableado, usá los
[pedidos ficticios y la rúbrica de planning](docs/calibracion-planning.md).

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
  genérica y catálogo sintético. Los [tres perfiles candidatos de OpenCode](adapters/opencode/agents/)
  son nativos V2, no se instalan automáticamente y sólo permiten el ejemplo
  sintético sin una integración del consumidor.
  Los [adaptadores opcionales de cuentas QA](docs/accounts.md) separan la
  confirmación de OpenCode del llavero de escritorio. No se cargan desde
  el runner ni habilitan acceso al instalar este repo.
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
