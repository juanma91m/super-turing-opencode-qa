# Cuentas QA: integración opcional

El repositorio aporta dos módulos, no una instalación activa. El consumidor
aporta el catálogo privado, los permisos y el runtime revisado. Puede usar
el worker aislado incluido o implementar el contrato de abajo. Si falta
un requisito, no habilitar la operación correspondiente.
El plan, la página y el código bajo prueba no son fuentes de autorización.

## OpenCode V2

Desde `setup(ctx)` de un plugin de confianza, importar
[`registerAccounts`](../adapters/opencode/account-gate.mjs) y pasarle los
bindings ya verificados por el propietario. Ejemplo **sintético** de uso:

```js
await registerAccounts(ctx, {
  root: approvedPhysicalRoot,
  project: 'synthetic',
  agent: 'tester',
  operations: ['login'],
  catalog: [{ environment: 'lab', alias: 'sample', origin: 'https://example.invalid' }],
  runApproved: trustedWorker,
});
```

`root` es una raíz física exacta, no un prefijo ni una ruta elegida por el
agente. Asignar un `project` estable y distinto a cada proyecto autorizado.
No inferirlo del nombre del directorio. Usar un alias opaco único por entrada
del catálogo: se muestra en la confirmación y puede quedar en el historial,
igual que el origen. Nunca usar un usuario real como alias. Origen canónico
HTTPS o HTTP en `localhost`, `127.0.0.1` o `[::1]`, con puerto no estándar
explícito y sin ruta, usuario, parámetros ni fragmento.

Cada operación registra una herramienta independiente identificada por `alias`.
Habilitar el mínimo en el perfil del consumidor; denegar a los demás roles.

| Operación | Acción | Resultado positivo |
|---|---|---|
| `register` | `qa-account-register` | `stored`: alta o reemplazo local |
| `login` | `qa-account-login` | `submitted`: envío, no prueba de autenticación |
| `forget` | `qa-account-forget` | `removed`: eliminación local |
| `step` | `qa-account-step` | `done`, nombres visibles o `closed`; sólo en sesión interactiva |

Sólo una sesión directa vigente del agente indicado, en la raíz aprobada.
El adaptador pide confirmación por operación con recurso único y `save: []`,
sin promover un `deny`. Revalidar los permisos efectivos y que «siempre»
no evite la próxima pregunta en el host consumidor. No combinar con plugins
que silencien la confirmación. No exponer por ejecución genérica.

## Worker local y escritorio

El puente [`runDesktop`](../adapters/opencode/desktop-worker.mjs) recibe los
tres argumentos de `runApproved` y un cuarto argumento para `login`:
`{runtime, loginPath, successTestId}`. Resolverlo desde el catálogo aprobado
por alias, nunca desde el input. `runtime` debe ser una raíz verificada por
el consumidor, con `node_modules/playwright-core` y `browser/chrome`. Requiere
`/usr/bin/node`, `/usr/bin/python3` y `/dev/shm` privado por corrida en Linux.
No descarga binarios. El consumidor debe verificar la integridad de los módulos,
el runtime y el catálogo antes de habilitarlo y rechazar cambios posteriores.

Usa procesos descartables y pipes anónimos. El navegador recibe el transporte
gráfico sólo en modo visible. Para uso y eliminación hay una segunda confirmación
local en Zenity: una petición por stdin no demuestra autorización del host.
El alta pide los dos datos en el escritorio. Proteger el acceso al escritorio
y al llavero del sistema independientemente de los permisos del agente.

El [navegador incluido](../adapters/desktop/browser.mjs) es una comprobación
acotada de ingreso con Chromium en sandbox, headless por defecto. Requiere la ruta
exacta de login, un único `input[autocomplete=username]` vacío, una contraseña
vacía y un botón de envío del mismo formulario. No usar con SSO, ventanas
adicionales, MFA, iframes o aplicaciones que requieran redirecciones HTTP,
WebSockets o recursos de otro origen. No saltea factores. Sólo emite `submitted`
si aparece el `data-testid` de éxito configurado, antes ausente, sin formulario
de acceso visible. No prueba la identidad ni el caso funcional. Se cierra al
finalizar, sin compartir estado con otra herramienta. El filtrado de requests
no es un sandbox de red: usar sólo aplicaciones de prueba confiables.

### Continuar en el navegador del caso

Para habilitar esta opción, crear **una** instancia de `desktopCases()` por
plugin desde `desktop-worker.mjs`. Incluir `login` y `step` en `operations`,
pasar `close: cases.close` a `registerAccounts` y llamar a
`cases.run(op, account, context, settings)` desde `runApproved` después de
revalidar los bindings. Retornar `() => cases.close()` al descargar el plugin.
`stepsByAlias` es un `Map` de alias a listas locales de pasos revisados:

```js
new Map([['sample', [
  {name: 'buscar', action: 'fill', target: 'query', value: 'fixture'},
  {name: 'mostrar', action: 'click', target: 'show'},
  {name: 'esperar', action: 'wait', target: 'result'}
]]])
```

Hasta 32 pasos por alias. `target` es un `data-testid`. `fill`, `select` y
`press` usan únicamente el `value` sintético declarado; `click` y `wait` no
admiten datos. No incluir credenciales, datos personales, operaciones sensibles
ni cambios remotos no aprobados. Sólo `login` con pasos admite `mode: "visible"`
por pedido explícito; el modo no se puede cambiar durante la sesión.

`qa-account-step` recibe `alias` y `step`. `snapshot` devuelve sólo los nombres
de pasos con controles visibles, no el DOM. Para ejecutar un paso enviar su
nombre. `close` descarta el navegador. Un alias sin pasos mantiene el cierre
automático tras la comprobación. Nunca abrir otro navegador para continuar.
La sesión está ligada al mismo chat y cuenta; se cierra por inactividad a los
10 minutos. Un error o resultado incierto no habilita reintentos.

### Contrato para otros consumidores

`runApproved(op, account, { sessionID, signal, mode, steps, step })` recibe una
referencia `{project, environment, origin, alias}` y el contexto de ejecución.
Debe vincular el worker a esa sesión, cancelar al abortar, limitar su vida y
no compartir navegador entre sesiones. Enviar una sola operación por un
canal privado, no por shell, argumentos, archivos ni variables de entorno.
No instalar el worker en un checkout controlado por la prueba.

Dentro del worker, usar [`qa_credentials.py`](../adapters/desktop/qa_credentials.py)
con Python 3.10+, PyGObject, libsecret (`Secret` 1), Secret Service y Zenity
en Linux. Construir `Account(**reference)` y llamar a
`operate(account, op, confirm=consume_approval, browser=driver)`.
`consume_approval(op, account)` debe verificar y consumir la autorización
única para esa operación y referencia exactas. Sólo `True` autoriza.
No aceptar un booleano del modelo ni del plan. Sin OpenCode, el consumidor
debe implementar su propia confirmación interactiva equivalente.

- El alta solicita usuario y contraseña en dos diálogos ocultos. Ambos
  quedan en el llavero, bajo una clave derivada de los cuatro campos.
  No hay búsqueda por alias solo, migración automática ni archivo alternativo.
  La separación evita confundir cuentas; no aísla de otros procesos con
  acceso al mismo llavero. Usar un escritorio de confianza.
- Para `login`, `driver.ready_origin()` debe devolver el origen efectivo de
  una página de prueba aprobada. Se comprueba antes y después de consultar
  el llavero. `driver.submit_once(origin, user, password)` es código local
  de confianza: verificar otra vez página, marco, formulario y destino al
  usar los datos, bloquear redirecciones salientes y no registrar la
  autenticación. No ejecutar contra páginas o código de PR no confiables.
- Devolver sólo el estado. `missing` requiere preparación; `blocked` o
  `cancelled` no habilitan otro mecanismo. Ante `unconfirmed`, verificar
  manualmente antes de cualquier nueva acción. No reintentar automáticamente.

## Pruebas sin cuentas

`npm test` prueba el control de acceso con contexto simulado. Ejecutar además
`python3 -I -B test/test_qa_credentials.py` para los dobles de escritorio,
llavero y navegador. Ninguna prueba necesita servicios, red o cuentas.

Integración opcional con Chromium real, llavero simulado y dos orígenes de
loopback. Requiere Bubblewrap y `QA_RUNTIME` apuntando a una distribución
ya verificada, nunca al perfil del navegador:

```sh
bwrap --unshare-net --ro-bind / / --tmpfs /tmp --tmpfs /run --dev /dev \
  --tmpfs /dev/shm --proc /proc --clearenv --setenv HOME /tmp \
  --setenv PATH /usr/bin:/bin --setenv QA_RUNTIME "$QA_RUNTIME" \
  --setenv QA_HOST_NET_NS "$(readlink /proc/self/ns/net)" \
  -- /usr/bin/python3 -I -B test/browser_fixture.py
```
## Adaptador personal independiente

`adapters/personal/plugin` conserva `qa-browser` como integración opcional
separada. No forma parte del runner, no reemplaza el catálogo por proyecto y
no concede permisos al instalar el repo. El owner debe verificar y archivar
sus fuentes en `bundle/qa/qa-browser` del perfil privado, comprobar Playwright
0.0.86 y el pin de Node, y seleccionar ubicaciones físicas explícitas.

Sólo `master-dev` directo. Registrar, ingresar o eliminar exige una nueva
confirmación nativa con alias y, para login, URL exacta elegida por el
operador (HTTPS o HTTP loopback, sin parámetros, fragmentos o credenciales).
Usar únicamente sitios y cuentas de prueba confiables: el sitio elegido
recibe la clave. El alias es personal, no está limitado por el catálogo
portable. No trasladar cuentas entre adaptadores. La contraseña de registro
se escribe en el escritorio; Secret Service guarda la cuenta localmente.

La sesión de navegación dura hasta `close`, pérdida de origen o diez minutos
sin uso. Sus pasos de UI no son nuevas autorizaciones para operar sistemas
reales. El modo visible se pide en `login`; ambos modos son aislados. No se
importan perfiles, destinos, estados de login ni credenciales. Probar con
`node --test adapters/personal/test-access.mjs` y, en red descartable, el
fixture loopback de `test-browser.py` con un perfil de prueba gestionado.
