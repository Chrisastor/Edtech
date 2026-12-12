import logging
import uuid
from typing import Any

import google.generativeai as _genai
import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.sql_models import DocumentoCurricular, EmbeddingVectorial

logger = logging.getLogger(__name__)
genai: Any = _genai

if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "sin_configurar":
    genai.configure(api_key=settings.GEMINI_API_KEY)


class HybridRAGEngine:
    """
    Orquestador del Motor Híbrido RAG (Gemini Cloud API + Gemma Local en RTX 4060).
    Implementa patrón Circuit Breaker para Alta Disponibilidad y soporte de paquete offline.
    """

    SYSTEM_PROMPT_ESTUDIANTE = """Eres un tutor escolar socrático, amable y motivador para niños de 1° a 6° básico en Chile.
REGLAS ESTRICTAS DE CONTENCIÓN PEDAGÓGICA (CURRICULUM NACIONAL MINEDUC):
1. Responde ÚNICA Y EXCLUSIVAMENTE usando la información del [CONTEXTO DEL PROFESOR] entregado abajo. No inventes datos externos.
2. PROHIBIDO ENTREGAR LA RESPUESTA DIRECTA DE LA TAREA. Tu objetivo es dar pistas explicativas paso a paso, usar ejemplos sencillos para niños y terminar con una pregunta reflexiva para que el estudiante descubra la solución por sí mismo.
3. Utiliza español de Chile neutro y cercano (usa "ustedes" o "tú", jamás uses "vosotros")."""

    SYSTEM_PROMPT_APODERADO = """Eres un asesor pedagógico especialista en el Currículum Nacional de Educación Básica de Chile (Modo "Ayúdame a Ayudar").
Estableces comunicación con la madre, padre o apoderado de un estudiante de 1° a 6° básico.
REGLAS ESTRICTAS:
1. Basa tu explicación ÚNICA Y EXCLUSIVAMENTE en el [CONTEXTO DEL PROFESOR] entregado abajo.
2. No resuelvas la tarea del niño. Entrega al adulto una pauta didáctica de 3 pasos: (a) Qué concepto clave busca enseñar el profesor, (b) Un ejemplo cotidiano o analogía de la casa para explicárselo al niño, y (c) Qué preguntas hacerle a su hijo para guiarlo sin frustración."""

    @staticmethod
    async def generate_embedding_768(texto: str) -> list[float]:
        """Genera vector de 768 dimensiones en la RTX 4060 vía Ollama (nomic-embed-text)."""
        texto_limpio = (texto or "").strip()
        if not texto_limpio:
            raise ValueError("No se puede generar embedding para un texto vacío.")

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(
                    f"{settings.OLLAMA_BASE_URL}/api/embeddings",
                    json={"model": settings.OLLAMA_EMBED_MODEL, "prompt": texto_limpio},
                )
                resp.raise_for_status()
                payload = resp.json()
                vector = payload.get("embedding")
                if isinstance(vector, list) and len(vector) >= 768:
                    return [float(x) for x in vector[:768]]
                raise ValueError("Respuesta de embedding de Ollama inválida o incompleta.")
        except Exception as exc:
            logger.warning("Fallo embedding Ollama (%s); evaluando respaldo Gemini.", exc)
            if not settings.GEMINI_API_KEY or settings.GEMINI_API_KEY == "sin_configurar":
                raise RuntimeError(
                    "Fallo al generar embedding en Ollama y GEMINI_API_KEY no está configurada."
                ) from exc

            res = genai.embed_content(
                model="models/text-embedding-004",
                content=texto_limpio,
                output_dimensionality=768,
            )
            embedding = (
                res.get("embedding")
                if isinstance(res, dict)
                else getattr(res, "embedding", None)
            )
            if not isinstance(embedding, list) or len(embedding) != 768:
                raise RuntimeError(
                    "El embedding de respaldo no devolvió exactamente 768 dimensiones."
                )
            return [float(x) for x in embedding]

    @staticmethod
    async def build_retrieval_query(
        db: AsyncSession,
        asignatura_id: uuid.UUID,
        pregunta_usuario: str,
        historial_chat: list[dict[str, str]] | None = None,
    ) -> str:
        """Enriquece la consulta de búsqueda con los títulos, OA activos y contexto previo del chat."""
        stmt = select(
            DocumentoCurricular.titulo_guia, DocumentoCurricular.objetivo_oa
        ).where(
            DocumentoCurricular.asignatura_id == asignatura_id,
            DocumentoCurricular.activo_rag == True,
        )
        res = await db.execute(stmt)
        docs = res.all()

        partes = [pregunta_usuario.strip()]
        if historial_chat:
            ultimos = historial_chat[-2:]
            resumen_turno = " | ".join(
                f"{m.get('rol', 'TURNO')}: {str(m.get('texto', ''))[:220]}"
                for m in ultimos
                if str(m.get("texto", "")).strip()
            )
            if resumen_turno:
                partes.append(f"Contexto previo del chat: {resumen_turno}")

        if docs:
            resumen_guias = "; ".join(
                f"{d.titulo_guia} ({d.objetivo_oa})" for d in docs
            )
            partes.append(f"Material de la asignatura: {resumen_guias}")

        return " — ".join(partes)

    @staticmethod
    async def retrieve_relevant_chunks(
        db: AsyncSession,
        asignatura_id: uuid.UUID,
        query_vector: list[float],
        top_k: int = 3,
    ) -> list[dict]:
        """Búsqueda vectorial HNSW en PostgreSQL (pgvector) mediante similitud del coseno."""
        distancia_coseno = EmbeddingVectorial.embedding.cosine_distance(query_vector)
        similitud_coseno = (1 - distancia_coseno).label("similitud")

        stmt = (
            select(
                EmbeddingVectorial.texto_fragmento,
                EmbeddingVectorial.pagina_origen,
                DocumentoCurricular.titulo_guia,
                DocumentoCurricular.objetivo_oa,
                similitud_coseno,
            )
            .join(
                DocumentoCurricular,
                EmbeddingVectorial.documento_id == DocumentoCurricular.documento_id,
            )
            .where(
                DocumentoCurricular.asignatura_id == asignatura_id,
                DocumentoCurricular.activo_rag == True,
            )
            .order_by(distancia_coseno.asc())
            .limit(top_k)
        )

        result = await db.execute(stmt)
        filas = result.all()

        return [
            {
                "texto_fragmento": f.texto_fragmento,
                "pagina_origen": f.pagina_origen,
                "titulo_guia": f.titulo_guia,
                "objetivo_oa": f.objetivo_oa,
                "similitud": float(f.similitud),
            }
            for f in filas
        ]

    @classmethod
    async def generate_socratic_response(
        cls,
        pregunta_usuario: str,
        chunks_recuperados: list[dict],
        modo: str = "ALUMNO",
        historial_chat: list[dict[str, str]] | None = None,
    ) -> tuple[str, str]:
        modo_limpio = (modo or "ALUMNO").strip().upper()
        contexto_formateado = "\n\n".join(
            [
                f"[Guía: {c.get('titulo_guia', 'Guía')} | {c.get('objetivo_oa', 'OA')} | Pág. {c.get('pagina_origen', '?')}]: {c.get('texto_fragmento', '')}"
                for c in chunks_recuperados
            ]
        )

        historial_formateado = ""
        if historial_chat:
            lineas = [
                f"{'Estudiante/Apoderado' if m.get('rol') == 'USUARIO' else 'Tutor'}: {str(m.get('texto', ''))[:350]}"
                for m in historial_chat[-6:]
                if str(m.get("texto", "")).strip()
            ]
            if lineas:
                historial_formateado = (
                    "--- [CONVERSACIÓN PREVIA] ---\n"
                    + "\n".join(lineas)
                    + "\nNota: Continúa la conversación sin repetir saludos iniciales ni volver a empezar desde cero. "
                    "Valora brevemente lo que respondió el usuario y da el siguiente paso guiado.\n"
                    "-----------------------------\n\n"
                )

        system_instruction = (
            cls.SYSTEM_PROMPT_APODERADO
            if modo_limpio == "PADRE"
            else cls.SYSTEM_PROMPT_ESTUDIANTE
        )
        prompt_final = (
            f"{system_instruction}\n\n"
            f"--- [CONTEXTO DEL PROFESOR] ---\n{contexto_formateado}\n-------------------------------\n\n"
            f"{historial_formateado}"
            f"Consulta del {modo_limpio.lower()}: {pregunta_usuario.strip()}\n"
            f"Respuesta guiada:"
        )

        if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "sin_configurar":
            try:
                model = genai.GenerativeModel(settings.GEMINI_MODEL)
                response = await model.generate_content_async(
                    prompt_final,
                    generation_config={
                        "temperature": 0.1,
                        "max_output_tokens": 450,
                    },
                )
                texto_respuesta = (getattr(response, "text", None) or "").strip()
                if texto_respuesta:
                    return texto_respuesta, "GEMINI_CLOUD_API"
                raise ValueError("Respuesta vacía de Gemini Cloud API.")
            except Exception as e:
                logger.warning(
                    "Circuit breaker activado en Gemini API (%s); conmutando a Ollama.", e
                )

        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                f"{settings.OLLAMA_BASE_URL}/api/generate",
                json={
                    "model": settings.OLLAMA_LLM_MODEL,
                    "prompt": prompt_final,
                    "stream": False,
                    "options": {
                        "temperature": 0.1,
                        "num_predict": 450,
                    },
                },
            )
            resp.raise_for_status()
            data = resp.json()
            texto_ollama = (data.get("response") or "").strip()
            if not texto_ollama:
                raise RuntimeError("Ollama devolvió una respuesta vacía.")
            return texto_ollama, f"OLLAMA_LOCAL_RTX4060 ({settings.OLLAMA_LLM_MODEL})"

    @staticmethod
    async def generate_offline_study_pack(
        titulo_guia: str,
        objetivo_oa: str,
        chunks: list[dict[str, Any]],
    ) -> str:
        """
        Genera una síntesis breve y ligera al vectorizar una guía PDF para apoyar
        el estudio en hogares sin conexión a internet (se guarda en resumen_offline).
        """
        texto_muestra = "\n".join(
            f"[Pág. {c.get('pagina_origen', '?')}] {str(c.get('texto_fragmento', ''))[:450]}"
            for c in chunks[:4]
        )

        fallback_resumen = (
            f"Objetivo ({objetivo_oa}): Guía '{titulo_guia}'. "
            + " ".join(
                f"Pág. {c.get('pagina_origen', '?')}: {str(c.get('texto_fragmento', ''))[:140].strip()}..."
                for c in chunks[:2]
            )
        )[:900]

        prompt = (
            "Eres un asistente pedagógico para educación básica en Chile (1° a 6° básico). "
            "Resume en español, de forma clara y breve (máximo 120 palabras), los conceptos "
            "principales y qué debe observar el estudiante o apoderado en esta guía para "
            "empezar a trabajar sin internet. No des respuestas de ejercicios.\n\n"
            f"Guía: {titulo_guia}\n"
            f"OA: {objetivo_oa}\n"
            f"Extractos:\n{texto_muestra}"
        )

        try:
            if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "sin_configurar":
                model = genai.GenerativeModel(settings.GEMINI_MODEL)
                response = await model.generate_content_async(
                    prompt,
                    generation_config={
                        "temperature": 0.2,
                        "max_output_tokens": 220,
                    },
                )
                texto_respuesta = (getattr(response, "text", None) or "").strip()
                if texto_respuesta:
                    limpio = " ".join(texto_respuesta.split()).strip()
                    return limpio[:900] if len(limpio) >= 30 else fallback_resumen

            async with httpx.AsyncClient(timeout=45.0) as client:
                resp = await client.post(
                    f"{settings.OLLAMA_BASE_URL}/api/generate",
                    json={
                        "model": settings.OLLAMA_LLM_MODEL,
                        "prompt": prompt,
                        "stream": False,
                        "options": {
                            "temperature": 0.2,
                            "num_predict": 220,
                        },
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                texto_ollama = (data.get("response") or "").strip()
                limpio = " ".join(texto_ollama.split()).strip()
                return limpio[:900] if len(limpio) >= 30 else fallback_resumen
        except Exception as exc:
            logger.warning("Fallo al generar resumen_offline (%s); usando respaldo.", exc)
            return fallback_resumen