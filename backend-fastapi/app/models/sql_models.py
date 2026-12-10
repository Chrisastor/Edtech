import uuid
from datetime import date, datetime, timezone
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from pgvector.sqlalchemy import Vector
from app.db.session import Base


class Rol(Base):
    __tablename__ = "roles"

    rol_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    nombre_rol: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    permisos_rbac: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class Usuario(Base):
    __tablename__ = "usuarios"

    usuario_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    rol_id: Mapped[int] = mapped_column(ForeignKey("roles.rol_id"), nullable=False)
    email_login: Mapped[str] = mapped_column(
        String(150), unique=True, nullable=False, index=True
    )
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    nombre_visible: Mapped[str] = mapped_column(String(100), nullable=False)
    alias_infantil: Mapped[str | None] = mapped_column(String(50), nullable=True)
    codigo_vinculacion: Mapped[str | None] = mapped_column(
        String(4), unique=True, index=True, nullable=True
    )
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    creado_en: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    rol: Mapped["Rol"] = relationship("Rol", lazy="joined")


class VinculoParental(Base):
    __tablename__ = "vinculo_parental"
    __table_args__ = (
        UniqueConstraint(
            "apoderado_id", "estudiante_id", name="uq_vinculo_apoderado_estudiante"
        ),
    )

    vinculo_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    apoderado_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuarios.usuario_id", ondelete="CASCADE"), nullable=False
    )
    estudiante_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuarios.usuario_id", ondelete="CASCADE"), nullable=False
    )
    parentesco: Mapped[str] = mapped_column(String(50), default="Apoderado Titular")
    autorizado_utp: Mapped[bool] = mapped_column(Boolean, default=True)


class Curso(Base):
    __tablename__ = "cursos"
    __table_args__ = (
        CheckConstraint(
            "nivel_basico >= 1 AND nivel_basico <= 6", name="chk_nivel_basico_1_a_6"
        ),
    )

    curso_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    docente_jefe_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuarios.usuario_id"), nullable=False
    )
    nivel_basico: Mapped[int] = mapped_column(Integer, nullable=False)
    letra_paralelo: Mapped[str] = mapped_column(String(1), nullable=False)
    anio_lectivo: Mapped[int] = mapped_column(Integer, nullable=False, default=2026)


class Matricula(Base):
    __tablename__ = "matriculas"
    __table_args__ = (
        UniqueConstraint(
            "curso_id", "estudiante_id", name="uq_matricula_curso_estudiante"
        ),
    )

    matricula_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    curso_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("cursos.curso_id", ondelete="CASCADE"), nullable=False
    )
    estudiante_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuarios.usuario_id", ondelete="CASCADE"), nullable=False
    )
    estado_alumno: Mapped[str] = mapped_column(String(20), default="ACTIVO")


class Asignatura(Base):
    __tablename__ = "asignaturas"

    asignatura_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    curso_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("cursos.curso_id", ondelete="CASCADE"), nullable=False
    )
    docente_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuarios.usuario_id"), nullable=False
    )
    nombre_asignatura: Mapped[str] = mapped_column(String(80), nullable=False)
    codigo_mineduc: Mapped[str] = mapped_column(String(30), nullable=False)


class Comunicado(Base):
    __tablename__ = "comunicados"

    comunicado_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    curso_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("cursos.curso_id", ondelete="CASCADE"), nullable=False
    )
    docente_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuarios.usuario_id"), nullable=False
    )
    titulo: Mapped[str] = mapped_column(String(150), nullable=False)
    fecha_evento: Mapped[date] = mapped_column(Date, nullable=False)
    creado_en: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class DocumentoCurricular(Base):
    __tablename__ = "documentos_curriculares"

    documento_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )

    asignatura_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("asignaturas.asignatura_id", ondelete="CASCADE"),
        nullable=False
    )

    titulo_guia: Mapped[str] = mapped_column(String(250), nullable=False)
    objetivo_oa: Mapped[str] = mapped_column(String(250), nullable=False)
    nombre_archivo: Mapped[str] = mapped_column(String(255), nullable=False)
    ruta_servidor: Mapped[str] = mapped_column(String(500), nullable=False)
    peso_bytes: Mapped[int] = mapped_column(Integer, nullable=False)

    hash_sha256: Mapped[str] = mapped_column(
        String(64), nullable=False, index=True
    )

    activo_rag: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False
    )

    # Fecha de subida del documento.
    # PostgreSQL genera automáticamente el valor.
    subido_en: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now()
    )


class EmbeddingVectorial(Base):
    __tablename__ = "embeddings_vectoriales"

    embedding_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    documento_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("documentos_curriculares.documento_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    pagina_origen: Mapped[int] = mapped_column(Integer, nullable=False)
    texto_fragmento: Mapped[str] = mapped_column(Text, nullable=False)
    embedding: Mapped[list[float]] = mapped_column(Vector(768), nullable=False)
    hash_sha256: Mapped[str] = mapped_column(String(64), nullable=False)


class HistorialInteraccionRAG(Base):
    __tablename__ = "historial_interacciones_rag"

    interaccion_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    curso_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("cursos.curso_id", ondelete="CASCADE"), nullable=False, index=True
    )
    asignatura_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("asignaturas.asignatura_id", ondelete="CASCADE"), nullable=False
    )
    hash_sesion_anon: Mapped[str] = mapped_column(String(64), nullable=False)
    modo_consulta: Mapped[str] = mapped_column(String(20), nullable=False)
    topico_detectado: Mapped[str | None] = mapped_column(String(120), nullable=True)
    similitud_coseno: Mapped[float] = mapped_column(Float, nullable=False)
    guardrail_status: Mapped[str] = mapped_column(String(80), nullable=False)
    creado_en: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

