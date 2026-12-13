# UI y experiencia de usuario

## Estado y alcance

Este documento define la organización del hub del juego y sus vistas. La vista **Préstamos** es una demostración local conectada al modelo de laboratorio; no cambia reglas de combate, matchmaking, mensajes de sala, contratos, wallet ni operaciones on-chain.

La aplicación actual ya tiene lobby, vestidor local, combate y pantallas de resultado. El vestidor implementado todavía usa los slots heredados de cabeza, torso, piernas y accesorio. La propuesta de Equipamiento de este documento los reemplaza en la interfaz por los cuatro slots definidos abajo. La migración del loadout sincronizado durante la preparación debe coordinarse con quien trabaja en salas/on-chain antes de tocar ese contrato.

No se agrega una landing promocional: **Jugar** es la entrada al lobby del juego. La landing de marketing queda para después de terminar el protocolo.

## Navegación principal

En escritorio, el hub muestra una navegación persistente con estas vistas, en este orden:

1. **Jugar** — vista principal; contiene el lobby actual y permite elegir modo, wallet cuando corresponda y buscar partida.
2. **Equipamiento** — personaje, slots e inventario en una sola vista.
3. **Mercado** — vista informativa marcada **Próximamente**.
4. **Préstamos** — lista de ofertas financiadas de Preprod (solo lectura) y simulador local con activos ficticios.
5. **Crear artefacto** — vista informativa marcada **Próximamente**.
6. **Actividad** — historial local de partidas y, cuando haya datos comprobables, actividad on-chain relacionada.
7. **Ayuda** — controles, reglas esenciales, estados del prototipo y preguntas frecuentes.

La conexión/estado de wallet y red se mantienen visibles en el encabezado como estado y acción contextual; no son una vista principal. En pantallas angostas la navegación se adapta a menú compacto, conserva el acceso a **Jugar** y expone la vista activa con texto/semántica, no solo color.

El cambio de sección no debe cerrar una búsqueda activa, abandonar una sala, cancelar una transacción ni perder una selección local. Si abandonar la vista pudiera interrumpir una operación en curso, se mantiene el estado y se muestra un aviso contextual; nunca se cancela silenciosamente.

## Jugar

- Es la vista inicial y conserva el lobby existente: modos realmente disponibles, estado de conexión, búsqueda/cola, cancelar y errores.
- El CTA principal es **Buscar partida** cuando se cumplen las condiciones del modo elegido.
- La wallet sigue siendo opcional para casual. El acceso on-chain solo se describe según lo que el cliente y servidor implementan hoy; no prometer fondos, verificaciones o liquidaciones no disponibles.
- Durante preparación de una sala se reutiliza Equipamiento, no se crea un segundo vestidor. La selección se bloquea o habilita de acuerdo con el estado autoritativo actual de la sala.

## Etapas de una sala on-chain de prueba

La sala muestra una etapa enfocada a la vez, con un indicador persistente **Fondos → Preparación → Combate → Resultado**. El servidor determina la fase; el reloj de cliente solo presenta el deadline recibido, nunca autoriza el avance.

- **Fondos:** mostrar el estado observado en Preprod para cada jugador y el plazo compartido. Antes de abrir la wallet, informar 3 ADA por jugador (1 ADA en juego + 2 ADA de garantía), reserva adicional de 0,3 ADA para quien inicializa y fees de red aparte. Una firma o envío no equivale a depósito confirmado. Si vence el plazo, indicar que no habrá combate y ofrecer reembolso solo cuando el depósito propio sea observado.
- **Preparación:** mostrar Equipamiento reutilizado, apariencia de ambos jugadores y tiempo restante; la UI refleja el bloqueo que comunica la sala.
- **Cuenta regresiva:** vista de transición limpia; loadout bloqueado y sin acciones de wallet.
- **Combate:** arena, HUD y controles sin paneles de depósito o equipamiento encima.
- **Resultado:** mostrar resultado oficial calculado por el servidor y el estado de settlement. No mostrar acciones de declaración ni claims de jugador. Si el servidor no liquida antes del timeout, permitir que cualquier wallet solicite el refund completo; una transacción enviada no se presenta como confirmada hasta observar la cadena.

Las salas canceladas por vencimiento se muestran como estado terminal de Fondos, no como combate. El settlement lo envía el servidor; el único paso manual de fondos tras la partida es el refund permissionless cuando vence el plazo. La interfaz muestra pendiente hasta observar confirmación en Preprod y explica que el operador decide el resultado porque no hay tribunal.

## Equipamiento: personaje e inventario

### Composición

La vista es un vestidor, inspirado en la interacción de juegos de combate y no en una pantalla de selección de prendas:

- El luchador en vista previa ocupa el centro.
- Alrededor se muestran exactamente cuatro slots: **Armadura completa**, **Capa o alas**, **Artefacto (arma)** y **Joyería**.
- El inventario aparece en una grilla dentro de la misma vista. Al arrastrar un objeto, se resaltan solo los slots compatibles.
- Al equipar un objeto en un slot ocupado, el nuevo objeto reemplaza al anterior y el anterior vuelve al inventario. Arrastrar un objeto equipado al inventario lo desequipa.
- Un objeto incompatible, no disponible o no verificado no se equipa; se explica el motivo y se conserva el loadout previo.
- Los objetos gratuitos/locales y los activos cuya propiedad haya sido verificada se distinguen con etiquetas explícitas. Ver un NFT en una consulta de cliente no basta para llamarlo propiedad verificada.

### Slots y restricciones

- **Armadura completa:** una pieza que cubre el cuerpo como conjunto; no hay slots separados de cabeza, torso o piernas en esta UI.
- **Capa o alas:** un objeto a la vez; capa y alas son alternativas para el mismo slot.
- **Artefacto (arma):** un objeto a la vez. No se muestran estadísticas o ventajas de combate que las reglas y el servidor no soporten.
- **Joyería:** un objeto a la vez, compatible con anillo, collar u otra joya catalogada. No se combinan varias joyas.
- Los presets visuales **Masculino** y **Femenino** siguen siendo una elección de presentación del avatar, no una identidad del jugador ni una diferencia de combate.
- El equipamiento visual nunca cambia tamaño, hitboxes, velocidad, controles, daño o legibilidad de ataques. Un arma con efecto de combate solo se habilita después de definir e implementar esas reglas, no por aparecer en el inventario.
- Los ataques muestran un arco de espada y una pose que distinguen ligero/pesado, dirección y suelo/aire usando el estado autoritativo; la carga del pesado intensifica la señal visual, sin alterar las reglas de combate. Con movimiento reducido, el golpe sigue siendo legible sin pulsos ni oscilaciones.

### Interacción accesible y estados

- Drag-and-drop es la interacción principal con mouse. Cada objeto también ofrece una acción por teclado/tacto: enfocarlo y elegir **Equipar en…** con slots compatibles; tocar objeto y luego slot en pantallas táctiles.
- Los slots anuncian su nombre, objeto equipado y compatibilidad. El foco es visible; el estado no depende solo del color. El drop rechazado conserva el objeto y explica cómo corregirlo.
- Vista previa, carga, error, inventario vacío, objeto equipado, reemplazo y requisito de wallet tienen estados visibles y anunciados sin mover el foco de forma inesperada.
- En partida, solo se permite editar durante la fase de preparación autorizada. Al bloquearse, la UI refleja el estado del servidor; no optimiza localmente un cambio que el servidor haya rechazado.

### Catálogo y propiedad

La primera iteración de esta UI puede mostrar solo objetos gratuitos del catálogo allowlisted. El inventario no debe inventar cantidades, precios, colecciones o NFTs. Un cosmético exclusivo requerirá verificación server-side de un activo permitido en una red acordada; conectar wallet no equivale a poseerlo. Sin servicio/protocolo de verificación, esos objetos no se habilitan como exclusivos.

## Mercado — Próximamente

La entrada del menú lleva a una vista propia, no a una página vacía ni a un mercado simulado. Por ahora muestra una tarjeta **Próximamente**, una explicación breve de que se está definiendo el catálogo y un enlace de regreso a Equipamiento/Jugar. No muestra precios, listados, saldos, botones de compra activos ni mensajes que impliquen transacciones disponibles.

## Préstamos — ofertas Preprod y simulación local

La vista consulta ofertas financiadas desde la dirección de lending configurada para Preprod y solo muestra UTxOs no vencidos que contienen al menos el principal en la unidad estable configurada. Presenta prestamista abreviado, principal, devolución total, vencimiento y referencia de transacción; la lista es pública y requiere configurar `VITE_LENDING_SCRIPT_ADDRESS` y `VITE_LENDING_STABLE_UNIT`. La conexión opcional reutiliza el diálogo CIP-30 del juego. CIP-30 informa un identificador genérico de testnet y no prueba que la wallet esté en Preprod. **Tomar oferta permanece bloqueado**: no se construye, firma ni envía una transacción de préstamo.

El simulador local separado conecta su formulario con `simulation/loans.mjs`; sus saldos viven solo en memoria y se descartan al recargar. Permite probar apertura con máximo de 40% LTV proyectado (incluye interés del plazo), repago parcial o total y liquidación con cotización ADA/stablecoin editable. La liquidación parcial se habilita desde 60% LTV, apunta a 50% y cubre como máximo la mitad de la deuda por operación; la total, desde 75% o tras 24 horas de gracia. El incentivo de laboratorio es 10% en ADA. Expone deuda estimada, colateral y LTV; los errores (incluidos exceso de LTV, umbral no alcanzado o precio vencido) se muestran en un estado accesible.

El interés ingresado es una tasa simple para el plazo completo (máximo 100%); el plazo de la demo es de 1–365 días. El precio y su antigüedad son simulados. El simulador no usa wallet, financiación, pagos reales, oráculo, Yaci ni NFTs. La lista Preprod es de solo lectura; ninguna de las dos vistas constituye una oferta financiera ni debe presentar saldos o transacciones como verificados si no se observaron en la cadena.

## Crear artefacto — Próximamente

La entrada lleva a una vista propia **Próximamente** que distingue crear/diseñar un artefacto de acuñarlo como NFT. No presenta formularios, previews de acuñación, tarifas, mint, publicación ni resultados ficticios hasta que se definan sus reglas. Ofrece volver a Equipamiento/Jugar.

## Actividad

### Contenido previsto

La vista agrupa, con filtros claramente rotulados:

- **Partidas:** fecha/hora local, modo, resultado reportado, duración y resumen de stocks/daño cuando el estado final los provea. El identificador de sala se puede mostrar como referencia, no como prueba criptográfica.
- **Actividad on-chain:** mostrar solo operaciones con respuesta real de red (hash y estado observado); distinguir settlement enviado por servidor de refund solicitado por wallet y de su confirmación efectiva.

### Transparencia y persistencia

- Mientras no haya historial persistente consultable, la primera versión puede guardar en este navegador un registro compacto de partidas terminadas. La vista debe decir **Historial local de este dispositivo**, aclarar que puede borrarse y no sincroniza entre dispositivos, y permitir borrar los registros con confirmación.
- Un resultado guardado localmente es informativo y modificable; etiquetarlo como **reportado por la sala**, nunca como verificado on-chain. No guardar frases semilla, claves, pruebas de firma ni dirección completa de wallet en este historial.
- La actividad on-chain solo aparece si la operación ocurrió y se obtuvo su identificador/estado de una fuente real. Sin índice o consulta confiable, mostrar estado no disponible o lista vacía; no fabricar eventos ni derivarlos de un botón pulsado.
- Errores de lectura no borran registros locales. Si se habilita una fuente persistente en el futuro, su contrato de datos y tratamiento de privacidad requieren una decisión aparte.

## Ayuda

La vista reúne controles, reglas básicas y límites del producto. Los controles de teclado mostrados deben coincidir con la entrada implementada:

| Acción | Teclas |
|---|---|
| Mover | `A` / `D` o `←` / `→` |
| Saltar | `W` o `Espacio` |
| Agacharse / acelerar caída | `S` o `↓` |
| Defensa / evasión | `Shift` |
| Ataque ligero | `J` |
| Ataque pesado | Mantener `K` para cargar y soltar para ejecutar |

Ayuda explica brevemente: daño acumulado no equivale a vida; stocks son vidas; el reloj, el resultado y las reglas visibles corresponden al modo/protocolo activo. Si las reglas continúan en desarrollo, se etiquetan como prototipo y no se presentan como normativa final.

También informa de forma directa que casual es off-chain; la wallet es opcional en casual; conectar wallet no prueba por sí solo propiedad de cosméticos; y el modo on-chain de prueba tiene límites de red/operación descritos por el producto. La ayuda no recomienda conectar una wallet con fondos reales a flujos de prueba.

El combate actual requiere teclado; la navegación del hub sí debe funcionar con teclado, mouse y tacto. No presentar soporte de controles táctiles de combate hasta diseñarlo e implementarlo. La ayuda debe ser legible, operable por teclado, compatible con lector de pantalla y respetar `prefers-reduced-motion`.

## Dirección visual y comportamiento común

- Conservar el lenguaje visual oscuro existente y acentos cian/naranja para los dos puestos, con jerarquía tipográfica legible y contraste suficiente.
- Mantener visibles estados de conexión, red, matchmaking, preparación, error y transacción; distinguir claramente lo local, lo reportado por servidor y lo confirmado por red.
- No usar solo color para indicar estado/equipo. Foco de teclado y nombres accesibles visibles o anunciados.
- Reflujo móvil sin scroll horizontal, botones táctiles cómodos y sin ocultar CTA/estado importante. No reducir la UI a texto minúsculo.
- Animaciones decorativas respetan movimiento reducido; ningún cambio visual altera simulación de combate.

## Fuera de alcance

- Cambios a protocolo de salas, asignación, autenticación, on-chain, contratos, liquidación o reglas del combate.
- Implementar Mercado, compra/venta, mint/acuñación, inventario NFT real, staking o rendimiento.
- Modificar balance de armas o habilitar ventajas de combate basadas en NFTs.
- Landing de marketing, rankings, amistades, chat, temporadas o perfiles/cuentas persistentes.

## Criterios de aceptación para una futura implementación

1. La navegación contiene Jugar, Equipamiento, Mercado, Préstamos, Crear artefacto, Actividad y Ayuda; Mercado/Crear artefacto se muestran honestamente como Próximamente.
2. Equipamiento presenta al personaje, los cuatro slots exactos y la grilla de inventario en una vista reutilizable en preparación.
3. Se puede equipar, reemplazar y desequipar con arrastre; hay alternativa accesible equivalente por teclado y tacto y rechazo claro de objetos incompatibles.
4. La apariencia no altera hitboxes ni comportamiento; no se atribuye propiedad ni efecto de combate no verificado.
5. Ayuda documenta las teclas implementadas y describe correctamente límites y estado del juego.
6. Actividad distingue registros locales/reportados de operaciones confirmadas; no inventa transacciones, resultados ni sincronización.
7. La navegación conserva estados activos y pasa revisión de teclado, lector de pantalla, móvil y movimiento reducido.
8. Préstamos muestra ofertas financiadas de Preprod en solo lectura, reusa el diálogo CIP-30 del juego y mantiene separado el simulador local; no inicia transacciones ni habilita tomar ofertas mientras sigan pendientes la autenticación del precio y la cofirma del publisher.
