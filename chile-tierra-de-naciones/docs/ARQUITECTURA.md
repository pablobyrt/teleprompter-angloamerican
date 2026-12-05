# Arquitectura técnica

Stack: **TypeScript · React 19 · Three.js · Vite · Zustand · IndexedDB / almacén de claude.ai · Vitest**.

## Principio: simulación ⟂ renderizado ⟂ interfaz

```
┌──────────────┐  comandos   ┌───────────────────────────┐  lee estado  ┌───────────────┐
│ UI (React)   │ ──────────► │ Simulación (TS puro)      │ ◄─────────── │ Render (Three)│
│ src/ui       │ ◄────────── │ World + sistemas          │  SimEvents   │ src/engine    │
└──────────────┘ instantáneas└───────────────────────────┘ ───────────► └───────────────┘
        ▲            (Zustand, 5 Hz)                                         │
        └───────────────────────── Game (orquestador, entrada, audio) ───────┘
```

- La **simulación** no conoce el DOM ni Three.js. Corre sin gráficos en las pruebas (`tests/`), incluida una partida completa de la misión 1 jugada por un bot.
- El **renderizador** solo lee el estado y nunca lo modifica.
- La **interfaz** recibe instantáneas a 5 Hz mediante Zustand y envía comandos a `Game`.

## Módulos (`src/`)

| Módulo | Archivos | Responsabilidad |
|---|---|---|
| Engine | `engine/Game.ts`, `Renderer.ts`, `CameraController.ts`, `Particles.ts`, `geom.ts`, `textures.ts` | Bucle principal, entrada (selección, rectángulo, clic derecho), cámara, escena, luces, cielo, niebla, partículas, texturas procedurales |
| World | `world/World.ts`, `types.ts`, `Scenario.ts`, `Simulation.ts`, `Time.ts`, `Weather.ts`, `Events.ts`, `rng.ts`, `defs.ts` | Estado serializable, entidades-componentes, calendario, clima, eventos, RNG determinista |
| Terrain | `terrain/TerrainGenerator.ts`, `NavGrid.ts`, `Pathfinding.ts`, `TerrainMesh.ts` | Generación procedural (ruido Perlin/fBm, río, lago, vados), cuadrícula lógica, A*, malla y agua |
| Buildings | `buildings/BuildingSystem.ts`, `BuildingModels.ts` | Colocación, construcción por etapas, producción, incendios; modelos procedurales |
| Units | `units/UnitSystem.ts`, `AnimalSystem.ts`, `UnitModels.ts` | Máquina de estados de tareas, movimiento, separación (colisiones), fauna, modelos animados |
| Resources | `resources/NatureRenderer.ts`, `data/resources.json` | Instanciación GPU de árboles/rocas/arbustos con LOD y viento |
| Economy | `economy/Economy.ts` | Tecnologías, valores de intercambio |
| Population | `population/PopulationSystem.ts` | Consumo, calefacción, indicadores, crecimiento, mortalidad, conocimiento |
| AI | `ai/NeighborAI.ts`, `Diplomacy.ts` | IA por utilidad del lof vecino, relación, ofertas, territorio |
| Campaigns / Missions | `data/campaigns.json`, `data/missions/*.json`, `missions/MissionSystem.ts`, `Tutorial.ts` | Objetivos declarativos, tutorial interactivo |
| History | `data/encyclopedia.json`, `data/cultures.json`, `ui/Encyclopedia.tsx` | Fichas clasificadas con fuentes |
| Audio | `audio/AudioSystem.ts` | Síntesis de ambiente, efectos y música |
| UI | `ui/*.tsx`, `store/gameStore.ts` | HUD, minimapa, paneles, menús |
| SaveSystem | `save/SaveSystem.ts` | Nube de claude.ai o IndexedDB, compresión, validación de versión |

## Entidades y componentes

`GameState.entities` es un arreglo de entidades `{ id, kind, owner, x, z, unit?, building?, node?, animal? }`. Los sistemas iteran sobre las entidades que tienen el componente que procesan, en un orden fijo (`world/Simulation.ts`):

`clima → habitantes → fauna → edificios → población (jugador, IA) → IA → diplomacia → eventos → misiones → regeneración → exploración`.

El paso de simulación es fijo (50 ms) y se subdivide cuando el juego corre a x2/x4.

## Datos en JSON (contenido ampliable)

- `data/buildings.json` — coste, tiempo, huella, trabajadores, producción, reglas de ubicación (`land`, `fertile`, `shore`).
- `data/techs.json` — coste, requisitos y efectos (`gather.wood`, `produce.huerto`, `storage`, `spoilage`, `coldResist`…).
- `data/resources.json` — incluye recursos de épocas futuras (cobre, salitre, electricidad…) marcados `era: future`.
- `data/missions/mision1.json` — objetivos declarativos (`gathered`, `stock`, `built`, `population`, `stockAtSeason`, `surviveUntil`, `trade`, `explored`, `techs`).
- `data/campaigns.json`, `data/cultures.json`, `data/encyclopedia.json`.

**Añadir una misión:** crear `data/missions/<id>.json`, registrarla en `MISSIONS` (`world/defs.ts`) y en `campaigns.json`. Para un mapa distinto, parametrizar `generateTerrain` (semilla y bioma) y `createScenario`.

## Rendimiento

- Vegetación y recursos con `InstancedMesh` (miles de instancias en pocas llamadas de dibujo); dos niveles de detalle para árboles según la distancia de cámara; vegetación menor oculta al alejarse.
- Viento aplicado en el *vertex shader* (sin coste de CPU).
- A* con montículo binario y arreglos tipados reutilizados; suavizado de rutas por línea de visión.
- Selección por proyección en pantalla y *ray marching* sobre el mapa de alturas (sin raycast de triángulos).
- Partículas en un único `Points` con *shader* propio.
- Calidad baja/media/alta: sombras (desactivadas / 2048 / 4096), vegetación menor (0 / 4500 / 9000), antialiasing y resolución.
- **Web Workers:** con el tamaño actual del mapa (16 384 casillas) y < 100 agentes, A* y la simulación caben holgadamente en el hilo principal (< 1 ms por búsqueda). La simulación es serializable y sin DOM, por lo que puede moverse a un Worker sin cambios de diseño cuando los mapas crezcan.

## Guardado

El estado completo es JSON plano; el terreno se regenera desde la semilla. Hay dos destinos, elegidos al primer uso:

- **Nube (artifact de claude.ai):** si existe `window.claude.use`, el juego pide las capacidades `db` y `user` y guarda en el subárbol privado del jugador: metadatos en `data/users/<id>/saves/meta/<slot>` y el estado comprimido con gzip + base64 (≈65 KB) en trozos de hasta 180 000 caracteres en `data/users/<id>/blobs/chunks/<slot>.<n>` (límite del almacén: 256 KiB por documento).
- **Local:** IndexedDB (`chile-tierra-de-naciones/saves`). Si tampoco está disponible, las partidas quedan en memoria durante la visita y la interfaz lo advierte.

Cada partida lleva metadatos y número de versión (`SAVE_VERSION`). Las escrituras se hacen de a una. Guardado automático cada 120 s de juego. Cargar una partida desde dentro del juego reinicia la pantalla de juego (`session` en el store).

## Sustitución de recursos gráficos y sonoros

- **Edificios:** `createBuildingModel(type)` devuelve un `BuildingModel` con grupos `prep/foundation/structure/finish`. Para usar GLTF, cargar el modelo y repartir sus nodos en esos grupos (o crear cuatro modelos por etapa).
- **Árboles y recursos:** `treeGeometries()`/`propGeometries()` en `NatureRenderer.ts` devuelven geometrías; se pueden reemplazar por geometrías de GLTF manteniendo la instanciación.
- **Personas y animales:** `createPerson`/`createAnimal` devuelven grupos con articulaciones nombradas; reemplazables por `SkinnedMesh` + `AnimationMixer`.
- **Texturas:** `engine/textures.ts` genera texturas en canvas; cualquier `THREE.Texture` sirve.
- **Audio:** `AudioSystem.sfx(kind)` y los lechos de ambiente pueden cargar archivos con licencia compatible en lugar de sintetizar.

## Pruebas

`npm test` ejecuta:
- `tests/simulation.test.ts`: generación del escenario, río y vados conectados, recolección, construcción por etapas, reglas de ubicación, crecimiento de la IA, evaluación de intercambios, tecnologías, crecimiento de población, serialización y restauración.
- `tests/mission.test.ts`: un jugador automatizado completa la misión 1 (unos 24 minutos) y se verifica que la duración esté entre 15 y 30 minutos de juego. Calendario: 1 día = 2 min de juego, 3 días por estación, año de 24 min (`world/Time.ts`); los consumos se miden por cada 60 s (`RATE_PERIOD`), independientes del calendario.

`window.__ctn` expone `getGame`, `useUI` y `simulate` para pruebas de extremo a extremo con Playwright.
