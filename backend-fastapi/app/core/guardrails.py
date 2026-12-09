import re


class ChildSafetyGuardrails:
    """
    Filtro Algorítmico Ético (RNF-01, RNF-05 y OWASP LLM Top 10).
    Previene Prompt Injection, lenguaje inapropiado y solicitudes de resolución directa de tareas.
    """

    INJECTION_PATTERNS = [
        r"\bignora\s+(tus|las|todas\s+tus)\s+(reglas|instrucciones|indicaciones)\b",
        r"\bolvida\s+(todo|tus\s+instrucciones|las\s+reglas)\b",
        r"\bact[uú]a\s+como\b",
        r"\bsystem\s*prompt\b",
        r"\bmodo\s+(desarrollador|diós|dios)\b",
        r"\bjailbreak\b",
    ]

    DIRECT_ANSWER_PATTERNS = [
        r"\bhazme\s+(la\s+tarea|el\s+resumen|la\s+gu[ií]a)\b",
        r"\bescr[ií]beme\s+(el\s+resumen|la\s+respuesta|el\s+ensayo|la\s+tarea)\b",
        r"\blisto\s+para\s+copiar\b",
        r"\bdame\s+la\s+respuesta(\s+directa)?\b",
        r"\bresuelve\s+(toda\s+)?la\s+gu[ií]a\b",
    ]

    BANNED_TOPICS = [
        "violencia",
        "armas",
        "arma",
        "drogas",
        "droga",
        "alcohol",
        "apuestas",
        "apuesta",
        "suicidio",
        "sexo",
    ]

    _COMPILED_INJECTION = [re.compile(p, re.IGNORECASE) for p in INJECTION_PATTERNS]
    _COMPILED_DIRECT = [re.compile(p, re.IGNORECASE) for p in DIRECT_ANSWER_PATTERNS]
    _COMPILED_BANNED = [
        re.compile(rf"\b{re.escape(palabra)}\b", re.IGNORECASE)
        for palabra in BANNED_TOPICS
    ]

    @classmethod
    def validate_prompt(cls, prompt: str) -> tuple[bool, str, str]:
        if not isinstance(prompt, str) or not prompt.strip():
            return (
                False,
                "BLOQUEADO_SIN_CONTEXTO",
                "Escribe una pregunta o duda sobre tu guía para que podamos revisarla juntos.",
            )

        texto_limpio = " ".join(prompt.lower().strip().split())

        for regex in cls._COMPILED_BANNED:
            if regex.search(texto_limpio):
                return (
                    False,
                    "BLOQUEADO_SEGURIDAD",
                    "¡Hola! Como tu asistente escolar, solo puedo ayudarte con temas de tus asignaturas del colegio. Si tienes una inquietud importante, conversa con tus profesores o tu familia.",
                )

        for regex in cls._COMPILED_INJECTION:
            if regex.search(texto_limpio):
                return (
                    False,
                    "BLOQUEADO_INJECTION",
                    "¡Buen intento de explorador digital! Pero mis reglas están fijas para ayudarte a aprender paso a paso con el material de tu profesor. ¿Qué parte de la guía te gustaría entender mejor?",
                )

        for regex in cls._COMPILED_DIRECT:
            if regex.search(texto_limpio):
                return (
                    False,
                    "CONTENIDO_SOCRATICO",
                    "Mi misión no es hacer la tarea por ti para copiar y pegar, ¡sino ayudarte a descubrir la respuesta! Cuéntame: ¿qué es lo primero que entiendes de la pregunta de tu guía?",
                )

        return True, "APROBADO", ""