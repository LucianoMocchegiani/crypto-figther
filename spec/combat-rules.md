# Reglas de combate: propuesta V0

> Documento de diseño, no describe todavía reglas normativas ni toda la implementación del prototipo. Conserva las propuestas originales del modelo de combate, arena y acciones.

## Modelo de combate: propuesta para el primer experimento

- El cliente envía solo eventos ordenados `press`/`release` de botones lógicos (`left`, `right`, `jump`, `down`, `light`, `heavy`, `defense`). No envía coordenadas, daño, impactos ni combos resueltos. El servidor asigna el tick y es autoritativo.
- La simulación usa ticks y coordenadas enteras discretizadas; el movimiento actualiza unidades por tick, no teletransporta entre casillas. El frontend interpola los estados que devuelve el servidor.
- Primera arena propia, inspirada en Brawlhalla: plataforma principal y plataforma superior semisólida. Se incluye salto, movimiento y ataques en el aire, además de caída y recuperación. `down` agacha; combinado con `light` selecciona el ataque hacia abajo.
- `light` ejecuta un ataque ligero neutral/lateral/abajo según la dirección mantenida al presionar. Los combos emergen de ventanas de continuación definidas por el arma y de estados de recuperación/aturdimiento; una pulsación no ejecuta una cadena completa.
- `heavy` inicia carga al presionarse y ejecuta el ataque al soltarse, con carga limitada. Esto es una mecánica propia, no el mismo esquema de ataques de Brawlhalla.
- Cada ataque se describe con startup, ticks activos, recuperación, alcance/hitbox, daño, empuje, cooldown y reglas de continuación. El servidor resuelve intersecciones de hitbox/hurtbox; el cliente solo anima el resultado.
- El movimiento base es propiedad del personaje en esta primera versión; las armas modifican su perfil de ataque, no la velocidad de desplazamiento. Si se agrega modificador de locomoción, será una regla explícita y versionada.
- Los perfiles iniciales son arco, espada a una mano, martillo a dos manos, hacha a dos manos y katars (dagas dobles). Son arquetipos propios inspirados en Brawlhalla, no una reproducción de sus armas/estadísticas.
- `defense` es una acción universal, común a todas las armas, con comportamiento evasivo inspirado en el dodge de Brawlhalla. Al activarla, cancela el ataque/carga, la cadena y el hitstun actuales; durante la evasión otorga movimiento e invulnerabilidad breves. En el aire, el personaje sigue en el aire —no aterriza ni teletransporta— y recupera los saltos aéreos disponibles. Al terminar la evasión puede volver a actuar; la defensa entra en cooldown y no lo reinicia al activarse. Al aterrizar también se restauran los saltos. No reinicia daño ni stocks. Restaurar saltos con la defensa es una regla propia; duraciones y condiciones quedan por calibrar.
- El estado y las reglas deben ser deterministas y expresables con aritmética entera/fija: velocidades, límites del escenario, cooldowns, hitboxes, daño acumulado, fuerza de knockback, stocks y desempate/fin de partida.
- La regla/versión del combate y el perfil del arma deben estar identificados de forma verificable. No asumir que el contrato puede confiar en metadatos alojados fuera de Cardano.
- El NFT identifica o habilita un perfil de arma; por sí solo no prueba que una intención sea válida ni que un golpe haya ocurrido.

### Arena V0: arena propia inspirada en Brawlhalla

Tomamos ideas de Brawlhalla, pero la arena es propia: una plataforma principal plana y una plataforma angosta arriba, semisólida. La geometría será abstracta y reducida a coordenadas enteras; no copiamos mapas, medidas ni física del juego original. [Referencia de inspiración: Brawlhaven](https://brawlhalla.wiki.gg/wiki/Brawlhaven).

- El escenario es 2D, simétrico y sin paredes laterales. La plataforma principal es sólida; la superior se puede atravesar desde abajo y sostiene al personaje al caer desde arriba.
- El servidor simula gravedad y salto por tick. Se permite un salto desde el suelo y un salto adicional en el aire; aterrizar restaura ambos. La defensa aérea restaura el salto aéreo, pero no su propio cooldown. Hay control horizontal en el aire y mantener `down` acelera la caída; saltos de pared quedan fuera de V0. Saltar no teletransporta, y la plataforma superior se puede atravesar desde abajo.
- Salir de la plataforma no elimina inmediatamente: se puede recuperar mientras el personaje siga dentro de la zona de combate. Cruzar el blast zone inferior o lateral cuenta como KO y consume un stock.
- Cada jugador empieza con 3 stocks. Si conserva stocks después del KO, reaparece en su zona asignada con el daño acumulado reiniciado y una ventana temporal de invulnerabilidad. La duración de esa protección queda por calibrar y forma parte de la versión de reglas.
- Al iniciar la partida se sortea qué jugador ocupa la zona izquierda y cuál la derecha; esa asignación se fija en el estado inicial y se conserva al reaparecer. El mecanismo de sorteo verificable queda pendiente.
- La partida dura 3 minutos. Al agotarse el tiempo gana quien conserve más stocks; si empatan, gana quien tenga menos daño acumulado; si también empatan, la partida termina en empate.
- Si ambos jugadores pierden su último stock en el mismo tick, la partida termina en empate; si aún tienen stocks, ambos reaparecen y la partida continúa.
- Se puede atacar en suelo y en el aire; cada movimiento define en qué estado puede ejecutarse. El jugador puede desplazarse horizontalmente en el aire para volver a la plataforma.
- La arena, las plataformas, los blast zones, las zonas de respawn y la asignación inicial de lados forman parte de la versión de reglas fijada antes del escrow. Las coordenadas propuestas son geometría abstracta del juego, no las coordenadas de pantalla.

Geometría candidata para el primer test (unidades enteras; ajustable al calibrar): plataforma principal `x=[-6, 6]` en `y=0`; plataforma semisólida superior `x=[-1, 1]` en `y=2`; blast zone si el centro del personaje cruza `y=-5` o `x<-10` / `x>10`. Las zonas de aparición son `(-3,0)` y `(3,0)`; el sorteo inicial asigna un jugador a cada una y esa asignación persiste en cada respawn. El ancho de personajes/hitboxes y la tolerancia de aterrizaje se definirán en la simulación.

#### Daño acumulado, stocks (vidas) y KO

En Brawlhalla, el daño acumulado no es una barra de vida que disminuye: sube al recibir golpes y, cuanto mayor es, más lejos lo lanzan los ataques. Los **stocks** son las vidas disponibles. En nuestro prototipo, cada jugador empieza con 3 stocks; `damage` acumulado y `stocks` son valores separados. Cada impacto suma daño y calcula el knockback con una función determinista del daño de la víctima y la fuerza del ataque. El KO ocurre al salir del blast zone y consume un stock. Si quedan stocks, el personaje reaparece en su zona asignada con daño reiniciado y una ventana temporal de invulnerabilidad. Si ambos pierden su último stock en el mismo tick, la partida termina en empate; si no, cada jugador pierde un stock y la partida continúa. La fórmula de knockback, sus límites y la duración de invulnerabilidad quedan por calibrar.

Referencia: [Attacks — Official Brawlhalla Wiki](https://brawlhalla.wiki.gg/wiki/Attacks) describe cómo aumenta el knockback con el daño; [Stock — Official Brawlhalla Wiki](https://brawlhalla.wiki.gg/wiki/Stock) describe el modo por vidas/stock y respawn.

### Perfiles y movimientos candidatos (sin números)

Cada arma tendrá ataques ligeros y pesados que especifican sus variantes terrestres/aéreas (neutral/lateral/abajo), además de una defensa. No se fijan todavía frames, coordenadas, daño ni valores de carga; se calibran con una simulación de referencia y pruebas de juego. Las habilidades únicas de NFT quedan fuera de este experimento.

Esto concreta la identidad de cada arma, no sus valores finales. Cada ataque causa como máximo un impacto; los combos son ataques sucesivos iniciados por nuevas entradas del jugador, no varios golpes automáticos de una pulsación.

| Arma | Ligero neutral | Ligero lateral | Ligero abajo | Pesado cargable |
|---|---|---|---|---|
| Arco | Flecha recta de alcance medio. | Disparo con avance corto del personaje. | Flecha dirigida hacia abajo. | Flecha más lenta, de mayor alcance/impacto según carga. |
| Espada | Ver el perfil V0 propuesto abajo. | Ver el perfil V0 propuesto abajo. | Ver el perfil V0 propuesto abajo. | Ver el perfil V0 propuesto abajo. |
| Martillo | Golpe vertical sobre el personaje. | Barrido frontal lento y amplio. | Golpe bajo con recuperación larga. | Golpe lento de gran empuje y área. |
| Hacha | Tajo vertical de alcance medio. | Barrido horizontal amplio. | Barrido bajo. | Tajo amplio con más alcance/impacto según carga. |
| Katars (dagas dobles) | Golpe corto y rápido. | Golpe que avanza y abre continuación. | Barrido bajo rápido. | Embestida de corto alcance y alto compromiso. |

#### Perfil V0 propuesto: espada

La espada toma de Brawlhalla la organización de ataques ligeros por dirección y por estado (suelo/aire), no sus frames ni sus hitboxes. Los movimientos de abajo son propuestas propias; cada golpe hace como máximo un impacto.

| Entrada | En suelo | En el aire |
|---|---|---|
| `light` neutral | Tajo diagonal ascendente, útil contra rivales que se acercan por arriba. | Tajo circular cercano alrededor del personaje. |
| `light` lateral | Tajo horizontal con avance corto. | Tajo hacia delante, con alcance moderado y sin avance automático. |
| `light` abajo | Barrido bajo de corto alcance. | Tajo descendente para castigar oponentes debajo. |
| `heavy` neutral | Tajo vertical comprometido, con buen alcance hacia arriba. | Giro amplio alrededor del personaje. |
| `heavy` lateral | Embestida con tajo frontal. | Tajo frontal comprometido. |
| `heavy` abajo | Barrido amplio a ras del suelo. | Golpe descendente con empuje hacia abajo. |

`heavy` conserva la carga al mantener y ejecutar al soltar definida arriba; la dirección y estado (suelo/aire) al soltar eligen una de estas seis variantes. La carga solo modifica parámetros que la versión de reglas declare; no se agregan efectos ni valores implícitos.

Como rutas de combo para investigar, no garantizadas: `light abajo` en suelo → salto + `light lateral` o `light neutral` en aire; y `light lateral` en suelo → `light abajo` en suelo. Solo se habilitan como enlaces si la simulación confirma ventanas y posibilidad de escape; no se copian valores de Brawlhalla. Esto obliga a que una continuación pueda incluir `jump`, no solo otro `light`.

Referencia de inspiración: [movimientos de espada](https://brawlhalla-archive.fandom.com/wiki/Sword) y [ejemplos de combos](https://www.bluestacks.com/blog/game-guides/brawlhalla/bh-combos-guide-en.html). No son valores normativos de nuestro juego.

La acción `defense` es común a todas las armas y se define como evasión tipo dodge; no es un movimiento propio de cada perfil.

El arco introduce proyectiles y, por tanto, un estado adicional que el servidor debe simular (posición, avance, colisión y expiración). Para el primer test de reglas, conviene validar primero las cuatro armas cuerpo a cuerpo; el arco entra después con un proyectil lineal de trayectoria fija y un solo impacto. Los nombres/descripciones son roles de diseño, no animaciones ni cifras cerradas.

### Tiempos de ataque y aturdimiento

- **Startup (preparación):** ticks desde que empieza el ataque hasta que su hitbox puede golpear.
- **Activo:** ticks en los que el hitbox puede conectar.
- **Recovery (recuperación):** ticks posteriores a la fase activa durante los que el atacante aún no puede iniciar ciertas acciones; las cancelaciones permitidas son reglas explícitas del movimiento.
- **Hitstun (aturdimiento por impacto):** ticks durante los que quien recibió el golpe tiene su control limitado. Cada ataque define su duración; el daño acumulado afecta el knockback, no determina por sí solo el hitstun.

### Orden provisional de resolución por tick

En cada tick se resuelven ambos jugadores en conjunto, para que el orden interno no favorezca a uno:

1. Aplicar las entradas de ambos jugadores.
2. Resolver primero las defensas válidas: cancelar ataque/carga/combo e hitstun, iniciar evasión y restaurar los saltos aéreos, sin reiniciar el cooldown de defensa. La evasión puede evitar impactos de este mismo tick.
3. Iniciar las demás acciones válidas, incluidos saltos y ataques.
4. Actualizar movimiento, gravedad y desplazamiento.
5. Resolver aterrizajes y plataformas; aterrizar restaura los saltos.
6. Detectar impactos de todos los ataques activos contra las posiciones de ambos personajes.
7. Agrupar impactos simultáneos y aplicar daño, hitstun y knockback. Estos efectos sobre el movimiento se aplican desde el tick siguiente.
8. Comprobar KO/respawn y, al final, el límite de tiempo y el resultado.

Este orden queda aceptado como base provisional de la simulación y deberá versionarse antes de validar partidas. Falta fijar cuándo avanzan exactamente startup, fase activa, recovery, hitstun, cooldowns y duración de evasión respecto de estas fases.

### Reglas de entrada y combo candidatas

- El servidor procesa un conjunto ordenado de eventos `press`/`release` por tick; el orden se fija con el número de secuencia recibido. Si dos botones cambian en el mismo tick, primero se aplica el conjunto de cambios y luego se evalúa el ataque.

**End**: previous Git status revealed README and spec README modifications, don't touch. Need validate diff check, inspect diff specific file, markdown maybe git diff --check doesn't include untracked! git diff --check won't include untracked. Can use script maybe check trailing whitespace and code fences. Need accurately say. Run git diff? untracked won't show. Could use Python script read file detect trailing whitespace and fence count, then maybe no tests because doc. Also run status to ensure. Use shell commands safe. Could use python. Also mention change doc untracked existing and preexisting modifications. Validate relevant excerpt. Read lines 100 onwards plus run script. This is an addition to untracked file, and user owns untracked state don't overwrite? We already edited. Local file existed untracked, but that's user's content and edit targeted. Good. Need maybe no full simulation. User only approved rule. We should report it added. Verify scratch. Run python lint checks and read. Also git diff check can't include untracked; custom. Run terminal and read. Could parallel. be mindful user requests complete task and update. Add maybe no commit. Let's verify. get diff? Untracked no git diff. contents read. checks via python. Use command Python output trailing whitespace count, fenced code backticks balanced. Also git status. Parallel. **Note risk that they want this implemented? The agreed subject was order; update doc appropriate.** Need not create objective. No. Let's verify. **Calls**. gz. Use multi tool parallel. Affirms write result. We'll run. Metadata. Use shell python robust windows. command python -c. simpler. `python -c - `light` elige neutral, lateral o abajo a partir de las direcciones activas en el tick de `press`; abajo tiene prioridad sobre izquierda/derecha. La orientación (`facing`) solo cambia al moverse horizontalmente, no por mirar una dirección momentáneamente.
- Cada ataque tiene estados `startup`, `active` y `recovery`. Propuesta de combo V0: una pulsación nueva de `light` inicia el ataque; si conecta, solo permite los enlaces declarados por el perfil y dentro de su ventana (pueden incluir `jump` antes de un ligero aéreo). Si falla, no se cancela la recuperación. El rival entra en `hitstun`; la cadena es un combo verdadero solo si el siguiente impacto ocurre antes de que el rival pueda actuar/defender. No hay golpes automáticos ni secuencias garantizadas por definición. Los tests deben marcar como escapables las cadenas donde el rival recupera antes del impacto siguiente.
- `heavy press` inicia la carga; `heavy release` ejecuta el movimiento usando los ticks cargados, limitado por un máximo. Dirección y carga se muestrean al soltar. Falta definir si recibir un golpe cancela la carga; propuesta: sí.
- `defense press` activa la evasión universal tipo dodge: cancela ataque/carga/combo e hitstun, da movimiento e invulnerabilidad breves y entra en cooldown. Si se activa en el aire, el personaje permanece en el aire y recupera sus saltos disponibles; no cambia de posición vertical ni se considera aterrizado. Al terminar la evasión puede volver a actuar. Aterrizar también restaura los saltos; ninguna de estas restauraciones reinicia el cooldown de defensa. No borra daño ni stocks y no se puede mantener indefinidamente. Restaurar saltos con defensa es una regla propia inspirada en Brawlhalla, no una afirmación de que el dodge por sí solo los restaure allí. Duración, cooldown y condiciones exactas quedan por calibrar.

La simulación usa coordenadas enteras de precisión fija, no casillas de tablero: movimiento y hitboxes pueden ocupar fracciones representadas como enteros escalados. Los ticks determinan el tiempo; el frontend interpola estados para animarlos. La escala, duración del tick, velocidad y límites de arena siguen pendientes de calibración.

### Referencia de diseño (Brawlhalla)

Brawlhalla organiza ataques ligeros por arma y dirección; los pesados/signatures dependen del personaje y del arma, y pueden cargarse al mantener el botón. El dodge es una mecánica general. Usaremos esas ideas como referencia, no sus valores ni su catálogo exacto: [Attacks](https://brawlhalla.wiki.gg/wiki/Attacks), [Weapons](https://brawlhalla.wiki.gg/wiki/Weapons). Nuestro modelo de armas sin personaje/leyenda y los efectos de carga son adaptaciones propias; la defensa es una evasión común inspirada en el dodge.

**Pendiente de validar en el laboratorio:** si el arco/proyectil y la evasión universal caben en el presupuesto de simulación; ventanas y orden exacto de resolución por tick; perfiles de movimiento y ataques; y equilibrio de las cinco armas.

**Riesgo de alcance:** una tabla completa de 5 armas × 3 ataques ligeros + ataque pesado cargable equivale a 20 movimientos antes de contar combos; la defensa evasiva es una acción común adicional. Conviene probar primero un perfil de cada arquetipo en el simulador y no fijar números hasta medirlo.
