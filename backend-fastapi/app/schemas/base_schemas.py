import uuid
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    rol_activo: str
    usuario_id: uuid.UUID
    nombre_visible: str
    alias_infantil: str | None = None


class UsuarioRegistroPublico(BaseModel):
    email_login: EmailStr
    password: str = Field(..., min_length=6)
    nombre_visible: str = Field(..., min_length=1, max_length=100)
    alias_infantil: str | None = Field(default=None, max_length=50)
    nombre_rol: Literal["ESTUDIANTE", "APODERADO"]

    @field_validator("email_login", mode="before")
    @classmethod
    def normalizar_email(cls, v: str) -> str:
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("nombre_rol", mode="before")
    @classmethod
    def normalizar_rol(cls, v: str) -> str:
        return v.strip().upper() if isinstance(v, str) else v

    @field_validator("nombre_visible", "alias_infantil", mode="before")
    @classmethod
    def limpiar_espacios(cls, v: str | None) -> str | None:
        return v.strip() if isinstance(v, str) else v


class UsuarioDocenteCreate(BaseModel):
    email_login: EmailStr
    password: str = Field(..., min_length=8)
    nombre_visible: str = Field(..., min_length=1, max_length=100)

    @field_validator("email_login", mode="before")
    @classmethod
    def normalizar_email(cls, v: str) -> str:
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("nombre_visible", mode="before")
    @classmethod
    def limpiar_nombre(cls, v: str) -> str:
        return v.strip() if isinstance(v, str) else v


class CursoCreate(BaseModel):
    nivel_basico: int = Field(..., ge=1, le=6, description="Restringido a 1° a 6° Básico")
    letra_paralelo: str = Field(..., min_length=1, max_length=1)
    anio_lectivo: int = Field(default=2026, ge=2020, le=2100)

    @field_validator("letra_paralelo", mode="before")
    @classmethod
    def normalizar_paralelo(cls, v: str) -> str:
        return v.strip().upper() if isinstance(v, str) else v


class CursoOut(CursoCreate):
    model_config = ConfigDict(from_attributes=True)

    curso_id: uuid.UUID
    docente_jefe_id: uuid.UUID


class AsignaturaCreate(BaseModel):
    curso_id: uuid.UUID
    nombre_asignatura: str = Field(..., min_length=1, max_length=80)
    codigo_mineduc: str = Field(
        ..., min_length=1, max_length=30, description="Ej: HIS04 para Historia 4° Básico"
    )

    @field_validator("codigo_mineduc", mode="before")
    @classmethod
    def normalizar_codigo_mineduc(cls, v: str) -> str:
        return v.strip().upper() if isinstance(v, str) else v

    @field_validator("nombre_asignatura", mode="before")
    @classmethod
    def limpiar_nombre_asignatura(cls, v: str) -> str:
        return v.strip() if isinstance(v, str) else v


class AsignaturaOut(AsignaturaCreate):
    model_config = ConfigDict(from_attributes=True)

    asignatura_id: uuid.UUID
    docente_id: uuid.UUID


class MatriculaVinculoCreate(BaseModel):
    curso_id: uuid.UUID
    estudiante_id: uuid.UUID
    apoderado_id: uuid.UUID
    parentesco: str = Field(default="Apoderado Titular", min_length=1, max_length=40)

    @field_validator("parentesco", mode="before")
    @classmethod
    def limpiar_parentesco(cls, v: str) -> str:
        return v.strip() if isinstance(v, str) else v


class ComunicadoCreate(BaseModel):
    curso_id: uuid.UUID
    titulo: str = Field(..., min_length=1, max_length=150)
    fecha_evento: date

    @field_validator("titulo", mode="before")
    @classmethod
    def limpiar_titulo_comunicado(cls, v: str) -> str:
        return v.strip() if isinstance(v, str) else v


# --- ESQUEMAS DEL MÓDULO 2 (RAG & DOCUMENTOS) ---
class DocumentoCurricularOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    documento_id: uuid.UUID
    asignatura_id: uuid.UUID
    titulo_guia: str = Field(..., max_length=250)
    objetivo_oa: str = Field(..., max_length=250)
    nombre_archivo: str = Field(..., max_length=255)
    peso_bytes: int
    hash_sha256: str
    activo_rag: bool
    total_chunks_vectorizados: int = 0


class ConsultaRAGRequest(BaseModel):
    curso_id: uuid.UUID
    asignatura_id: uuid.UUID
    pregunta: str = Field(..., min_length=4, max_length=600)
    modo_consulta: str = Field(default="ALUMNO", pattern="^(ALUMNO|PADRE)$")

    @field_validator("modo_consulta", mode="before")
    @classmethod
    def normalizar_modo_consulta(cls, v: str) -> str:
        return v.strip().upper() if isinstance(v, str) else v

    @field_validator("pregunta", mode="before")
    @classmethod
    def limpiar_pregunta(cls, v: str) -> str:
        return v.strip() if isinstance(v, str) else v


class FuenteCurricularOut(BaseModel):
    guia: str
    oa: str
    pagina: int
    similitud: float


class ConsultaRAGResponse(BaseModel):
    respuesta_tutor: str
    similitud_coseno_max: float
    guardrail_status: str
    motor_utilizado: str
    fuentes_curriculares: list[FuenteCurricularOut]