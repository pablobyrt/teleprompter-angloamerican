# Prompt para Lovable: pantalla de inicio de «Chile: Tierra de Naciones»

Copia todo lo que está bajo la línea y pégalo en Lovable.

---

Diseña la **pantalla de inicio (menú principal)** de un videojuego web de estrategia histórica y construcción de comunidades llamado **«Chile: Tierra de Naciones»**. El juego ya existe; solo necesito el diseño del menú. Luego lo integraré en el código del juego, así que respeta las restricciones técnicas del final.

## Tono y dirección de arte
- Épico pero sobrio y respetuoso, como la portada de un juego de estrategia histórica de alta calidad. Nada infantil ni caricaturesco.
- La primera campaña transcurre en los bosques del sur de Chile antes de 1492. Ambientación sugerida para el fondo: un valle al amanecer, con araucarias y bosque nativo, un río, un volcán nevado al fondo, niebla baja y, a lo lejos, algunas rukas (viviendas mapuche de techo de paja, de planta ovalada) con humo saliendo del techo.
- Paleta actual del juego, que puedes refinar: fondo café muy oscuro `#221c15`, paneles `rgba(28,23,17,0.88)`, dorado `#d6b06a` y `#e9cd8e`, texto crema `#efe6d2`, texto secundario `#b9ad94`, verde `#7fa86a`, rojo `#c8553d`. Títulos con serif clásica (Georgia o una similar de Google Fonts) y texto con sans-serif legible.
- Animaciones sutiles: niebla que se desplaza, humo, parallax suave del paisaje y botones que reaccionan al pasar el mouse o al tocarlos. Deben respetar `prefers-reduced-motion`.

## Rigor histórico y respeto cultural (obligatorio)
- No inventes citas, frases célebres, personajes, fechas ni palabras en mapudungun. No pongas lemas atribuidos a nadie.
- No uses como simple decoración símbolos sagrados o políticos: el kultrun, la bandera mapuche (wenufoye) ni el rewe. Si quieres un borde decorativo, usa motivos geométricos genéricos, sin copiar diseños textiles concretos.
- Las ilustraciones deben ser originales. No imites el arte de otros videojuegos.

## Contenido y estructura (todo debe funcionar; nada decorativo que parezca botón)
**Encabezado:** subtítulo pequeño «Estrategia histórica», título «Chile · Tierra de Naciones» y la línea «Campaña I · Los primeros habitantes — versión jugable 0.1».

**Vista principal:** cinco acciones, en este orden. La primera es la principal:
1. **Campaña histórica** → abre la vista de campañas.
2. **Otros modos de juego** → abre la vista de modos.
3. **Cargar partida** → llama a `onOpenLoad()`.
4. **Enciclopedia histórica** → llama a `onOpenEncyclopedia()`.
5. **Ajustes** → llama a `onOpenSettings()`.

Debajo de las acciones, si llega `loadingText`, muéstralo como mensaje discreto (ahí aparecen errores, por ejemplo «tu navegador no soporta WebGL»).

**Vista de campañas:** 8 campañas en orden cronológico. Solo la I es jugable; las demás aparecen como «En desarrollo», visibles pero claramente no disponibles. Me gustaría verlas como una línea de tiempo o como tarjetas. Al abrir una campaña se ve su resumen y, si tiene misiones, la lista de misiones. Solo «El nacimiento de una comunidad» tiene botón **Jugar**, que llama a `onPlayCampaign('mision1')`. Las demás misiones muestran «Planificada».

| Nº | Título | Periodo | Estado | Resumen |
|---|---|---|---|---|
| I | Los primeros habitantes | Antes de 1492 (periodo prehispánico) | Disponible | Pueblos originarios del territorio: sus formas de vida, adaptación al clima, agricultura, pesca, navegación e intercambio. |
| II | El encuentro entre dos mundos | 1492 – 1598 | En desarrollo | Expediciones europeas, fundación de Santiago (1541), resistencia indígena y Guerra de Arauco hasta Curalaba (1598). Jugable desde distintas perspectivas. |
| III | El Chile colonial | 1598 – 1810 | En desarrollo | Ciudades, haciendas, puertos, minería, parlamentos hispano-mapuches, terremotos y reconstrucción. |
| IV | Independencia y República | 1810 – 1833 | En desarrollo | Primera Junta, Patria Vieja, Reconquista, cruce de los Andes, Chacabuco, Maipú y organización de la República. |
| V | Expansión territorial y desarrollo económico | 1833 – 1891 | En desarrollo | Plata y cobre, ferrocarriles, colonización del sur, Guerra del Pacífico, salitre, ocupación de la Araucanía y sus consecuencias, Rapa Nui, guerra civil de 1891. |
| VI | Industrialización y cuestión social | 1891 – 1950 | En desarrollo | Oficinas salitreras, movimientos obreros, educación pública, crisis de 1929, terremoto de Chillán (1939) y CORFO. |
| VII | El Chile contemporáneo | 1950 – 1990 | En desarrollo | Crecimiento urbano, reforma agraria, terremoto de Valdivia (1960), nacionalización del cobre, golpe de Estado de 1973, dictadura y violaciones de derechos humanos, plebiscito de 1988 y retorno a la democracia. Tratado con rigor y respeto hacia las víctimas. |
| VIII | Chile del siglo XXI | 1990 – actualidad | En desarrollo | Ciudades, transporte, vivienda, salud, minería moderna, energías renovables, sequía, incendios, terremotos y participación ciudadana. |

Misiones de la campaña I (título · región · estado):
- El nacimiento de una comunidad · Bosques del sur (inspirado en la Araucanía) · **Disponible**
- Agua en el desierto (lickanantay) · Oasis de Atacama · Planificada
- Terrazas del altiplano (aymara) · Altiplano · Planificada
- Navegantes de los canales (kawésqar y yagán) · Canales patagónicos · Planificada
- El ombligo del mundo (Rapa Nui) · Rapa Nui · Planificada

**Vista de modos:**
- **Modo libre**: «Construye y administra tu comunidad sin objetivos obligatorios, en el mismo valle del sur.» Botón Jugar → `onPlayMode('free')`.
- **Supervivencia**: «Menos recursos iniciales, mayor consumo y eventos más frecuentes. Objetivo: superar dos inviernos.» Botón Jugar → `onPlayMode('survival')`.
- **Modo educativo**: «Muestra fichas históricas al completar edificios por primera vez y permite consultar la enciclopedia en cualquier momento. Se combina con cualquier modo.» Lleva un interruptor activado/desactivado ligado a `educational` y `onToggleEducational(valor)`.
- **Historia alternativa**: «Escenarios hipotéticos claramente diferenciados de la historia real. Aún no implementado.» Solo muestra la etiqueta «En desarrollo», sin botón.

Cada vista secundaria tiene un botón **← Volver** a la vista principal. La tecla Esc también vuelve.

**Pie de página:** «Prototipo en desarrollo. Contenido histórico clasificado como hecho documentado, interpretación o elemento de jugabilidad. Música y sonidos generados por el juego.»

## Pantallas y accesibilidad
- Debe verse muy bien en escritorio (1920×1080 y 1366×768), en iPad y en teléfono, tanto vertical (390×844) como horizontal (844×390).
- Botones táctiles de al menos 44 px de alto. Contraste suficiente para leer sobre el fondo. Navegable con teclado y con foco visible.

## Restricciones técnicas (importante para poder integrarlo)
- **React + TypeScript**, en **un solo componente** `MainMenu.tsx` con sus subvistas internas, y **un solo archivo CSS normal** (`MainMenu.css`).
- **Sin Tailwind, sin shadcn/ui y sin librerías externas** de componentes ni de animación. Solo React y CSS. El juego no usa Tailwind.
- Fondo dibujado con CSS y/o SVG en línea. Si usas imágenes, que sean originales, que haya como máximo 3 y que pesen menos de 300 KB cada una.
- No uses `alert`, `confirm` ni `localStorage`: el juego corre dentro de un iframe aislado.
- El componente recibe todo por props, con esta interfaz exacta:

```ts
export interface MainMenuProps {
  onPlayCampaign: (missionId: string) => void;
  onPlayMode: (mode: 'free' | 'survival') => void;
  onOpenLoad: () => void;
  onOpenEncyclopedia: () => void;
  onOpenSettings: () => void;
  educational: boolean;
  onToggleEducational: (value: boolean) => void;
  loadingText?: string;
}
```

- En la página de vista previa de Lovable, monta el componente con funciones de prueba que muestren en pantalla qué acción se pidió (por ejemplo, un pequeño aviso «Abrir enciclopedia»).
