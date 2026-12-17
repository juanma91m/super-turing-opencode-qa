# Cuentas QA: integración opcional

El repositorio aporta dos módulos, no una instalación activa. El consumidor
aporta el catálogo privado, los permisos, el canal local de confianza y el
navegador aislado. Si falta alguno, no habilitar la operación correspondiente.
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

Cada operación registra una herramienta independiente que sólo acepta `alias`.
Habilitar el mínimo en el perfil del consumidor; denegar a los demás roles.

| Operación | Acción | Resultado positivo |
|---|---|---|
| `register` | `qa-account-register` | `stored`: alta o reemplazo local |
| `login` | `qa-account-login` | `submitted`: envío, no prueba de autenticación |
| `forget` | `qa-account-forget` | `removed`: eliminación local |

Sólo una sesión directa vigente del agente indicado, en la raíz aprobada.
El adaptador pide confirmación por operación con recurso único y `save: []`,
sin promover un `deny`. Revalidar los permisos efectivos y que «siempre»
no evite la próxima pregunta en el host consumidor. No combinar con plugins
que silencien la confirmación. No exponer por ejecución genérica.

## Worker local y escritorio

`runApproved(op, account, { sessionID, signal })` recibe únicamente una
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
