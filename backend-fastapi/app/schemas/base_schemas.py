import uuid
from datetime import date
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator


class MensajeChatTurno(BaseModel):
    rol: str = Field(..., pattern="^(USUARIO|TUTOR)$")
    texto: str = Field(..., min_length=1, max_length=2500)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    rol_activo: str
    usuario_id: uuid.UUID
    nombre_visible: str
    alias_infantil: str | None = None
    codigo_vinculacion: str | None = None


class UsuarioRegistroPublico(BaseModel):
    email_login: EmailStr | None = None
    password: str = Field(..., min_length=6, max_length=100)
    nombre_visible: str = Field(..., min_length=2, max_length=100)
    alias_infantil: str | None = Field(default=None, max_length=50)
    nombre_rol: str = Field(..., pattern="^(ESTUDIANTE|APODERADO)$")
    curso_id: uuid.UUID | None = None
    codigo_vinculacion: str | None = Field(default=None, pattern=r"^\d{4}$")
    parentesco: str | None = Field(default="Apoderado Titular", max_length=50)

    @field_validator("email_login", mode="before")
    @classmethod
    def limpiar_email(cls, v: str | None) -> str | None:
        if v is None:
            return None
        limpio = str(v).strip().lower()
        return limpio if limpio else None

    @field_validator("alias_infantil", mode="before")
    @classmethod
    def limpiar_alias(cls, v: str | None) -> str | None:
        if v is None:
            return None
        limpio = str(v).strip()
        return limpio if limpio else None

    @field_validator("nombre_rol", mode="before")
    @classmethod
    def normalizar_rol(cls, v: str) -> str:
        return str(v).strip().upper()

    @field_validator("codigo_vinculacion", mode="before")
    @classmethod
    def limpiar_codigo(cls, v: str | None) -> str | None:
        if v is None:
            return None
        limpio = str(v).strip()
        return limpio if limpio else None

    @model_validator(mode="after")
    def validar_identificador_por_rol(self) -> "UsuarioRegistroPublico":
        if self.nombre_rol == "ESTUDIANTE":
            if not self.alias_infantil or len(self.alias_infantil) < 2:
                raise ValueError("El estudiante debe elegir un apodo o alias infantil de al menos 2 caracteres.")
        elif self.nombre_rol == "APODERADO":
            if not self.email_login:
                raise ValueError("El apoderado debe ingresar un correo electrónico válido.")
        return self


class UsuarioDocenteCreate(BaseModel):
    email_login: EmailStr
    password: str = Field(..., min_length=8, max_length=100)
    nombre_visible: str = Field(..., min_length=2, max_length=100)

    @field_validator("email_login")
    @classmethod
    def normalizar_email(cls, v: EmailStr) -> str:
        return str(v).strip().lower()


class UsuarioCoordinadorUTPCreate(BaseModel):
    email_login: EmailStr
    password: str = Field(..., min_length=10, max_length=100)
    nombre_visible: str = Field(..., min_length=2, max_length=100)

    @field_validator("email_login")
    @classmethod
    def normalizar_email(cls, v: EmailStr) -> str:
        return str(v).strip().lower()


class CursoCreate(BaseModel):
    nivel_basico: int = Field(..., ge=1, le=6, description="Restringido a 1° a 6° Básico")
    letra_paralelo: str = Field(..., min_length=1, max_length=1)
    anio_lectivo: int = Field(default=2026, ge=2020, le=2100)

    @field_validator("letra_paralelo")
    @classmethod
    def normalizar_paralelo(cls, v: str) -> str:
        return v.strip().upper()


class CursoOut(CursoCreate):
    curso_id: uuid.UUID
    docente_jefe_id: uuid.UUID

    class Config:
        from_attributes = True


class AsignaturaCreate(BaseModel):
    curso_id: uuid.UUID
    nombre_asignatura: str = Field(..., min_length=2, max_length=80)
    codigo_mineduc: str = Field(..., min_length=2, max_length=30)

    @field_validator("codigo_mineduc")
    @classmethod
    def normalizar_codigo(cls, v: str) -> str:
        return v.strip().upper()


class AsignaturaOut(AsignaturaCreate):
    asignatura_id: uuid.UUID
    docente_id: uuid.UUID

    class Config:
        from_attributes = True


class MatriculaVinculoCreate(BaseModel):
    curso_id: uuid.UUID
    estudiante_id: uuid.UUID
    apoderado_id: uuid.UUID
    parentesco: str = Field(default="Apoderado Titular", max_length=50)


class ComunicadoCreate(BaseModel):
    curso_id: uuid.UUID
    titulo: str = Field(..., min_length=3, max_length=150)
    fecha_evento: date


class DocumentoCurricularOut(BaseModel):
    documento_id: uuid.UUID
    asignatura_id: uuid.UUID
    titulo_guia: str
    objetivo_oa: str
    nombre_archivo: str
    peso_bytes: int
    hash_sha256: str
    activo_rag: bool
    resumen_offline: str | None = None
    total_chunks_vectorizados: int = 0

    class Config:
        from_attributes = True


class FuenteCurricularOut(BaseModel):
    guia: str
    oa: str
    pagina: int
    similitud: float


class ConsultaRAGRequest(BaseModel):
    curso_id: uuid.UUID
    asignatura_id: uuid.UUID
    pregunta: str = Field(..., min_length=2, max_length=600)
    modo_consulta: str = Field(default="ALUMNO", pattern="^(ALUMNO|PADRE)$")
    historial_chat: list[MensajeChatTurno] = Field(default_factory=list, max_length=8)

    @field_validator("modo_consulta")
    @classmethod
    def normalizar_modo(cls, v: str) -> str:
        return v.strip().upper()


class ConsultaRAGResponse(BaseModel):
    respuesta_tutor: str
    similitud_coseno_max: float
    guardrail_status: str
    motor_utilizado: str
    fuentes_curriculares: list[FuenteCurricularOut]