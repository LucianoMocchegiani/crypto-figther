# Registro de resultados y posible validación por lote

> El combate continúa ejecutándose off-chain. El modo on-chain configura funding y settlement decidido por el servidor para Preprod y conserva Yaci local para desarrollo; la Preprod end-to-end aún no está verificada. El contrato fija los destinos en los jugadores y permite refund completo tras timeout. No hay claims de jugadores ni tribunal. Es un prototipo no auditado: solo tADA, nunca ADA real ni Mainnet.

## Objetivo

Mantener las peleas casuales fuera de la cadena y diseñar un modo separado de peleas on-chain con fondos en juego. La conexión CIP-30 y sus límites están en [wallet.md](wallet.md).

El servidor calcula el resultado de combate y, para el MVP, es la autoridad para decidir el ganador; luego su worker firma y envía la transacción de settlement. El contrato garantiza los importes y destinos, no la justicia del resultado. La clave del operador puede usarse indebidamente para favorecer a un jugador y se acepta ese riesgo de confianza mientras no exista un tribunal.

## Actores y componentes

- **Jugadores:** invitados y wallets comparten el matchmaking casual; la cola on-chain de prueba exige una wallet testnet autenticada.
- **Frontend:** separa modos, firma el desafío CIP-30 para entrar a salas on-chain, presenta el resultado del servidor y permite pedir refund al vencer el plazo.
- **Servidor de partida:** valida el modo, autentica la clave de pago antes del matchmaking, separa salas y rechaza que una clave ocupe ambos puestos.
- **Cardano:** no participa en la simulación. Mantiene el escrow y valida settlement/refund; no verifica las acciones ni la justicia del combate.
- **Aiken/off-chain:** `on-chain/validators/match_escrow.ak` parametriza una clave autorizada de settlement y valida plazos/payouts; `off-chain/src/match-escrow.ts` construye funding, settlement del servidor y refund permissionless.

## Modo on-chain Preprod y settlement

El lobby ofrece salas `onchain` separadas y solo permite entrar tras conectar wallet testnet y firmar el desafío descrito en [wallet.md](wallet.md). Los jugadores depositan 3 ADA cada uno; el combate no empieza hasta que el servidor comprueba ambos depósitos confirmados. Casual no transmite identidad ni comparte ese flujo económico.

Al terminar el combate, el servidor intenta enviar el settlement desde el worker con su wallet dedicada. El validator requiere la firma de esa clave fijada en el script, paga solo a los dos destinos del datum y devuelve íntegramente las garantías; cualquiera puede devolver ambos depósitos después del plazo si el servidor no liquida. La key hash es pública y debe coincidir entre el worker y el build del frontend; la mnemonic permanece solo como secreto del servidor. No hay tribunal: el operador decide el ganador y el contrato no puede verificar que el combate fue justo.

## Validación completa propuesta (etapa futura)

1. Fijar un identificador de partida, versión de reglas y estado inicial determinista.
2. Jugar en el servidor por WebSocket; Cardano no participa en cada frame ni movimiento.
3. Presentar un registro compacto de intenciones.
4. Un validator reproduce las reglas y deriva el resultado. Esto solo se implementará si el replay cabe en límites de tamaño y ejecución y se resuelve cómo detectar omisiones o alteraciones del servidor.
5. El diseño de fases y liquidación de fondos en juego está registrado en [funds-in-play.md](funds-in-play.md); sus decisiones abiertas deben cerrarse antes de habilitar depósitos en Preprod.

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
- Tribunal o validación trustless del resultado: el escrow y settlement MVP Preprod/Yaci están descritos en [funds-in-play.md](funds-in-play.md), pero dependen de la decisión del servidor y no prueban la justicia del combate.

## Pendientes para una validación completa

1. ¿Cómo se vincula el log a los jugadores y se detecta omisión/alteración de acciones?
2. ¿Cuál es la representación mínima y determinista del estado inicial y de cada intención?
3. ¿Qué duración/tamaño de partida puede reproducirse y cuál es el costo máximo aceptable de validación?
4. ¿Qué identidad, autenticación y mecanismo de disputa se requieren para confiar en las declaraciones y entradas?

## Simulación local de laboratorio

`simulation/combat.mjs` es una referencia determinista local, no una regla normativa ni un validator. Usa 60 ticks/s (10.800 ticks) y un replay de estados de botones por jugador/tick; incluye movimiento/salto, defensa, KO/respawn, las variantes ligeras y pesadas de espada (neutral/lateral/abajo, suelo/aire) y un combo ligero de dos golpes tras confirmar el primero. Los números de `LAB` son hipótesis descartables. No incluye otros perfiles de arma, proyectiles, autenticación de entradas ni liquidación on-chain; todavía no hay prueba de equivalencia estado por estado con Go.

## Plan de laboratorio

1. Si se requiere reducir la confianza en el servidor, diseñar autenticidad de acciones y disputa aparte del settlement MVP descrito en `funds-in-play.md`.
2. Alinear una simulación de referencia con el combate real y añadir tests deterministas antes de trasladar reglas a Aiken.
3. Medir tamaño y costo de replay con registros crecientes en Yaci; medir también fees y confirmación en Preprod.
4. Con esos resultados, decidir si validar el resultado completo es viable y cerrar reglas de autenticidad, fallos y disputa.
