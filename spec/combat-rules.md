# Reglas de combate: propuesta V0

> Documento de diseño, no describe todavía reglas normativas ni toda la implementación del prototipo. Conserva las propuestas originales del modelo de combate, arena y acciones.

## Modelo de combate: propuesta para el primer experimento

- El cliente envía por tick el estado de `move` (-1/0/1) y de los botones lógicos (`jump`, `down`, `light`, `heavy`, `defense`). El servidor detecta las pulsaciones comparando estados consecutivos, asigna el tick y es autoritativo; el cliente no envía coordenadas, daño ni impactos resueltos.
- La simulación usa ticks y coordenadas enteras discretizadas; el movimiento actualiza unidades por tick, no teletransporta entre casillas. El frontend interpola los estados que devuelve el servidor y ajusta verticalmente la cámara para mantener visibles a ambos personajes y la arena; esto no altera las reglas ni los límites del combate.
- Primera arena propia, inspirada en Brawlhalla: plataforma principal y plataforma superior semisólida. Se incluye salto, movimiento y ataques en el aire, además de caída y recuperación. `down` agacha; combinado con `light` selecciona el ataque hacia abajo.
- En la primera versión jugable se implementa solo espada, con un combo corto de dos ligeros y sin proyectiles. `light` inicia un golpe por pulsación; si conecta, una nueva pulsación dentro de los cinco ticks siguientes puede cancelar la recuperación y ejecutar un único segundo ligero que lanza al rival hacia arriba. Fallar no habilita la continuación, el segundo golpe no abre otra y mantener el botón no repite ni almacena ataques. Abajo tiene prioridad, el movimiento horizontal selecciona lateral y sin dirección se usa neutral.
- `heavy` inicia carga al presionarse y ejecuta al soltarse, hasta 60 ticks. Dirección y estado suelo/aire se muestrean al soltar. Esto es una mecánica propia, no el mismo esquema de ataques de Brawlhalla.
- Cada golpe define startup, activo, recuperación, hitbox y daño. El servidor resuelve hitboxes deterministas; la carga del pesado escala daño y empuje; los valores de combate siguen siendo provisionales.
- El movimiento base es propiedad del personaje en esta primera versión; las armas modifican su perfil de ataque, no la velocidad de desplazamiento. La velocidad horizontal base actual es 225 unidades por tick (antes 240), un ajuste leve y provisional; si se agrega modificador de locomoción, será una regla explícita y versionada.
- Los perfiles iniciales son arco, espada a una mano, martillo a dos manos, hacha a dos manos y katars (dagas dobles). Son arquetipos propios inspirados en Brawlhalla, no una reproducción de sus armas/estadísticas.
- `defense` es una acción universal, común a todas las armas, con comportamiento evasivo inspirado en el dodge de Brawlhalla. Al activarla, cancela el ataque/carga y el hitstun actuales; durante la evasión otorga movimiento e invulnerabilidad breves. En el aire, el personaje sigue en el aire —no aterriza ni teletransporta— y recupera los saltos aéreos disponibles. Al terminar la evasión puede volver a actuar; la defensa entra en cooldown y no lo reinicia al activarse. Al aterrizar también se restauran los saltos. No reinicia daño ni stocks. Restaurar saltos con la defensa es una regla propia; duraciones y condiciones quedan por calibrar.
- El estado y las reglas deben ser deterministas y expresables con aritmética entera/fija: velocidades, límites del escenario, cooldowns, hitboxes, daño acumulado, fuerza de knockback, stocks y desempate/fin de partida.
- La regla/versión del combate y el perfil del arma deben estar identificados de forma verificable. No asumir que el contrato puede confiar en metadatos alojados fuera de Cardano.
- El NFT identifica o habilita un perfil de arma; por sí solo no prueba que una intención sea válida ni que un golpe haya ocurrido.

### Arena V0: arena propia inspirada en Brawlhalla

Tomamos ideas de Brawlhalla, pero la arena es propia: una plataforma principal plana y una plataforma angosta arriba, semisólida. La geometría será abstracta y reducida a coordenadas enteras; no copiamos mapas, medidas ni física del juego original. [Referencia de inspiración: Brawlhaven](https://brawlhalla.wiki.gg/wiki/Brawlhaven).

- El escenario es 2D, simétrico y sin paredes laterales. La plataforma principal es sólida; la superior se puede atravesar desde abajo y sostiene al personaje al caer desde arriba.
- El servidor simula gravedad y salto por tick. Se permite un salto desde el suelo y un salto adicional en el aire; aterrizar restaura ambos. La defensa aérea restaura el salto aéreo, pero no su propio cooldown. Hay control horizontal en el aire y mantener `down` acelera la caída; saltos de pared quedan fuera de V0. Saltar no teletransporta, la plataforma superior se puede atravesar desde abajo y al salir de los límites de la plataforma que sostiene al personaje comienza a caer.
- Salir de la plataforma no elimina inmediatamente: se puede recuperar mientras el personaje siga dentro de la zona de combate. Cruzar el blast zone inferior o lateral cuenta como KO y consume un stock.
- Cada jugador empieza con 3 stocks. Si conserva stocks después del KO, reaparece en su zona asignada con el daño acumulado reiniciado y una ventana temporal de invulnerabilidad. La duración de esa protección queda por calibrar y forma parte de la versión de reglas.
- Al iniciar la partida se sortea qué jugador ocupa la zona izquierda y cuál la derecha; esa asignación se fija en el estado inicial y se conserva al reaparecer. El mecanismo de sorteo verificable queda pendiente.
- La partida dura 3 minutos. Al agotarse el tiempo gana quien conserve más stocks; si empatan, gana quien tenga menos daño acumulado; si también empatan, la partida termina en empate.
- Si ambos jugadores pierden su último stock en el mismo tick, la partida termina en empate; si aún tienen stocks, ambos reaparecen y la partida continúa.
- Se puede atacar en suelo y en el aire; cada movimiento define en qué estado puede ejecutarse. El jugador puede desplazarse horizontalmente en el aire para volver a la plataforma.
- La arena, las plataformas, los blast zones, las zonas de respawn y la asignación inicial de lados forman parte de la versión de reglas fijada antes del escrow. Las coordenadas propuestas son geometría abstracta del juego, no las coordenadas de pantalla.

Geometría candidata para el primer test (unidades enteras; ajustable al calibrar): plataforma principal `x=[-6, 6]` en `y=0`; plataforma semisólida superior `x=[-1, 1]` en `y=2`; blast zone si el centro del personaje cruza `y=-10` o `x<-10` / `x>10`. Las zonas de aparición son `(-3,0)` y `(3,0)`; el sorteo inicial asigna un jugador a cada una y esa asignación persiste en cada respawn. El ancho de personajes/hitboxes y la tolerancia de aterrizaje se definirán en la simulación.

#### Daño acumulado, stocks (vidas) y KO

En Brawlhalla, el daño acumulado no es una barra de vida que disminuye: sube al recibir golpes y, cuanto mayor es, más lejos lo lanzan los ataques. Los **stocks** son las vidas disponibles. En nuestro prototipo, cada jugador empieza con 3 stocks; `damage` acumulado y `stocks` son valores separados. Cada impacto suma daño y calcula el knockback con una función determinista del daño de la víctima y la fuerza del ataque. El KO ocurre al salir del blast zone y consume un stock. Si quedan stocks, el personaje reaparece en su zona asignada con daño reiniciado y una ventana temporal de invulnerabilidad. Si ambos pierden su último stock en el mismo tick, la partida termina en empate; si no, cada jugador pierde un stock y la partida continúa. La fórmula de knockback, sus límites y la duración de invulnerabilidad quedan por calibrar.

Referencia: [Attacks — Official Brawlhalla Wiki](https://brawlhalla.wiki.gg/wiki/Attacks) describe cómo aumenta el knockback con el daño; [Stock — Official Brawlhalla Wiki](https://brawlhalla.wiki.gg/wiki/Stock) describe el modo por vidas/stock y respawn.

### Perfiles y movimientos candidatos

La primera versión jugable implementa el perfil de espada, con variantes terrestres/aéreas neutral/lateral/abajo para ligeros y pesados, el combo ligero de dos golpes y la defensa común. Los otros cuatro perfiles, combos para otras armas, proyectiles y habilidades NFT quedan fuera de este alcance.

Cada ataque de espada causa como máximo un impacto por pulsación. Si el primer ligero conecta, una pulsación nueva dentro de los cinco ticks siguientes cancela su recuperación y habilita un solo ligero de continuación; fallar, dejar expirar la ventana o activar defensa con el atacante cierra la oportunidad. El rival puede esquivar el seguimiento con su defensa disponible. El segundo ligero no abre otra continuación. No se almacenan entradas. Los parámetros numéricos y las hitboxes siguientes son valores iniciales de laboratorio, no balance final.

| Arma | Ligero neutral | Ligero lateral | Ligero abajo | Pesado cargable |
|---|---|---|---|---|
| Arco | Flecha recta de alcance medio. | Disparo con avance corto del personaje. | Flecha dirigida hacia abajo. | Flecha más lenta, de mayor alcance/impacto según carga. |
| Espada | Ver el perfil V0 propuesto abajo. | Ver el perfil V0 propuesto abajo. | Ver el perfil V0 propuesto abajo. | Ver el perfil V0 propuesto abajo. |
| Martillo | Golpe vertical sobre el personaje. | Barrido frontal lento y amplio. | Golpe bajo con recuperación larga. | Golpe lento de gran empuje y área. |
| Hacha | Tajo vertical de alcance medio. | Barrido horizontal amplio. | Barrido bajo. | Tajo amplio con más alcance/impacto según carga. |
| Katars (dagas dobles) | Golpe corto y rápido. | Golpe que avanza y abre continuación. | Barrido bajo rápido. | Embestida de corto alcance y alto compromiso. |

#### Perfil V0 implementado: espada

La espada usa variantes por dirección y estado (suelo/aire), sin copiar frames ni hitboxes de Brawlhalla. Al iniciar un ataque, se captura su orientación: el movimiento horizontal indica el lado al que mira; sin movimiento se conserva la orientación actual. `down` tiene prioridad para elegir la variante, aunque haya movimiento horizontal.

| Entrada | En suelo | En el aire |
|---|---|---|
| `light` neutral | Tajo diagonal ascendente. | Tajo circular cercano. |
| `light` lateral | Tajo horizontal de mayor alcance. | Tajo frontal de alcance medio. |
| `light` abajo | Barrido bajo. | Tajo descendente. |
| `heavy` neutral | Tajo vertical comprometido. | Giro amplio. |
| `heavy` lateral | Embestida con tajo frontal. | Tajo frontal comprometido. |
| `heavy` abajo | Barrido amplio a ras del suelo. | Golpe descendente. |

Las hitboxes se expresan respecto del centro del atacante: `dx = (x objetivo - x atacante) × orientación capturada`, `dy = y objetivo - y atacante`; los límites son inclusivos y están en unidades enteras de simulación.

| Variante | `dx` mínimo | `dx` máximo | `dy` mínimo | `dy` máximo |
|---|---:|---:|---:|---:|
| `light` neutral, suelo | 0 | 1.050 | -250 | 1.000 |
| `light` neutral, aire | -800 | 800 | -800 | 800 |
| `light` lateral, suelo | 0 | 1.300 | -350 | 350 |
| `light` lateral, aire | 0 | 1.100 | -500 | 500 |
| `light` abajo, suelo | -500 | 500 | -400 | 150 |
| `light` abajo, aire | 0 | 850 | -1.000 | 0 |
| `heavy` neutral, suelo | 0 | 1.200 | -250 | 1.400 |
| `heavy` neutral, aire | -1.050 | 1.050 | -1.050 | 1.050 |
| `heavy` lateral, suelo | 0 | 1.600 | -450 | 450 |
| `heavy` lateral, aire | 0 | 1.350 | -650 | 650 |
| `heavy` abajo, suelo | -750 | 750 | -700 | 200 |
| `heavy` abajo, aire | 0 | 1.000 | -1.400 | 0 |

Los ligeros usan startup/activo/recovery de 3/2/5 ticks; los pesados, 6/2/10 ticks. El daño ligero es 10. `heavy` captura dirección y estado al soltar, y su carga está limitada a 60 ticks. El daño es `14 + floor(carga / 12)`. El empuje horizontal ligero es `orientación × (20 + daño acumulado de la víctima tras el golpe × 5)`; el pesado usa `orientación × (300 + carga × 8 + daño acumulado tras el golpe × 5)`. Así, a daño inicial un ligero produce un derribo corto, el pesado ya empuja bastante sin carga y la carga máxima suma 480 unidades de fuerza. Más daño acumulado aumenta el empuje de ambos. No hay barra de vida: el daño acumulado representa la vulnerabilidad del personaje. El enfoque toma de Brawlhalla la fuerza variable por daño y por carga, pero las fórmulas y cifras son propias y provisionales, pendientes de calibración en juego.

El combo V0 es solo ligero→ligero: tras confirmar el primer impacto, una nueva pulsación dentro de cinco ticks cancela la recuperación; el segundo impacto termina la cadena y lanza al rival hacia arriba con una velocidad vertical inicial de `jumpSpeed` (300), el doble del impulso vertical normal de un impacto (150). El atacante puede cancelar su oportunidad con defensa y el rival puede evitar el seguimiento si su defensa está disponible.

Referencia de inspiración: [movimientos de espada](https://brawlhalla-archive.fandom.com/wiki/Sword) y [ejemplos de combos](https://www.bluestacks.com/blog/game-guides/brawlhalla/bh-combos-guide-en.html). No son valores normativos de nuestro juego.

La acción `defense` es común a todas las armas y se define como evasión tipo dodge; no es un movimiento propio de cada perfil.

El arco y sus proyectiles quedan fuera de esta primera versión; requieren estado adicional de posición, avance, colisión y expiración. Los perfiles de arco, martillo, hacha y katars permanecen como propuestas futuras, no como movimientos ya implementados.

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

Este orden es la base provisional implementada en el laboratorio. La duración exacta de startup/activo/recovery, hitstun, cooldowns y evasión todavía debe calibrarse y versionarse antes de validar partidas.

### Reglas de entrada para espada V0

- El servidor procesa el estado de botones por tick y detecta una pulsación cuando el botón estaba liberado en el tick anterior. Mantener `light` no repite ni guarda ataques para después.
- En `light` y al soltar `heavy`, `down` selecciona abajo; si no, `move` distinto de cero selecciona lateral; en otro caso se selecciona neutral. La orientación se captura como `move` si no es cero, o el `facing` actual si no hay movimiento. El estado suelo/aire se captura al iniciar el ataque.
- `heavy press` inicia la carga y `heavy release` la ejecuta, hasta 60 ticks. Recibir un golpe o activar defensa cancela la carga.
- `defense press` activa la evasión universal, cancela ataque/carga e hitstun y entra en cooldown. En el aire recupera el salto aéreo sin aterrizar ni reiniciar el cooldown; la evasión breve da movimiento e invulnerabilidad. No borra daño ni stocks.

La simulación usa coordenadas enteras de precisión fija, no casillas de tablero: movimiento y hitboxes pueden ocupar fracciones representadas como enteros escalados. Los ticks determinan el tiempo; el frontend interpola estados para animarlos. La escala, duración del tick, velocidad y límites de arena siguen pendientes de calibración.

### Referencia de diseño (Brawlhalla)

Brawlhalla organiza ataques ligeros por arma y dirección; los pesados/signatures dependen del personaje y del arma, y pueden cargarse al mantener el botón. El dodge es una mecánica general. Usaremos esas ideas como referencia, no sus valores ni su catálogo exacto: [Attacks](https://brawlhalla.wiki.gg/wiki/Attacks), [Weapons](https://brawlhalla.wiki.gg/wiki/Weapons). Nuestro modelo de armas sin personaje/leyenda y los efectos de carga son adaptaciones propias; la defensa es una evasión común inspirada en el dodge.

**Pendiente de validar en el laboratorio:** calibración del perfil de espada y su interacción con defensa/recuperación; equivalencia completa entre Go y JS; y luego los cuatro perfiles restantes y el arco.

**Riesgo de alcance:** esta primera pasada cubre 12 variantes de espada, un combo ligero de dos golpes y una defensa común; se posponen los otros 16 movimientos de las cuatro armas restantes, combos más largos y proyectiles. Las cifras actuales son para probar, no para fijar balance ni validar partidas.
