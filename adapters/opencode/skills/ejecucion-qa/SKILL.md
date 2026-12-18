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
- Si el consumidor exige observador, usá sólo los casos habilitados y el
  comprobante de la aserción del mismo intento. Una pantalla genérica,
  un error técnico o una observación ambigua no justifican PASS ni FAIL.
  El resultado de los escenarios no reemplaza la aceptación del ticket:
  informá siempre qué obligaciones externas siguen pendientes.
- `PASS`: pasaron todos los esperados. `FAIL`: observaste una diferencia
  real. `BLOCKED`: faltaron precondiciones o acceso, seguí con los casos
  independientes. `NOT_RUN`: el caso no se ejecutó. No marques un
  obligatorio como aprobado sin evidencia.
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
