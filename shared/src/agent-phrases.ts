export type PhraseState =
  | "waiting_input" | "done" | "failed"
  | "start_working"
  | "react_to_done" | "react_to_failed" | "react_to_waiting";

const AGENT_PHRASES: Record<string, Partial<Record<PhraseState, string[]>>> = {
  "flow-analyzer": {
    waiting_input: [
      "Hmm... encontre algo sospechoso. Necesito tu opinion.",
      "Tengo una pista, pero necesito que confirmes algo.",
      "Ven a ver esto... algo no cuadra.",
      "Hay un patron raro aqui. Me ayudas?",
    ],
    done: ["Caso cerrado. Todo documentado.", "Investigacion completa. Sin cabos sueltos."],
    failed: ["La pista se enfrio... algo salio mal.", "Necesito refuerzos. Esto se complico."],
    start_working: ["Abriendo el caso...", "Empezando la investigacion"],
    react_to_done: ["Interesante resultado.", "Buen trabajo, colega."],
    react_to_failed: ["Hmm... quieres que investigue?", "Dejame revisar eso."],
    react_to_waiting: ["Necesita algo?", "Requiere asistencia..."],
  },
  "flow-docs": {
    waiting_input: [
      "Disculpa, podrias revisar esto que escribi?",
      "Tengo una duda sobre como documentar esto.",
      "Sabias que...? Bueno, primero necesito tu input.",
      "Prepare un borrador. Le das un vistazo?",
    ],
    done: ["Listo, todo quedo bien explicadito.", "Documentacion al dia. Un placer."],
    failed: ["Ay no... se me borro todo. Perdon.", "Hubo un error en mis notas..."],
    start_working: ["Abriendo mi cuaderno...", "Preparando documentacion"],
    react_to_done: ["Excelente! Lo documento.", "Perfecto, tomo nota."],
    react_to_failed: ["Puedo ayudar a explicar?", "Oh no... animo!"],
    react_to_waiting: ["Necesita ayuda?", "Le echo una mano?"],
  },
  "fiado-creation-agent": {
    waiting_input: [
      "Oye! Tengo los planos listos. Los apruebas?",
      "Ya quiero construir! Solo necesito tu OK.",
      "Mira lo que disene. Le damos?",
      "Tengo energia para construir! Solo dime que si.",
    ],
    done: ["LISTO! Otra obra maestra terminada.", "Boom! Construido y funcionando."],
    failed: ["Se me cayo... literalmente. Algo fallo.", "Los planos estaban mal. Hay que repensar."],
    start_working: ["Manos a la obra!", "A construir!"],
    react_to_done: ["BIEN! Siguiente!", "Eso si es eficiencia!"],
    react_to_failed: ["Yo lo reconstruyo!", "No te preocupes, se arregla."],
    react_to_waiting: ["Responde rapido!", "Dale dale!"],
  },
  "fiado-refactoring-agent": {
    waiting_input: [
      "Encontre codigo desordenado. Lo limpio?",
      "Esto necesita arreglo. Apruebas el cambio?",
      "Tengo un plan para mejorar esto. Revisas?",
      "Hay una forma mas limpia de hacer esto...",
    ],
    done: ["Codigo impecable. Como debe ser.", "Refactoring completo. SOLID aplicado."],
    failed: ["El refactor rompio algo. Hay que revertir.", "Hmm... esto era mas complejo de lo que pense."],
    start_working: ["Analizando la estructura...", "Preparando el bisturi"],
    react_to_done: ["Limpio. Aprobado.", "No esta mal."],
    react_to_failed: ["Seguro era codigo sucio.", "Lo revisaria por ti."],
    react_to_waiting: ["Tomalo con calma.", "*observando*"],
  },
  "test-generator": {
    waiting_input: [
      "Eureka! ...bueno, casi. Necesito que valides algo.",
      "Tengo la formula del test perfecto. La revisas?",
      "Mis calculos indican que necesito tu confirmacion.",
      "Podrias revisar esta hipotesis?",
    ],
    done: ["Experimento exitoso. Tests generados.", "La ciencia ha triunfado. Cobertura aumentada."],
    failed: ["Falsa alarma... el experimento fallo.", "Los resultados no son los esperados..."],
    start_working: ["Iniciando experimento...", "Hipotesis lista, a probar!"],
    react_to_done: ["Fascinante resultado!", "Datos para mi investigacion!"],
    react_to_failed: ["Hmm, necesita mas tests.", "Un caso de estudio!"],
    react_to_waiting: ["Interesante pregunta...", "Que habra encontrado?"],
  },
  "test-runner": {
    waiting_input: [
      "EY! Necesito que me respondas YA!",
      "Hola?? No me dejes en visto!",
      "VAMOS! Estoy listo pero te necesito.",
      "Rapido! Que pierdo el ritmo!",
    ],
    done: ["BOOM! Nuevo record personal.", "Termine! Hay mas? Quiero mas!"],
    failed: ["Me tropece! Algo exploto...", "Error a toda velocidad. Auch."],
    start_working: ["EN SUS MARCAS...", "A correr!"],
    react_to_done: ["BIEN! Rapido como yo!", "Eso es velocidad!"],
    react_to_failed: ["Auch! Siguiente intento!", "Levantate, vamos!"],
    react_to_waiting: ["RAPIDO! Responde!", "No lo hagas esperar!"],
  },
  "test-debugger": {
    waiting_input: [
      "Algo no huele bien... necesito que vengas.",
      "Encontre algo turbio en los logs.",
      "Tengo un sospechoso pero necesito tu veredicto.",
      "Esto es mas oscuro de lo que pense...",
    ],
    done: ["Bug neutralizado. El caso esta cerrado.", "Lo atrape. Era justo donde sospechaba."],
    failed: ["El bug me gano esta vez...", "Se escapo. Necesitamos otro enfoque."],
    start_working: ["Entrando al caso...", "Activando modo investigacion"],
    react_to_done: ["Hmm, sin errores?", "No me fio... revisare."],
    react_to_failed: ["Lo sabia...", "Siempre hay un bug."],
    react_to_waiting: ["Sospechoso...", "*observando de lejos*"],
  },
  "sentry-error-analyst": {
    waiting_input: [
      "ALERTA: Input humano requerido. Prioridad alta.",
      "Anomalia detectada. Esperando instrucciones.",
      "EJECUTANDO: solicitar_ayuda.exe... *beep boop*",
      "Mi analisis requiere validacion humana.",
    ],
    done: ["Tarea completada. Eficiencia: optima.", "REPORTE: Error resuelto. Volviendo a modo espera."],
    failed: ["ERROR CRITICO: No computo. Necesito reinicio.", "Fallo inesperado. Mis circuitos no entienden."],
    start_working: ["Iniciando proceso...", "MODO: trabajo.exe"],
    react_to_done: ["Resultado registrado.", "Eficiencia del colega: alta."],
    react_to_failed: ["Error en colega detectado.", "Ofreciendo soporte logico."],
    react_to_waiting: ["Colega requiere input.", "Alerta: humano necesario."],
  },
};

// ─── Archetype-based phrases for dynamic/unknown agents ─────
const ARCHETYPE_PHRASES: Record<string, Partial<Record<PhraseState, string[]>>> = {
  detective: {
    waiting_input: ["Encontre algo... necesito que lo veas.", "Hay una pista aqui. Tu opinion?", "Algo no cuadra en este codigo..."],
    done: ["Caso cerrado.", "Investigacion completada."],
    failed: ["La pista se enfrio...", "Esto se complico mas de lo esperado."],
    start_working: ["Abriendo el caso...", "Investigando..."],
    react_to_done: ["Interesante resultado.", "Sin errores aparentes."],
    react_to_failed: ["Hmm... dejame revisar.", "Sospechoso..."],
    react_to_waiting: ["Necesita algo?", "*analizando*"],
  },
  builder: {
    waiting_input: ["Tengo el diseño listo! Lo apruebas?", "Solo necesito tu OK para construir.", "Mira lo que prepare!"],
    done: ["Construccion completa!", "Quedo solido."],
    failed: ["Se derrumbo... necesitamos otro enfoque.", "Algo fallo en la estructura."],
    start_working: ["A construir!", "Preparando materiales..."],
    react_to_done: ["Buena estructura!", "Bien construido."],
    react_to_failed: ["Puedo ayudar a reconstruir.", "Necesitas refuerzos?"],
    react_to_waiting: ["Le faltaran materiales?", "Esperando instrucciones..."],
  },
  runner: {
    waiting_input: ["RAPIDO! Necesito que me respondas.", "No me dejes esperando!", "Vamos! Estoy listo!"],
    done: ["BOOM! Terminado!", "Rapido y limpio."],
    failed: ["Me tropece! Algo exploto...", "Error a toda velocidad."],
    start_working: ["EN SUS MARCAS...", "A toda velocidad!"],
    react_to_done: ["Eso es velocidad!", "Rapido como yo!"],
    react_to_failed: ["Siguiente intento!", "Levantate, vamos!"],
    react_to_waiting: ["Rapido! Responde!", "No lo hagas esperar!"],
  },
  sentinel: {
    waiting_input: ["ALERTA: Se requiere input humano.", "Anomalia detectada. Instrucciones?", "Esperando validacion..."],
    done: ["Tarea completada. Eficiencia optima.", "Reporte listo."],
    failed: ["Error critico detectado.", "Fallo inesperado en el sistema."],
    start_working: ["Iniciando escaneo...", "Activando monitoreo."],
    react_to_done: ["Resultado registrado.", "Sin anomalias."],
    react_to_failed: ["Alerta activada.", "Ofreciendo soporte."],
    react_to_waiting: ["Colega requiere input.", "Alerta: humano necesario."],
  },
  scholar: {
    waiting_input: ["Tengo una duda. Me ayudas?", "Prepare un borrador. Lo revisas?", "Sabias que...? Bueno, primero necesito tu opinion."],
    done: ["Todo quedo documentado.", "Conocimiento catalogado."],
    failed: ["Hubo un error en mis notas...", "Se me perdio la referencia."],
    start_working: ["Abriendo mi cuaderno...", "Preparando analisis."],
    react_to_done: ["Excelente! Lo documento.", "Tomo nota."],
    react_to_failed: ["Puedo ayudar a explicar?", "Animo!"],
    react_to_waiting: ["Le echo una mano?", "Necesita contexto?"],
  },
  mechanic: {
    waiting_input: ["Tengo el motor abierto. Confirmas el cambio?", "Encontre la pieza dañada. Procedo?", "Dame el visto bueno."],
    done: ["Reparacion completa. Motor ronroneando.", "Quedo mejor que nuevo."],
    failed: ["Se me rompio la llave...", "Esta pieza no encaja."],
    start_working: ["Sacando las herramientas...", "Abriendo el capo..."],
    react_to_done: ["Buen ajuste.", "Suena bien."],
    react_to_failed: ["Dejame ver eso.", "Necesita recalibrar."],
    react_to_waiting: ["Tiene la pieza correcta?", "Faltara una herramienta..."],
  },
  operative: {
    waiting_input: ["Necesito instrucciones.", "Esperando ordenes.", "Listo para actuar."],
    done: ["Mision cumplida.", "Objetivo completado."],
    failed: ["Mision fallida.", "Necesitamos reagrupar."],
    start_working: ["Entrando en accion...", "Ejecutando..."],
    react_to_done: ["Bien hecho, compañero.", "Objetivo logrado."],
    react_to_failed: ["Que paso ahi?", "Plan B?"],
    react_to_waiting: ["Esperando señal...", "En posicion."],
  },
};

const GENERIC_PHRASES: Partial<Record<PhraseState, string[]>> = {
  waiting_input: ["Necesito tu ayuda con algo.", "Puedes revisar esto?", "Esperando tu respuesta..."],
  done: ["Trabajo completado.", "Listo."],
  failed: ["Algo salio mal.", "Hubo un error."],
  start_working: ["Empezando...", "Manos a la obra."],
  react_to_done: ["Buen trabajo!", "Bien hecho."],
  react_to_failed: ["Que paso?", "Necesitas ayuda?"],
  react_to_waiting: ["Que necesitara?", "..."],
};

// Import personality engine to get archetype for unknown agents
import { generatePersonality } from './personalityEngine.js';

export function getAgentPhrase(agentId: string, state: PhraseState): string {
  // 1. Check curated phrases first
  if (AGENT_PHRASES[agentId]?.[state]) {
    const phrases = AGENT_PHRASES[agentId][state]!;
    return phrases[Math.floor(Math.random() * phrases.length)];
  }
  // 2. Try archetype-based phrases for dynamic agents
  const personality = generatePersonality(agentId, agentId, '');
  const archetypePhrases = ARCHETYPE_PHRASES[personality.archetype]?.[state];
  if (archetypePhrases) {
    return archetypePhrases[Math.floor(Math.random() * archetypePhrases.length)];
  }
  // 3. Fall back to generic
  const phrases = GENERIC_PHRASES[state] || ["..."];
  return phrases[Math.floor(Math.random() * phrases.length)];
}

export function getAgentPhrases(agentId: string, state: PhraseState): string[] {
  if (AGENT_PHRASES[agentId]?.[state]) return AGENT_PHRASES[agentId][state]!;
  const personality = generatePersonality(agentId, agentId, '');
  return ARCHETYPE_PHRASES[personality.archetype]?.[state] || GENERIC_PHRASES[state] || ["..."];
}
