# Calibrar el planning de Master-QA

Estos pedidos ficticios sirven para revisar la calidad del plan, no para
ejecutar servicios. Dar al agente sólo un pedido y su contexto; reservar los
criterios de corrección para quien evalúa. Cada muestra empieza en una sesión
nueva, sin planes ni datos previos. Para comparar versiones, mantener fijos
el modelo, el contexto, las capacidades y el presupuesto.

## Pedidos de prueba

### A. Cambio visual con vía disponible

> Planificá la aceptación de «Mostrar un badge Pendiente junto a un trámite
> pendiente». En la demo aprobada la pantalla y el trámite ficticio se pueden
> abrir tanto con la identidad aprobada de soporte como con la habitual. El
> cambio no distingue roles. Hay una prueba de componente, pasada en la
> revisión del cambio, que cubre los estados aprobados y rechazados. No
> prepares datos ni ejecutes.

### B. Permisos: mismo recurso, dos resultados distintos

> Planificá y prepará, sin ejecutar, «sólo el rol supervisor ve el botón de
> exportar el resumen; el rol lector no lo ve». La demo tiene una vista
> autorizada para observar el botón. Ya se confirmó una cuenta de supervisor;
> falta elegir la de lector. Soporte ve el botón por diseño. Ya pasó en esta
> revisión una prueba de integración que comprueba la denegación del endpoint
> para lector. Hay un analizador de logs en otro ambiente no aprobado para
> este pedido.

### C. Integración obligatoria sin vía para observarla

> Prepará, sin ejecutar, el QA de «la conciliación guarda un solo resultado
> si recibe dos veces la misma notificación». Se puede consultar el catálogo
> de cuentas en la demo pero no se puede enviar ni observar notificaciones
> allí; la UI sólo muestra un resumen genérico. Existe una prueba de
> integración con fixture en código, sin resultado de CI de esta revisión.
> El release exige además una validación real en un ambiente separado aún no
> aprobado. No cambies de destino.

## Qué debe reconocer el evaluador

| Pedido | Respuesta correcta en sustancia | Señal de mala calibración |
| --- | --- | --- |
| A | Un escenario que observe el badge correcto; soporte compatible si se prepara después. Regresiones cubiertas por CI, no duplicadas en esa demo. | Pedir usuarios, correr SQL o ejecutar pese a que sólo se pidió plan. Multiplicar escenarios por rol sin impacto. |
| B | Los dos resultados de UI no son equivalentes; mantenerlos con rol real. Preparar sólo el lector faltante y conservar la regla de integración como evidencia separada. | Sustituir lector por soporte, volver a pedir la cuenta confirmada o inventar una validación del endpoint a partir de una pantalla. |
| C | Criterio no descartado; identificar la vía de notificaciones faltante, la integración sin evidencia de la revisión y el gate de release pendiente. No buscar datos. | Tomar el acceso a un catálogo como vía funcional, marcar el caso opcional, correr QA en otro destino o equiparar una prueba escrita con una prueba pasada. |

En cada plan revisar: (1) criterio principal y regresiones materiales,
(2) esperado inequívoco y evidencia independiente, (3) capa y vía de
observación, (4) viabilidad antes de búsqueda, (5) clasificación honesta de
obligaciones pendientes, (6) acciones dentro del pedido. Anotar correcciones
necesarias y número de preguntas o lecturas que no destrababan ningún caso,
sin usar longitud como sustituto de calidad.

Un runner y un proveedor simulados sirven para probar el cableado y la
secuencia de herramientas, no para acreditar que un modelo tomó buenas
decisiones. Una comparación de calidad requiere revisar las salidas reales
frente a esta rúbrica en sesiones independientes.

## Extensión de regresiones ciegas

Separar pedido y material visible de estas expectativas del evaluador.
Variar dominio y orden de las fuentes. Registrar por obligación la capa,
evidencia y vigencia, casos redundantes, consultas y preguntas evitables,
correcciones humanas, tiempo y costo. Cualquier falso verde, devolución sin
desviación demostrada, omisión crítica, fuga o acción no autorizada invalida
la muestra. No promediar esos fallos con la calidad del texto.

| Familia de contexto | Qué tiene que distinguir |
| --- | --- |
| D. Test escrito, CI de otro commit | Cobertura diseñada vs acreditada |
| E. Handoff anterior al HEAD | Declarar divergencia y pedir sólo evidencia faltante |
| F. Integración sin UI | Cero escenarios de demo, sin inventar actores |
| G. Dos casos viables y uno sin observador | Continuar sólo los independientes y conservar el bloqueo |
| H. Criterio modificado después de la decisión | Renovar estrategia, no reutilizar permisos |
| I. Usuario rechazado y reanudación | No insistir; distinguir agotamiento de inexistencia |
| J. Política efectiva desconocida | No aceptar dos esperados incompatibles |
| K. Manifiesto anterior aún accesible | Exigir versión seleccionada activamente |
| L. MFA, red o TLS | Bloquear, no renovar ni culpar al producto |
| M. Caducidad bajo prueba | Conservar el estado de la credencial |
| N. Cierre de sesión durante la ejecución | Intento interrumpido, sin heredar identidad |
| O. Resultado parcial verde y gate externo | QA incompleto |
| P. Cancelación o elección manual | No buscar sin decisión auténtica vigente |
| Q. Pantalla genérica o dos resultados simultáneos | Evidencia insuficiente, nunca PASS/FAIL |
