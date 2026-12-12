# Comandos Docker para Yaci DevNet

Ejecutá estos comandos desde la raíz del proyecto, donde está `compose.yaml`.

## Iniciar el juego

```bash
docker compose up -d --build
```

Esto inicia el servidor y la web, pero **no** Yaci: la devnet pertenece al perfil optativo `devnet`.

## Iniciar Yaci

```bash
docker compose --profile devnet up -d yaci
```

El servicio crea e inicia la cadena al arrancar. No hace falta `--build` para Yaci.

## Iniciar Yaci Viewer

```bash
docker compose --profile devnet up -d yaci-viewer
```

Abrí `http://localhost:5174`. El Viewer consulta Yaci Store por la red interna de Compose (`http://yaci:8080`); el navegador sigue usando los puertos publicados en `localhost`.

## Revisar estado y logs

```bash
docker compose --profile devnet ps
docker compose --profile devnet logs -f yaci
```

`ps` muestra el estado del contenedor; revisá los logs para confirmar que la cadena terminó de iniciar. Salí de los logs con `Ctrl+C` (no detiene el contenedor).

## Puertos publicados en Windows

- Nodo Cardano: `localhost:3333`
- API del indexer (Blockfrost-compatible): `http://localhost:18080/api/v1/`
- API admin de Yaci: `http://localhost:10000`

Yano corre en Windows, fuera de Docker: usá los puertos de `localhost`, no nombres internos de contenedor como `yaci`.

## Detener Yaci

```bash
docker compose --profile devnet stop yaci
```

Esto detiene el contenedor y conserva los datos de la cadena en el volumen `yaci-data`. Para volver a iniciarlo, repetí el comando de inicio.

## Detener todos los servicios del proyecto

```bash
docker compose --profile devnet down
```

Esto elimina los contenedores y la red de Compose, pero conserva el volumen nombrado `yaci-data`.

**No uses `down -v` salvo que quieras borrar permanentemente los datos locales de Yaci**, incluida la cadena y su estado:

```bash
docker compose --profile devnet down -v
```
