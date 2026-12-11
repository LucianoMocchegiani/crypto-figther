# Diseño: registro de resultados y posible validación por lote

> Borrador de laboratorio, no implementado ni listo para escribir validators. La primera prueba acordada no tiene apuestas ni escrow; registrar declaraciones no equivale a verificar el combate.

## Objetivo

Mantener las peleas fluidas fuera de la cadena y estudiar cómo registrar el resultado en Cardano sin publicar los 10.800 ticks de la partida. La conexión CIP-30 y sus límites están en [wallet.md](wallet.md).

La primera prueba propuesta es que cada jugador publique una declaración propia del resultado, en una transacción separada que paga su fee de red. Esto registra el acuerdo si ambas declaraciones coinciden, pero no prueba que el servidor haya incluido correctamente las acciones ni que el resultado sea válido. La validación determinista del combate es una etapa posterior por diseñar y medir; no hay apuestas ni liquidación en el alcance inicial.

## Actores y componentes

- **Jugadores:** conectarán wallet para publicar cada uno su declaración de resultado; la conexión inicial no firma ni transmite la dirección al servidor.
- **Frontend:** envía intenciones por WebSocket y renderiza el estado comunicado por el servidor.
- **Servidor de partida:** ordena las entradas, mantiene la simulación en vivo y prepara el registro candidato.
- **Cardano:** recibe las dos declaraciones en transacciones separadas, cuyos fees paga cada jugador. La cadena registra esas declaraciones; no verifica por sí sola el combate.
- **Validator futuro:** podría reproducir un registro determinista si el tamaño, el costo y el modelo de confianza resultan viables. No hay escrow ni validator de partidas implementado.

## Experimento inicial acordado (no implementado)

1. Ambos jugadores terminan una partida off-chain bajo un identificador y una versión de reglas comunes.
2. Cada jugador prepara y envía su propia declaración del resultado, en una transacción separada; cada uno paga su propio fee de red.
3. Comparar las declaraciones permite detectar desacuerdo, pero dos declaraciones coincidentes solo prueban que ambos publicaron esos datos. No prueban que el servidor simuló la pelea correctamente.
4. No se bloquean fondos, no hay apuesta, escrow, comisión del juego ni payout.

El formato de la declaración, la forma de comprometer el registro y el mecanismo para asociar ambas transacciones siguen pendientes de diseño.

## Validación completa propuesta (etapa futura)

1. Fijar un identificador de partida, versión de reglas y estado inicial determinista.
2. Jugar en el servidor por WebSocket; Cardano no participa en cada frame ni movimiento.
3. Presentar un registro compacto de intenciones.
4. Un validator reproduce las reglas y deriva el resultado. Esto solo se implementará si el replay cabe en límites de tamaño y ejecución y se resuelve cómo detectar omisiones o alteraciones del servidor.
5. Cualquier liquidación económica se especificaría aparte; está fuera del alcance acordado actualmente.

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
- Apuestas, escrow, comisiones del juego y premios; no forman parte del experimento inicial.

## Preguntas que bloquean la especificación implementable

1. ¿Qué campos y formato mínimo contendrá cada declaración y cómo se vinculan entre sí las dos transacciones?
2. ¿Qué significa el resultado ante desconexión, abandono o falta de una declaración?
3. ¿Cómo se vincula el log a los jugadores y se detecta omisión/alteración de acciones?
4. ¿Cuál es la representación mínima y determinista del estado inicial y de cada intención?
5. ¿Qué duración/tamaño de partida puede reproducirse y cuál es el costo máximo aceptable de validación?
6. ¿Qué identidad/firma se requerirá para confiar en las declaraciones y distinguir jugadores de direcciones arbitrarias?

## Simulación local de laboratorio

`simulation/combat.mjs` es una referencia determinista local, no una regla normativa ni un validator. Usa 60 ticks/s (10.800 ticks) y un replay de estados de botones por jugador/tick; incluye movimiento/salto, defensa, KO/respawn y un solo ataque ligero neutral de espada. Los números de `LAB` son hipótesis descartables. No incluye ataques pesados, perfiles completos, proyectiles, autenticación de entradas ni liquidación on-chain.

## Plan de laboratorio

1. Definir el formato y mecanismo para vincular dos declaraciones independientes de resultado.
2. Probar en Yaci que cada jugador pueda publicar su declaración y pagar su propia transacción.
3. Alinear una simulación de referencia con el combate real y añadir tests deterministas antes de trasladar reglas a Aiken.
4. Medir tamaño y costo de replay con registros crecientes en Yaci; confirmar cualquier soporte de red pública en preprod.
5. Con esos resultados, decidir si validar el resultado completo es viable y cerrar reglas de autenticidad, fallos y disputa.
