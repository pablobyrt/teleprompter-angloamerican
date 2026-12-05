# Chile: Tierra de Naciones

Videojuego de estrategia en tiempo real, construcción y gestión de comunidades basado en la historia del territorio chileno.
Esta es la **primera versión jugable (0.1)**: Campaña I, misión **«El nacimiento de una comunidad»**, ambientada en una comunidad mapuche del sur de Chile antes de la llegada de los europeos.

> El juego distingue siempre entre **hechos documentados**, **interpretaciones historiográficas** y **elementos de jugabilidad**. Los nombres de los habitantes, el lof vecino y el calendario son ficticios.

![Asentamiento inicial](docs/captura-dia.png)

| Invierno con temporal | Lof vecino (IA) | Otoño |
|---|---|---|
| ![](docs/captura-invierno.png) | ![](docs/captura-lof-vecino.png) | ![](docs/captura-otono.png) |

*Capturas tomadas con renderizado por software (sin GPU); en un navegador con aceleración gráfica la imagen es más nítida.*

## Requisitos

- Node.js 20 o superior (probado con Node 22) y npm.
- Navegador de escritorio con WebGL 2 (Chrome, Edge, Firefox o Safari recientes).

## Instalación y ejecución

```bash
cd chile-tierra-de-naciones
npm install
npm run dev        # servidor de desarrollo → http://localhost:5173
```

Versión optimizada:

```bash
npm run build      # verifica tipos (tsc) y genera dist/
npm run preview    # sirve dist/ en http://localhost:4173
```

Pruebas automáticas (simulación sin gráficos):

```bash
npm test
```

## Qué se puede jugar hoy

| Modo | Estado |
|---|---|
| Campaña histórica · Campaña I · Misión 1 | ✅ Jugable (20–30 min) con tutorial interactivo |
| Modo libre | ✅ Mismo valle, sin objetivos obligatorios |
| Supervivencia | ✅ Menos recursos, más consumo y eventos; superar dos inviernos |
| Modo educativo | ✅ Fichas históricas al construir + enciclopedia (activable) |
| Historia alternativa | ⏳ No implementado (indicado en el menú) |
| Campañas II–VIII y otras misiones de la Campaña I | ⏳ Planificadas (visibles en el menú y la línea de tiempo) |

### Objetivos de la misión 1
1. Recolectar 100 de madera · 2. Reunir 150 alimentos · 3. Construir tres rukas · 4. Establecer un huerto ·
5. Llegar a 15 habitantes · 6. Tener 200 alimentos al comenzar el invierno · 7. Sobrevivir al invierno con ≥10 habitantes ·
8. Contactar e intercambiar con el lof vecino. Más tres objetivos secundarios.

### Controles

| Acción | Control |
|---|---|
| Seleccionar | Clic izquierdo · rectángulo arrastrando · Shift para añadir · doble clic: todos en pantalla |
| Ordenar (recolectar, cazar, construir, trabajar, reparar, mover) | Clic derecho |
| Mover cámara | W A S D / flechas / bordes de pantalla / botón central |
| Girar · inclinar · zoom | Q/E o arrastrar con clic derecho · R/F · rueda |
| Pausa · velocidad | Espacio · 1, 2, 3 (x1, x2, x4) |
| Construir · conocimientos · diplomacia · enciclopedia | B · T · G · H |
| Habitante desocupado · detener · desmantelar · centrar | . · X · Supr · Inicio |

#### Pantalla táctil (teléfono / tablet)

| Acción | Gesto |
|---|---|
| Seleccionar | Tocar · doble toque sobre un habitante: todos los visibles · mantener 0,5 s y arrastrar: rectángulo |
| Ordenar | Con habitantes seleccionados, tocar un recurso, animal, obra o terreno |
| Deseleccionar | Botón ✕ del panel inferior |
| Mover · zoom · girar | Arrastrar un dedo · pellizcar · girar dos dedos |
| Construir | 🔨 Construir → elegir edificio → tocar el terreno → ✓ Construir |
| Minimapa | Botón 🗺 de la barra superior |

En pantallas pequeñas (menos de 900 px de ancho o 560 px de alto) la interfaz pasa a un modo compacto: los recursos se desplazan horizontalmente, los objetivos se pliegan en una pestaña, los paneles ocupan toda la pantalla y el tutorial muestra instrucciones táctiles. En teléfonos, la calidad gráfica parte en «baja».

## Mecánicas implementadas

- **Mundo 3D procedural** (128×128 casillas): río con vados, lago, bosque nativo (coigüe, roble, canelo, arrayán, araucaria), praderas fértiles, cordillera nevada, totorales, greda, piedra, maqui, fauna (pudú, huemul) y aves.
- **Cámara isométrica en perspectiva** con zoom, rotación, inclinación y desplazamiento suavizados.
- **Siempre de día, cuatro estaciones** (la altura del sol cambia con la estación) (nieve que cubre el valle en invierno), **clima** (lluvia, temporal, niebla, nieve, viento que mueve la vegetación), sombras dinámicas, humo de rukas y fogones, agua animada.
- **Habitantes autónomos** con tareas: recolectar, cazar, transportar, construir, reparar, trabajar, explorar y reunirse junto al fogón cuando no tienen tarea (generan conocimiento). Aprenden oficios con la práctica (más rápidos).
- **Cadenas productivas**: bosque → madera → taller (+piedra) → herramientas → construcción y recolección más rápidas; huerto → cosecha → almacén → alimentación; totora → fibras → techumbres, redes y abrigo.
- **Construcción por etapas** visibles (terreno, cimientos, estructura, techumbre), con trabajadores, materiales y tiempo; reparación y desmantelamiento.
- **Población e indicadores**: alimentación, salud, educación, felicidad, seguridad, empleo y cohesión. La población crece o disminuye según las condiciones (vivienda, alimento, frío, hambre).
- **Conocimientos** (árbol tecnológico): seis técnicas con requisitos y efectos.
- **IA del lof vecino**: construye, recolecta, crece, desarrolla técnicas, propone intercambios según sus necesidades/excedentes y reclama si extraes recursos en su territorio. Su comportamiento depende de su situación, no de rasgos étnicos.
- **Diplomacia y trafkintu**: contacto, obsequios, propuestas, relación que mejora o se deteriora.
- **Eventos dinámicos con decisiones**: sequía, temporal, incendio, plaga, descubrimiento de recursos, familias que piden unirse, temblores, enfermedades invernales, viajeros.
- **Guardado** manual (nueva partida, sobrescribir, cargar, borrar) y automático (cada 2 min de juego). Como artifact de claude.ai se guarda en la cuenta del jugador (privado, accesible desde otros dispositivos); fuera de claude.ai, en IndexedDB del navegador.
- **Audio procedural** (Web Audio): río, viento, lluvia, aves, insectos, fuego, herramientas, construcción y música original generativa por estación y hora.
- **Calidad gráfica configurable** (sombras, vegetación menor, antialiasing, resolución).

Documentación técnica: [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) · Criterios históricos: [docs/HISTORIA.md](docs/HISTORIA.md) · Hoja de ruta: [docs/HOJA_DE_RUTA.md](docs/HOJA_DE_RUTA.md).

## Dirección artística

Se buscó una estética 3D natural, sin personajes cabezones ni colores saturados: proporciones humanas realistas, paleta terrosa, vegetación abundante e iluminación cálida. Todos los modelos son **procedurales provisionales**, preparados para ser sustituidos por modelos definitivos (ver arquitectura). *La imagen de referencia mencionada en el encargo no llegó adjunta a esta sesión; la dirección artística se basó en la descripción escrita.*
