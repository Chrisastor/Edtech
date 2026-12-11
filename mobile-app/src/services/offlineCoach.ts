import { obtenerDocumentosLocales } from '../db/sqlite';
import { AyudaOfflineBase, DocumentoLocal, ModoConsulta } from '../types/mobile';

const STOPWORDS = new Set([
  'para', 'como', 'cómo', 'que', 'qué', 'los', 'las', 'del', 'con', 'por',
  'una', 'uno', 'unos', 'unas', 'este', 'esta', 'estos', 'estas', 'sobre',
  'puedo', 'ayuda', 'ayudame', 'ayúdame', 'guia', 'guía', 'tarea', 'hacer',
  'donde', 'dónde', 'cual', 'cuál', 'mas', 'más', 'pero', 'sin', 'en', 'el', 'la',
]);

function normalizarTexto(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function extraerTokens(texto: string): string[] {
  return normalizarTexto(texto)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

function puntuarGuia(doc: DocumentoLocal, tokensPregunta: string[]): number {
  if (tokensPregunta.length === 0) return 0;
  const corpus = normalizarTexto(
    `${doc.titulo_guia} ${doc.objetivo_oa} ${doc.resumen_offline ?? ''}`
  );
  let score = 0;
  for (const tk of tokensPregunta) {
    if (corpus.includes(tk)) {
      score += 1;
    }
  }
  return score;
}

function construirOrientacionConcreta(
  guiaTitulo: string,
  objetivoOa: string,
  resumenOffline: string | null | undefined,
  modo: ModoConsulta
): {
  resumenBase: string;
  pasosSugeridos: string[];
  preguntaReflexion: string;
} {
  const textoTema = normalizarTexto(
    `${guiaTitulo} ${objetivoOa} ${resumenOffline ?? ''}`
  );

  const esRazones =
    textoTema.includes('razon') ||
    textoTema.includes('proporcion') ||
    textoTema.includes('mat06') ||
    textoTema.includes('oa 03') ||
    textoTema.includes('oa03');

  const esLectura =
    textoTema.includes('fabula') ||
    textoTema.includes('lectura') ||
    textoTema.includes('moraleja') ||
    textoTema.includes('len02');

  const esCiencias =
    textoTema.includes('materia') ||
    textoTema.includes('solido') ||
    textoTema.includes('liquido') ||
    textoTema.includes('gaseoso') ||
    textoTema.includes('cn04');

  const resumenLimpio = resumenOffline?.trim();

  if (modo === 'PADRE') {
    if (esRazones) {
      return {
        resumenBase:
          resumenLimpio ||
          'En razones y proporcionalidad, el estudiante compara dos cantidades relacionadas (por ejemplo, partes de una receta o filas de una tabla).',
        pasosSugeridos: [
          '1. Lean juntos el primer ejercicio y pida que identifique los dos datos o cantidades que se comparan.',
          '2. Representen la relación con objetos de la casa (por ejemplo, 2 cucharas y 3 vasos) para ver cómo se mantienen juntos.',
          '3. Pregunte qué ocurre con la segunda cantidad si la primera se duplica o triplica, sin darle el número final.',
        ],
        preguntaReflexion:
          '¿Qué relación nota entre las dos cantidades del ejercicio antes de calcular el resultado final?',
      };
    }

    return {
      resumenBase:
        resumenLimpio ||
        `Guía enfocada en "${objetivoOa}". Ayude a ubicar el ejemplo base de la guía antes de resolver las preguntas.`,
      pasosSugeridos: [
        '1. Pida que lea en voz alta el enunciado de la actividad y señale qué se está pidiendo.',
        '2. Busquen juntos un ejemplo parecido en la guía o en una situación cotidiana del hogar.',
        '3. Deje que intente el primer paso por su cuenta y acompáñelo corrigiendo solo si se bloquea.',
      ],
      preguntaReflexion:
        '¿Qué dato del enunciado es clave para dar el primer paso y cómo podemos comprobarlo?',
    };
  }

  if (esRazones) {
    return {
      resumenBase:
        resumenLimpio ||
        'Una razón compara dos cantidades: fíjate en qué representa el primer número, qué representa el segundo y cómo cambian juntos.',
      pasosSugeridos: [
        '1. Mira el primer ejercicio de la guía y anota qué significa cada uno de los dos números que aparecen.',
        '2. Respeta el orden de la comparación (primero el dato A, luego el dato B) tal como indica la guía.',
        '3. Completa la primera fila o ejemplo en tu cuaderno viendo cómo avanza la relación paso a paso.',
      ],
      preguntaReflexion:
        'Si una cantidad aumenta al doble en esta guía, ¿cómo debería cambiar la otra cantidad relacionada?',
    };
  }

  if (esLectura) {
    return {
      resumenBase:
        resumenLimpio ||
        'En comprensión lectora, identifica qué hacen los personajes, qué problema ocurre y qué enseñanza deja la historia.',
      pasosSugeridos: [
        '1. Relee el párrafo relacionado con tu pregunta y marca quién realiza la acción principal.',
        '2. Anota qué sucede antes y qué cambia al final del relato.',
        '3. Responde con tus palabras qué mensaje o aprendizaje deja ese momento de la lectura.',
      ],
      preguntaReflexion:
        '¿Qué pista del texto te ayuda a entender por qué el personaje actúa así?',
    };
  }

  if (esCiencias) {
    return {
      resumenBase:
        resumenLimpio ||
        'Observa cómo se comporta el material (sólido, líquido o gas) y qué cambia cuando hay calor o enfriamiento.',
      pasosSugeridos: [
        '1. Identifica de qué material o fenómeno habla la pregunta y en qué estado se encuentra al inicio.',
        '2. Revisa si en el problema hay cambio de temperatura, forma o volumen.',
        '3. Escribe en tu cuaderno lo que observas antes y después del cambio.',
      ],
      preguntaReflexion:
        '¿Qué cambio ocurre en el material y qué lo provoca según lo visto en la guía?',
    };
  }

  return {
    resumenBase:
      resumenLimpio ||
      `Guía "${guiaTitulo}" (${objetivoOa}). Comienza ubicando los datos del primer ejercicio y el ejemplo de referencia.`,
    pasosSugeridos: [
      '1. Lee el primer ejercicio y anota qué datos ya conoces y qué te piden encontrar.',
      '2. Revisa el ejemplo o explicación de esa sección en la guía descargada.',
      '3. Haz un primer intento en tu cuaderno antes de enviar la duda al tutor en línea.',
    ],
    preguntaReflexion:
      '¿Cuál es el primer dato o pista de la guía que necesitas revisar para empezar?',
  };
}

export async function generarAyudaOfflineLocal(params: {
  asignaturaId: string;
  pregunta: string;
  modo: ModoConsulta;
}): Promise<AyudaOfflineBase> {
  const docsLocales = await obtenerDocumentosLocales();
  const docsAsignatura = docsLocales.filter(
    (d) => d.asignatura_id === params.asignaturaId && d.activo_rag
  );

  const tokens = extraerTokens(params.pregunta);
  let mejorDoc: DocumentoLocal | undefined = docsAsignatura[0];
  let mejorScore = -1;

  for (const doc of docsAsignatura) {
    const score = puntuarGuia(doc, tokens);
    if (score > mejorScore) {
      mejorScore = score;
      mejorDoc = doc;
    }
  }

  const guiaTitulo =
    mejorDoc?.titulo_guia ?? 'Guía sincronizada de la asignatura';
  const objetivoOa =
    mejorDoc?.objetivo_oa ?? 'Objetivo de Aprendizaje en curso';

  const { resumenBase, pasosSugeridos, preguntaReflexion } =
    construirOrientacionConcreta(
      guiaTitulo,
      objetivoOa,
      mejorDoc?.resumen_offline,
      params.modo
    );

  return {
    guia_titulo: guiaTitulo,
    objetivo_oa: objetivoOa,
    resumen_base: resumenBase,
    pasos_sugeridos: pasosSugeridos,
    pregunta_reflexion: preguntaReflexion,
    generado_en: new Date().toISOString(),
  };
}