# Registro de resultados y posible validación por lote

> Las peleas casuales son off-chain y no ofrecen declaraciones. Ya existe un modo on-chain de prueba con wallet obligatoria y salas separadas; no mueve fondos ni valida combate. Hay un validador Aiken para transición de claims y un builder off-chain para actualizar el datum de un escrow existente; ninguno está conectado al flujo activo. El diseño de fondos está en [funds-in-play.md](funds-in-play.md); creación/depósitos, plazos, refunds, liquidación y tribunal siguen sin implementar.

## Objetivo

Mantener las peleas casuales fuera de la cadena y diseñar un modo separado de peleas on-chain con fondos en juego. La conexión CIP-30 y sus límites están en [wallet.md](wallet.md).

El modo de prueba actual autentica wallets y registra declaraciones. En el futuro modo con fondos en juego, los jugadores deberán aceptar bilateralmente el resultado o solicitar tribunal; la validación determinista del combate debe diseñarse y medirse antes de liquidar fondos. Una firma de wallet no prueba que el resultado sea válido.

## Actores y componentes

- **Jugadores:** invitados y wallets comparten el matchmaking casual; la cola on-chain de prueba exige una wallet testnet autenticada.
- **Frontend:** separa modos, firma un desafío CIP-30 para entrar a salas on-chain y reserva publicación/tribunal para esas salas.
- **Servidor de partida:** valida el modo, autentica la clave de pago antes del matchmaking, separa salas y rechaza que una clave ocupe ambos puestos.
- **Cardano:** no participa en la simulación. La declaración puede registrarse con metadata; todavía no hay gestión de fondos ni revisión contractual del combate.
- **Aiken/off-chain:** `on-chain/validators/match_escrow.ak` valida claims inmutables por puesto y `off-chain/src/match-escrow.ts` puede construir esa transición para un UTxO escrow ya existente. No hay creación o depósito de escrow y el builder aún no se usa desde la aplicación; no valida plazos, reembolsos ni liquidación.

## Modo on-chain de prueba y declaración

El lobby ofrece salas `onchain` separadas y solo permite entrar tras conectar wallet testnet y firmar el desafío de acceso descrito en [wallet.md](wallet.md). La firma autentica la clave de pago antes de crear sala o cola; no es transacción ni tiene fee. Casual no transmite identidad ni ofrece declaraciones.

Al final, el flujo activo todavía publica `crypto-fighter/claim/v1|<matchId>|player-<seat>|<result>` como metadata CIP-20 (label `674`) con MeshJS/Yaci. El servidor comprueba la clave autenticada del puesto y rechaza que la misma clave ocupe ambos puestos. El prototipo Aiken no está conectado a esa transacción: su claim requiere gastar y recrear un UTxO con datum inline. Ninguna de estas declaraciones prueba que la pelea ocurrió ni que el resultado sea correcto. No hay depósitos ni liquidación; tribunal sigue deshabilitado.

## Validación completa propuesta (etapa futura)

1. Fijar un identificador de partida, versión de reglas y estado inicial determinista.
2. Jugar en el servidor por WebSocket; Cardano no participa en cada frame ni movimiento.
3. Presentar un registro compacto de intenciones.
4. Un validator reproduce las reglas y deriva el resultado. Esto solo se implementará si el replay cabe en límites de tamaño y ejecución y se resuelve cómo detectar omisiones o alteraciones del servidor.
5. El diseño de fases y liquidación de fondos en juego está registrado en [funds-in-play.md](funds-in-play.md); sus decisiones abiertas deben cerrarse antes de implementar escrow o liquidación.

## Modelo de combate

Las reglas candidatas de arena, acciones, ataques y resolución por tick están separadas en [combat-rules.md](combat-rules.md). Ese documento es un borrador de diseño; no debe confundirse con las reglas actualmente implementadas en `game/combat`. El matchmaking local implementado se especifica por separado en [matchmaking.md](matchmaking.md).

## Invariantes para una validación futura

1. Cada declaración debe estar vinculada al identificador de partida y a la versión de reglas correctos.
2. Cada intención debe pertenecer a un jugador autorizado y aparecer en el orden/tick permitido.
3. El estado debe derivarse del estado anterior aplicando exclusivamente las reglas de la versión fijada.
4. Se rechazan acciones no disponibles, cooldowns incumplidos, movimientos fuera de límites y golpes sin intersección válida.
5. El resultado debe corresponder exactamente al estado final calculado; la declaración de un jugador no puede sustituir la simulación.
6. Una partida debe cerrarse como máximo una vez.

## Límite de confianza importante

Que el contrato valide un log demuestra que **ese log** cumple las reglas, pero no demuestra por sí solo que el servidor incluyó todas las entradas reales ni que no alteró su orden antes de presentarlo. Si el servidor puede inventar/omitir entradas, el contrato no puede detectar esa manipulación solo reproduciendo el lote.

Para el primer prototipo se puede aceptar explícitamente al servidor como árbitro y medir primero la viabilidad de la reproducción on-chain. Si el objetivo es reducir esa confianza, habrá que diseñar y probar autenticación/compromiso de las entradas y un mecanismo de disputa. Firmar cada acción o publicar cada lote también tiene costos y puede volver a introducir transacciones; no se asume aquí una solución todavía.

## Riesgo de tamaño y costo: hipótesis de laboratorio

Una partida entera en una sola transacción es una hipótesis, no una capacidad confirmada. El registro presentado como redeemer/datum y el costo de reproducirlo están limitados por el tamaño de transacción y el presupuesto de ejecución de Cardano. El primer experimento debe medir partidas progresivamente más largas en devnet/preprod y registrar bytes, unidades de ejecución, fees y tiempo de construcción.

No fragmentar el combate ni agregar un protocolo de disputas antes de medir el lote mínimo. Si una partida real no cabe o cuesta demasiado, revisar el modelo de log/estado y luego evaluar fragmentos con estados intermedios comprometidos; eso cambia el protocolo y debe especificarse antes de implementarlo.

## Fuera del primer experimento

- Transacción por movimiento/frame.
- Garantía de resistencia total a trampas sin protocolo de autenticidad/disputa.
- NFTs con propiedades dinámicas o metadatos externos usados como fuente de verdad.
- Matchmaking competitivo/persistente, ranking y economía de tokens. El matchmaking casual local está implementado y documentado en [matchmaking.md](matchmaking.md); queda fuera de este protocolo.
- Fondos en juego, garantía, liquidación y tribunal: su diseño inicial está en [funds-in-play.md](funds-in-play.md), pero aún no está completo ni implementado.

## Pendientes para una validación completa

1. ¿Cómo se vincula el log a los jugadores y se detecta omisión/alteración de acciones?
2. ¿Cuál es la representación mínima y determinista del estado inicial y de cada intención?
3. ¿Qué duración/tamaño de partida puede reproducirse y cuál es el costo máximo aceptable de validación?
4. ¿Qué identidad, autenticación y mecanismo de disputa se requieren para confiar en las declaraciones y entradas?

## Simulación local de laboratorio

`simulation/combat.mjs` es una referencia determinista local, no una regla normativa ni un validator. Usa 60 ticks/s (10.800 ticks) y un replay de estados de botones por jugador/tick; incluye movimiento/salto, defensa, KO/respawn, las variantes ligeras y pesadas de espada (neutral/lateral/abajo, suelo/aire) y un combo ligero de dos golpes tras confirmar el primero. Los números de `LAB` son hipótesis descartables. No incluye otros perfiles de arma, proyectiles, autenticación de entradas ni liquidación on-chain; todavía no hay prueba de equivalencia estado por estado con Go.

## Plan de laboratorio

1. Especificar cómo se comprometen los fondos y la garantía, cómo se confirma bilateralmente el resultado y qué ocurre ante timeout o tribunal.
2. Alinear una simulación de referencia con el combate real y añadir tests deterministas antes de trasladar reglas a Aiken.
3. Medir tamaño y costo de replay con registros crecientes en Yaci; confirmar cualquier soporte de red pública en preprod.
4. Con esos resultados, decidir si validar el resultado completo es viable y cerrar reglas de autenticidad, fallos y disputa.
