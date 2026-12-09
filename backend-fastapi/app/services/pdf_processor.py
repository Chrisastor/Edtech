import hashlib
import pymupdf
from fastapi import HTTPException


class PDFProcessorService:
    """
    Subproceso de Ingesta Curricular:
    - Calcula huella SHA-256 del archivo original para sincronización diferencial móvil.
    - Extrae texto limpio por página con PyMuPDF y lo fragmenta en chunks con overlap.
    - Rechaza con HTTP 422 los PDFs escaneados como imagen sin texto seleccionable.
    """

    @staticmethod
    def compute_sha256(file_bytes: bytes) -> str:
        return hashlib.sha256(file_bytes).hexdigest()

    @staticmethod
    def extract_and_chunk_pdf(
        file_bytes: bytes,
        chunk_size_words: int = 380,  # ~500 tokens en español
        overlap_words: int = 60,      # ~80 tokens de solapamiento semántico
    ) -> list[dict]:
        if not file_bytes:
            raise HTTPException(
                status_code=400,
                detail="El archivo PDF recibido está vacío.",
            )

        try:
            doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        except Exception:
            raise HTTPException(
                status_code=400,
                detail="El archivo subido no es un PDF válido o está dañado.",
            )

        chunks_generados: list[dict] = []
        chunk_idx = 0

        try:
            for num_pagina in range(len(doc)):
                pagina = doc.load_page(num_pagina)
                texto_raw = pagina.get_text("text")
                texto_pagina = " ".join(texto_raw.split()) if isinstance(texto_raw, str) else ""

                if not texto_pagina:
                    continue

                palabras = texto_pagina.split(" ")
                inicio = 0

                while inicio < len(palabras):
                    fin = min(inicio + chunk_size_words, len(palabras))
                    fragmento_str = " ".join(palabras[inicio:fin]).strip()

                    if len(fragmento_str) > 30:
                        chunk_hash = hashlib.sha256(
                            fragmento_str.encode("utf-8")
                        ).hexdigest()
                        chunks_generados.append(
                            {
                                "chunk_index": chunk_idx,
                                "pagina_origen": num_pagina + 1,
                                "texto_fragmento": fragmento_str,
                                "hash_sha256": chunk_hash,
                            }
                        )
                        chunk_idx += 1

                    if fin == len(palabras):
                        break
                    inicio += chunk_size_words - overlap_words
        finally:
            doc.close()

        if not chunks_generados:
            raise HTTPException(
                status_code=422,
                detail=(
                    "El PDF no contiene texto seleccionable legible (posible imagen escaneada). "
                    "Suba una guía digital con texto válido para evitar alucinaciones en el motor RAG."
                ),
            )

        return chunks_generados