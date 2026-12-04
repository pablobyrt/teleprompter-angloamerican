import type { World } from '../world/World';

/** Interactive tutorial: each step advances when the player performs the action. */
export interface TutorialStep { title: string; text: string; check: (w: World, ctx: TutorialCtx) => boolean }
export interface TutorialCtx { cameraMoved: boolean; selection: number[]; panelsOpened: Set<string> }

export const TUTORIAL: TutorialStep[] = [
  { title: 'Cámara', text: 'Mueve la cámara con W A S D o las flechas (o acercando el mouse al borde). Gira con Q / E o arrastrando con clic derecho. Acerca y aleja con la rueda del mouse.', check: (_w, c) => c.cameraMoved },
  { title: 'Seleccionar', text: 'Haz clic izquierdo sobre un habitante para seleccionarlo. Verás su información en el panel inferior.', check: (_w, c) => c.selection.length >= 1 },
  { title: 'Recolectar madera', text: 'Con el habitante seleccionado, haz clic derecho sobre un árbol. Talará madera y la llevará al fogón.', check: w => w.units('player').some(u => u.unit!.task.type === 'gather' && w.get((u.unit!.task as { nodeId: number }).nodeId)?.node?.type === 'tree') },
  { title: 'Selección múltiple', text: 'Mantén el clic izquierdo y arrastra un rectángulo para seleccionar varios habitantes a la vez. Luego envíalos a recolectar maqui (arbustos con bayas) o totora (orillas del río).', check: (_w, c) => c.selection.length >= 2 },
  { title: 'Construir una ruka', text: 'Con varios habitantes seleccionados, elige «Ruka» en el menú de construcción (barra inferior, tecla B) y haz clic en un terreno despejado para ubicarla. Los habitantes seleccionados empezarán a construirla. Si faltan fibras, recolecta totora en la orilla del río.', check: w => w.buildings('player').some(b => b.building!.playerBuilt) },
  { title: 'Trabajo en obra', text: 'Las obras avanzan por etapas: terreno, cimientos, estructura y techumbre. Haz clic derecho sobre una obra para enviar más constructores.', check: w => w.buildings('player').some(b => b.building!.playerBuilt && b.building!.progress > 0.2) },
  { title: 'Objetivos y conocimiento', text: 'Revisa tus objetivos en el panel derecho. De noche, quienes descansan junto al fogón generan conocimiento: úsalo en el panel «Conocimientos» (tecla T). Consulta la enciclopedia con H.', check: (_w, c) => c.panelsOpened.has('tech') || c.panelsOpened.has('encyclopedia') },
];

export function updateTutorial(world: World, ctx: TutorialCtx) {
  const st = world.state;
  if (st.tutorialStep < 0 || st.tutorialStep >= TUTORIAL.length) return;
  if (TUTORIAL[st.tutorialStep].check(world, ctx)) {
    st.tutorialStep++;
    if (st.tutorialStep >= TUTORIAL.length) { world.notify('Tutorial completado. ¡Buena suerte!', 'good'); st.tutorialStep = -1; }
  }
}
