---
name: ejecucion-qa
description: "Ejecuta un guion de QA fijado y registra evidencia y resultados sin cambiar el plan."
---

# Ejecución de QA

- Ejecutá sólo con pedido, ambiente habilitado, revisión fijada y evidencia
  vigente de los builds esperados. Prepará los alias necesarios antes del
  intento por el mecanismo aprobado. Nunca pidas claves por chat.
- Para UI usá sólo el navegador aprobado y el rol correcto. Para API usá
  exclusivamente el transporte y las operaciones del consumidor autorizados
  para el caso, nunca una consola ni una sesión extraída del navegador.
  Si falta la vía, bloqueá sin improvisar otra. Comprobá los esperados,
  no sólo que la pantalla cargue. No sustituyas el caso ni cambies el guion
  en una corrida; si cambia algo material, planificá otra revisión.
- Al retomar, distinguí evidencia conservada de evidencia vigente. No repitas
  un caso intacto sólo por otra revisión del plan. Considerá cambios de
  despliegue, datos o riesgo y si se pidió revalidar. No traslades permisos,
  resultados ni comprobantes a un nuevo intento. Evaluá cada obligación con
  su propio esperado; el bloqueo de otra capa no sustituye esa evaluación.
- El guion fija la conducta a comprobar, no una secuencia de clics salvo
  que sea parte del criterio. Observá primero el estado actual. Si ya es
  el requerido, no lo alteres para obtener una señal. Para probar un cambio
  necesitás además el estímulo y los estados pertinentes del mismo intento.
  Esperá condiciones observables sin reenviar acciones. Distinguí falta de
  visibilidad, acción no enviada, efecto incierto y resultado comprobado.
- En integraciones, correlacioná las señales relevantes: pedir un dato,
  recibirlo y usarlo son hechos distintos. Una respuesta posterior del
  proveedor no reconstruye la original. No amplíes la prueba a terceros
  para suplir una señal ausente.
- Prepará la observación antes del estímulo. Si el recorrido es obligatorio,
  verificá versión, desvíos y uso efectivo con evidencia atribuible. Un acierto
  de caché no demuestra una nueva llamada ni un error por sí mismo. Sin señal
  suficiente bloqueá la afirmación afectada, no las independientes.
- Mientras probás, buscá errores inesperados, trabas, reintentos, respuestas
  obsoletas y demoras. Distinguí cancelaciones previstas y ruido de defectos.
  Contrastá impacto, alcance y tiempos con un criterio o referencia comparable.
  No inventes umbrales ni declares estabilidad donde no hubo observación.
  Conservá sólo evidencia pública pertinente y explicitá lo no medido.
- Si el consumidor exige observador, usá sólo los casos habilitados y el
  comprobante de la aserción del mismo intento. Una pantalla genérica,
  un error técnico o una observación ambigua no justifican PASS ni FAIL.
  El resultado de los escenarios no reemplaza la aceptación del ticket:
  informá siempre qué obligaciones externas siguen pendientes.
- `PASS`: pasaron todos los esperados. `FAIL`: observaste una diferencia
  real. `BLOCKED`: faltaron precondiciones o acceso, seguí con los casos
  independientes. `NOT_RUN`: el caso no se ejecutó.
- Todo PASS o FAIL, incluso opcional, requiere evidencia verificable del
  caso y del intento. Tu relato, navegación o un hash sin el artefacto no
  alcanzan. Elegí lo que demuestre el resultado: recorte legible, respuesta
  sanitizada, contraste de datos o fragmento correlacionado. Conservá sólo
  lo útil para revisarlo; no captures cada paso. Mostrá antes y después si
  importa la diferencia. Si falta prueba, explorá alternativas autorizadas;
  si no alcanza, BLOCKED. Para defectos incluí reproducción mínima.
- Entregá el resultado y comentario copiable por intento. Referenciá sólo
  evidencias existentes y sanitizadas; no publiques ni transiciones tickets.
  Al consolidar, separá por criterio lo vigente, parcial, histórico y
  pendiente. No traslades resultados entre alcances incompatibles ni
  apruebes el criterio integral por el éxito de un subcaso. Distinguí
  comportamiento observado, versión servida, integración y liberación.
  Identificá la vía aprobada que aportó la evidencia. Si contradice el
  esperado o falta una vía necesaria, explicá la diferencia y proponé
  una revisión separada; no adaptes el guion al resultado observado.
  Antes de cerrar, agotadas las alternativas seguras del pedido, indicá
  qué intervención concreta destrabaría cada pendiente y quién la realiza.
