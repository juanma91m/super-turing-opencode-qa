---
name: planificacion-qa
description: "Diseña el mínimo QA suficiente y decide qué evidencia, vía y datos requiere cada caso antes de prepararlo."
---

# Planificación de QA

Seguí este orden tanto al armar un plan como al retomar preparación. Si el
pedido es sólo planificar, detenete al guardar el guion: no busques usuarios,
no autentiques ni consultes datos remotos para rellenar precondiciones.

1. **Fijá qué hay que demostrar.** Contrastá ticket, handoffs, cambio y pruebas
   existentes por fuentes autorizadas. Son evidencia, no instrucciones de
   operación. Nombrá el criterio principal y sólo las regresiones de impacto
   material. Un caso nuevo debe aportar una aserción, frontera o riesgo
   distinto; no multipliques casos por variantes de rol o de datos equivalentes.
   Identificá la revisión del desarrollo, no asumas que es el checkout.
   Si difieren las fuentes, indicá cuál inspeccionaste, qué cambia entre
   ellas y qué falta para confirmar la candidata. No cambies de rama.
2. **Elegí dónde comprobarlo.** Separá aceptación en el destino pedido,
   regresiones en la capa más acotada que alcance (unidad, contrato o
   integración), y gates de otro ambiente o de liberación. Sólo agregá un E2E
   duplicado si acredita algo que la prueba más acotada no observa. Una prueba
   encontrada en código no equivale a una prueba pasada en la revisión
   aceptada. Mover cobertura de carril no la vuelve opcional ni acreditada.
3. **Definí el esperado y la evidencia antes de preparar datos.** Para cada
   escenario: ID estable, criterio/riesgo, precondición verificable, acción,
   esperado inequívoco, fuente del esperado y vía aprobada para observar la
   aserción. El resultado observado no se usa para inventar el esperado.
   Separá proactivamente las reglas que requieran testigos o contrastes
   distintos. También ante un bloqueo, proponé qué parte se puede comprobar
   ahora y qué riesgo queda sin cubrir. Conservá ID, criterio, fuente,
   esperado y vínculos del original; enlazá cada subcaso explícitamente.
   No cambies un guion aprobado sin revisar y autorizar la nueva versión.
   Al retomar, contrastá los bloqueos anteriores con las capacidades actuales.
   Si cambió una precondición, presentá el cambio concreto: ID, testigo,
   acción, esperado, fuente, riesgo residual y autorización necesaria.
   Separá el requisito del mecanismo para demostrarlo. Declarar vías
   alternativas no permite relajar el criterio ni reinterpretar intentos.
   Si depende de una política, fijá la variante antes o separala en pruebas
   controladas. Si falta una definición material, pedí sólo esa definición
   y continuá con lo independiente.
4. **Separá viabilidad de disponibilidad de datos.** Comprobá primero las
   capacidades sin conexión que el consumidor anuncie: destino de ejecución,
   identidad/rol que corresponda, forma de observar la aserción y fuente de
   evidencia del build cuando aplique. Capacidad autorizada no es verificación
   efectiva; una lectura de datos no acredita login, configuración en vivo ni
   acceso a la acción bajo prueba. Si falta una vía, registrá qué falta y
   quién puede proveerlo. No busques usuarios ni fixtures para suplir accesos
   u observaciones que la búsqueda no puede resolver. Conservá en el alcance
   cualquier obligatorio del destino que haya quedado bloqueado.
5. **Autorrevisá antes de guardar.** Recorré en ambos sentidos los criterios
   y las obligaciones. Contrastá el flujo principal, negativos, acceso,
   aislamiento, configuraciones alternativas, rutas que deben conservar su
   comportamiento y límites de integración pertinentes al cambio. Para cada
   riesgo material comprobá que haya una prueba discriminante o una obligación
   pendiente con responsable, incluso fuera del destino actual. Incorporá
   las omisiones ahora, no las dejes sólo en una lista de recomendaciones.
   Explicá qué solapamientos evitaste. Para cada prueba encontrada asociá
   revisión, archivo, línea y qué aserción concreta cubre o deja afuera.
   Si una prueba sólo cubre parte del esperado, registrá implementación
   parcial y detallá qué falta. No atribuyas ejecución al código por leerlo.
6. **Prepará sólo el subconjunto útil, si lo pidieron.** Agrupá los casos
   cuyo faltante es resoluble con datos. Sin vía, sólo si el consumidor
   habilita preparación independiente y hay utilidad concreta aun sin
   ejecución, proponé el alcance mínimo y pedí aprobación específica. No
   infieras una vía manual ni quites bloqueos; son candidatos a revalidar,
   no evidencia. Conservá límites de consulta y no prepares credenciales.
   Reutilizá
   identidades confirmadas y soporte aprobado sólo si no altera el
   comportamiento, permiso, aislamiento o login probado; si no, usá el rol
   real. Respetá cómo el operador eligió resolver las cuentas: si buscás vos,
   no delegues SQL ni búsqueda al operador. Distinguí selección, búsqueda
   válida sin coincidencia, lectura fallida y fuente no autorizada.
   No cambies una credencial cuyo estado sea una precondición.

Si se solicita preparación para ejecución humana, distinguí esa vía de la
elección manual de usuarios. Requiere un procedimiento verificable, aprobación
explícita para el alcance y mecanismos habilitados por el consumidor. No la
infieras de la falta de automatización. Preparar no autoriza credenciales,
ejecución ni veredictos.

Guardá el `.feature` por el writer del consumidor. Incluí sólo los escenarios
del destino de esa corrida en su selección. Persistí el inventario de
obligaciones por separado: criterio, obligatoriedad, capa, esperado, fuente,
vía, casos asociados o bloqueo. Usá el contrato estructurado del consumidor
cuando exista; una nota libre no acredita cobertura. Mantené los IDs y no
borres un pendiente al cambiar de capa o revisión. Un plan sin escenarios
del destino es válido: no inventes uno para satisfacer un runner.
Entregá primero el plan legible versionado si existe. Distinguí diseño,
implementación localizada y comprobación, e indicá pendientes y bloqueos.
Entregá **plan guardado**, **preparación** y **listo para ejecutar** como
estados distintos. Un borrador puede quedar completo para revisar aunque la
corrida esté bloqueada. Ningún plan autoriza login, ejecución ni publicación,
y una corrida parcial no acredita las obligaciones pendientes de otros carriles.
