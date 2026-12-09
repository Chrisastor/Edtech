import hmac
import os
import uuid
from datetime import date

import aiofiles
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.guardrails import ChildSafetyGuardrails
from app.core.security import (
    create_access_token,
    generate_anonymous_session_hash,
    get_password_hash,
    require_coordinador_utp,
    require_cualquier_rol,
    require_docente,
    require_docente_o_utp,
    verify_password,
)
from app.db.session import get_pg_db
from app.models.sql_models import (
    Asignatura,
    Comunicado,
    Curso,
    DocumentoCurricular,
    EmbeddingVectorial,
    HistorialInteraccionRAG,
    Matricula,
    Rol,
    Usuario,
    VinculoParental,
)
from app.schemas.base_schemas import (
    AsignaturaCreate,
    AsignaturaOut,
    ComunicadoCreate,
    ConsultaRAGRequest,
    ConsultaRAGResponse,
    CursoCreate,
    CursoOut,
    DocumentoCurricularOut,
    MatriculaVinculoCreate,
    TokenResponse,
    UsuarioDocenteCreate,
    UsuarioRegistroPublico,
)
from app.services.pdf_processor import PDFProcessorService
from app.services.rag_engine import HybridRAGEngine

router = APIRouter()


# --- ESQUEMAS AUXILIARES PARA PROVISIÓN UTP Y ACTUALIZACIÓN (CRUD PATCH) ---
class UsuarioCoordinadorUTPCreate(BaseModel):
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


class CursoUpdate(BaseModel):
    nivel_basico: int | None = Field(default=None, ge=1, le=6)
    letra_paralelo: str | None = Field(default=None, min_length=1, max_length=1)
    anio_lectivo: int | None = Field(default=None, ge=2020, le=2100)

    @field_validator("letra_paralelo", mode="before")
    @classmethod
    def normalizar_paralelo(cls, v: str | None) -> str | None:
        return v.strip().upper() if isinstance(v, str) else v


class AsignaturaUpdate(BaseModel):
    nombre_asignatura: str | None = Field(default=None, min_length=1, max_length=80)
    codigo_mineduc: str | None = Field(default=None, min_length=1, max_length=30)

    @field_validator("codigo_mineduc", mode="before")
    @classmethod
    def normalizar_codigo(cls, v: str | None) -> str | None:
        return v.strip().upper() if isinstance(v, str) else v

    @field_validator("nombre_asignatura", mode="before")
    @classmethod
    def limpiar_nombre(cls, v: str | None) -> str | None:
        return v.strip() if isinstance(v, str) else v


class ComunicadoUpdate(BaseModel):
    titulo: str | None = Field(default=None, min_length=1, max_length=150)
    fecha_evento: date | None = None

    @field_validator("titulo", mode="before")
    @classmethod
    def limpiar_titulo(cls, v: str | None) -> str | None:
        return v.strip() if isinstance(v, str) else v


class DocumentoUpdate(BaseModel):
    titulo_guia: str | None = Field(default=None, min_length=1, max_length=250)
    objetivo_oa: str | None = Field(default=None, min_length=1, max_length=250)
    activo_rag: bool | None = None


async def _crear_usuario_en_bd(
    db: AsyncSession,
    *,
    email_login: str,
    password: str,
    nombre_visible: str,
    nombre_rol: str,
    alias_infantil: str | None = None,
) -> TokenResponse:
    email_limpio = email_login.strip().lower()
    existe = await db.execute(select(Usuario).where(Usuario.email_login == email_limpio))
    if existe.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="El correo electrónico ya está registrado.")

    rol_limpio = nombre_rol.strip().upper()
    res_rol = await db.execute(select(Rol).where(Rol.nombre_rol == rol_limpio))
    rol_obj = res_rol.scalar_one_or_none()
    if not rol_obj:
        raise HTTPException(status_code=400, detail="El rol especificado no existe.")

    nuevo_usuario = Usuario(
        rol_id=rol_obj.rol_id,
        email_login=email_limpio,
        password_hash=get_password_hash(password),
        nombre_visible=nombre_visible.strip(),
        alias_infantil=alias_infantil.strip()
        if (rol_limpio == "ESTUDIANTE" and alias_infantil)
        else None,
    )
    db.add(nuevo_usuario)
    await db.commit()
    await db.refresh(nuevo_usuario)

    token = create_access_token(str(nuevo_usuario.usuario_id), rol_obj.nombre_rol)
    return TokenResponse(
        access_token=token,
        rol_activo=rol_obj.nombre_rol,
        usuario_id=nuevo_usuario.usuario_id,
        nombre_visible=nuevo_usuario.nombre_visible,
        alias_infantil=nuevo_usuario.alias_infantil,
    )


# 1. REGISTRO PÚBLICO, PROVISIÓN PROTEGIDA Y LOGIN CON EMISIÓN DE TOKEN JWT (CU-13 / RNF-02)
@router.post(
    "/auth/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Autenticación RBAC"],
)
async def registrar_usuario(
    datos: UsuarioRegistroPublico,
    db: AsyncSession = Depends(get_pg_db),
):
    if datos.nombre_rol not in ("ESTUDIANTE", "APODERADO"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="El registro público solo permite los roles ESTUDIANTE o APODERADO.",
        )

    return await _crear_usuario_en_bd(
        db,
        email_login=datos.email_login,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol=datos.nombre_rol,
        alias_infantil=datos.alias_infantil,
    )


@router.post(
    "/auth/docentes",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Autenticación RBAC"],
)
async def crear_cuenta_docente(
    datos: UsuarioDocenteCreate,
    _utp: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    return await _crear_usuario_en_bd(
        db,
        email_login=datos.email_login,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol="DOCENTE",
        alias_infantil=None,
    )


@router.post(
    "/auth/coordinadores-utp",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Autenticación RBAC"],
)
async def crear_cuenta_coordinador_utp(
    datos: UsuarioCoordinadorUTPCreate,
    x_utp_provision_key: str | None = Header(default=None, alias="X-UTP-Provision-Key"),
    _utp: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    if not settings.UTP_PROVISION_SECRET or not x_utp_provision_key:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Falta la clave de provisión UTP para crear un coordinador.",
        )
    if not hmac.compare_digest(x_utp_provision_key, settings.UTP_PROVISION_SECRET):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Clave de provisión UTP inválida.",
        )

    return await _crear_usuario_en_bd(
        db,
        email_login=datos.email_login,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol="COORDINADOR_UTP",
        alias_infantil=None,
    )


@router.post("/auth/login", response_model=TokenResponse, tags=["Autenticación RBAC"])
async def login_jwt(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_pg_db),
):
    email_normalizado = form_data.username.strip().lower()
    res = await db.execute(
        select(Usuario)
        .options(selectinload(Usuario.rol))
        .where(Usuario.email_login == email_normalizado)
    )
    user = res.scalar_one_or_none()
    if not user or not verify_password(form_data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Correo o contraseña incorrectos",
        )

    token = create_access_token(str(user.usuario_id), user.rol.nombre_rol)
    return TokenResponse(
        access_token=token,
        rol_activo=user.rol.nombre_rol,
        usuario_id=user.usuario_id,
        nombre_visible=user.nombre_visible,
        alias_infantil=user.alias_infantil,
    )


# 2. GESTIÓN DE CURSOS Y ASIGNATURAS (CU-01 / HU-01 + CRUD)
@router.post(
    "/cursos",
    response_model=CursoOut,
    status_code=status.HTTP_201_CREATED,
    tags=["Gestión Académica (Docente)"],
)
async def crear_curso(
    datos: CursoCreate,
    docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    paralelo_upper = datos.letra_paralelo.strip().upper()
    existe_curso = await db.execute(
        select(Curso).where(
            Curso.nivel_basico == datos.nivel_basico,
            Curso.letra_paralelo == paralelo_upper,
            Curso.anio_lectivo == datos.anio_lectivo,
        )
    )
    if existe_curso.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail="Ya existe un curso registrado con ese nivel, paralelo y año lectivo.",
        )

    nuevo_curso = Curso(
        docente_jefe_id=docente.usuario_id,
        nivel_basico=datos.nivel_basico,
        letra_paralelo=paralelo_upper,
        anio_lectivo=datos.anio_lectivo,
    )
    db.add(nuevo_curso)
    await db.commit()
    await db.refresh(nuevo_curso)
    return nuevo_curso


@router.get(
    "/cursos",
    response_model=list[CursoOut],
    tags=["Gestión Académica (Docente)"],
)
async def listar_cursos(
    _usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).order_by(Curso.nivel_basico, Curso.letra_paralelo))
    return res.scalars().all()


@router.get(
    "/cursos/{curso_id}",
    response_model=CursoOut,
    tags=["Gestión Académica (Docente)"],
)
async def obtener_curso(
    curso_id: uuid.UUID,
    _usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")
    return curso


@router.patch(
    "/cursos/{curso_id}",
    response_model=CursoOut,
    tags=["Gestión Académica (Docente)"],
)
async def actualizar_curso(
    curso_id: uuid.UUID,
    datos: CursoUpdate,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    nuevo_nivel = datos.nivel_basico if datos.nivel_basico is not None else curso.nivel_basico
    nuevo_paralelo = (
        datos.letra_paralelo.strip().upper()
        if datos.letra_paralelo is not None
        else curso.letra_paralelo
    )
    nuevo_anio = datos.anio_lectivo if datos.anio_lectivo is not None else curso.anio_lectivo

    duplicado = await db.execute(
        select(Curso).where(
            Curso.curso_id != curso_id,
            Curso.nivel_basico == nuevo_nivel,
            Curso.letra_paralelo == nuevo_paralelo,
            Curso.anio_lectivo == nuevo_anio,
        )
    )
    if duplicado.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail="Ya existe otro curso con ese nivel, paralelo y año lectivo.",
        )

    curso.nivel_basico = nuevo_nivel
    curso.letra_paralelo = nuevo_paralelo
    curso.anio_lectivo = nuevo_anio
    await db.commit()
    await db.refresh(curso)
    return curso


@router.delete(
    "/cursos/{curso_id}",
    status_code=status.HTTP_200_OK,
    tags=["Gestión Académica (Docente)"],
)
async def eliminar_curso(
    curso_id: uuid.UUID,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    await db.delete(curso)
    await db.commit()
    return {"mensaje": "Curso eliminado correctamente", "curso_id": str(curso_id)}


@router.post(
    "/asignaturas",
    response_model=AsignaturaOut,
    status_code=status.HTTP_201_CREATED,
    tags=["Gestión Académica (Docente)"],
)
async def crear_asignatura(
    datos: AsignaturaCreate,
    docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res_curso = await db.execute(select(Curso).where(Curso.curso_id == datos.curso_id))
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    nueva_asig = Asignatura(
        curso_id=datos.curso_id,
        docente_id=docente.usuario_id,
        nombre_asignatura=datos.nombre_asignatura.strip(),
        codigo_mineduc=datos.codigo_mineduc.strip().upper(),
    )
    db.add(nueva_asig)
    await db.commit()
    await db.refresh(nueva_asig)
    return nueva_asig


@router.get(
    "/asignaturas",
    response_model=list[AsignaturaOut],
    tags=["Gestión Académica (Docente)"],
)
async def listar_asignaturas(
    curso_id: uuid.UUID | None = Query(default=None),
    _usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    stmt = select(Asignatura)
    if curso_id:
        stmt = stmt.where(Asignatura.curso_id == curso_id)
    res = await db.execute(stmt.order_by(Asignatura.nombre_asignatura))
    return res.scalars().all()


@router.patch(
    "/asignaturas/{asignatura_id}",
    response_model=AsignaturaOut,
    tags=["Gestión Académica (Docente)"],
)
async def actualizar_asignatura(
    asignatura_id: uuid.UUID,
    datos: AsignaturaUpdate,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Asignatura).where(Asignatura.asignatura_id == asignatura_id))
    asig = res.scalar_one_or_none()
    if not asig:
        raise HTTPException(status_code=404, detail="La asignatura especificada no existe.")

    if datos.nombre_asignatura is not None:
        asig.nombre_asignatura = datos.nombre_asignatura.strip()
    if datos.codigo_mineduc is not None:
        asig.codigo_mineduc = datos.codigo_mineduc.strip().upper()

    await db.commit()
    await db.refresh(asig)
    return asig


@router.delete(
    "/asignaturas/{asignatura_id}",
    status_code=status.HTTP_200_OK,
    tags=["Gestión Académica (Docente)"],
)
async def eliminar_asignatura(
    asignatura_id: uuid.UUID,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Asignatura).where(Asignatura.asignatura_id == asignatura_id))
    asig = res.scalar_one_or_none()
    if not asig:
        raise HTTPException(status_code=404, detail="La asignatura especificada no existe.")

    await db.delete(asig)
    await db.commit()
    return {"mensaje": "Asignatura eliminada correctamente", "asignatura_id": str(asignatura_id)}


# 3. MATRÍCULA Y VÍNCULO PARENTAL (CU-01 / HU-02 + CRUD)
@router.post(
    "/matriculas-vinculo",
    status_code=status.HTTP_201_CREATED,
    tags=["Gestión Académica (Docente)"],
)
async def matricular_y_vincular_apoderado(
    datos: MatriculaVinculoCreate,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res_curso = await db.execute(select(Curso).where(Curso.curso_id == datos.curso_id))
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    res_est = await db.execute(select(Usuario).where(Usuario.usuario_id == datos.estudiante_id))
    if not res_est.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El estudiante especificado no existe.")

    res_apo = await db.execute(select(Usuario).where(Usuario.usuario_id == datos.apoderado_id))
    if not res_apo.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El apoderado especificado no existe.")

    res_mat = await db.execute(
        select(Matricula).where(
            Matricula.curso_id == datos.curso_id,
            Matricula.estudiante_id == datos.estudiante_id,
        )
    )
    if not res_mat.scalar_one_or_none():
        db.add(Matricula(curso_id=datos.curso_id, estudiante_id=datos.estudiante_id))

    res_vinc = await db.execute(
        select(VinculoParental).where(
            VinculoParental.apoderado_id == datos.apoderado_id,
            VinculoParental.estudiante_id == datos.estudiante_id,
        )
    )
    vinculo_existente = res_vinc.scalar_one_or_none()
    if vinculo_existente:
        vinculo_existente.parentesco = datos.parentesco.strip()
        vinculo_existente.autorizado_utp = True
    else:
        db.add(
            VinculoParental(
                apoderado_id=datos.apoderado_id,
                estudiante_id=datos.estudiante_id,
                parentesco=datos.parentesco.strip(),
                autorizado_utp=True,
            )
        )

    await db.commit()
    return {"mensaje": "Alumno matriculado y vinculado exitosamente con su apoderado mediador."}


@router.get(
    "/matriculas-vinculo",
    tags=["Gestión Académica (Docente)"],
)
async def listar_matriculas_curso(
    curso_id: uuid.UUID | None = Query(default=None),
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    stmt = select(Matricula)
    if curso_id:
        stmt = stmt.where(Matricula.curso_id == curso_id)
    res = await db.execute(stmt)
    matriculas = res.scalars().all()
    return [
        {
            "matricula_id": str(m.matricula_id),
            "curso_id": str(m.curso_id),
            "estudiante_id": str(m.estudiante_id),
        }
        for m in matriculas
    ]


@router.delete(
    "/matriculas-vinculo/{matricula_id}",
    status_code=status.HTTP_200_OK,
    tags=["Gestión Académica (Docente)"],
)
async def eliminar_matricula(
    matricula_id: uuid.UUID,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Matricula).where(Matricula.matricula_id == matricula_id))
    matricula = res.scalar_one_or_none()
    if not matricula:
        raise HTTPException(status_code=404, detail="La matrícula especificada no existe.")

    await db.delete(matricula)
    await db.commit()
    return {"mensaje": "Matrícula eliminada correctamente", "matricula_id": str(matricula_id)}


# 4. COMUNICADOS ESCOLARES (CU-03 / HU-05 + CRUD)
@router.post(
    "/comunicados",
    status_code=status.HTTP_201_CREATED,
    tags=["Comunicación Escolar"],
)
async def publicar_comunicado(
    datos: ComunicadoCreate,
    docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res_curso = await db.execute(select(Curso).where(Curso.curso_id == datos.curso_id))
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    comunicado = Comunicado(
        curso_id=datos.curso_id,
        docente_id=docente.usuario_id,
        titulo=datos.titulo.strip(),
        fecha_evento=datos.fecha_evento,
    )
    db.add(comunicado)
    await db.commit()
    await db.refresh(comunicado)
    return {"mensaje": "Comunicado publicado", "comunicado_id": str(comunicado.comunicado_id)}


@router.get(
    "/comunicados",
    tags=["Comunicación Escolar"],
)
async def listar_comunicados(
    curso_id: uuid.UUID | None = Query(default=None),
    _usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    stmt = select(Comunicado)
    if curso_id:
        stmt = stmt.where(Comunicado.curso_id == curso_id)
    res = await db.execute(stmt.order_by(Comunicado.fecha_evento.desc()))
    items = res.scalars().all()
    return [
        {
            "comunicado_id": str(c.comunicado_id),
            "curso_id": str(c.curso_id),
            "docente_id": str(c.docente_id),
            "titulo": c.titulo,
            "fecha_evento": str(c.fecha_evento),
        }
        for c in items
    ]


@router.patch(
    "/comunicados/{comunicado_id}",
    tags=["Comunicación Escolar"],
)
async def actualizar_comunicado(
    comunicado_id: uuid.UUID,
    datos: ComunicadoUpdate,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Comunicado).where(Comunicado.comunicado_id == comunicado_id))
    comunicado = res.scalar_one_or_none()
    if not comunicado:
        raise HTTPException(status_code=404, detail="El comunicado especificado no existe.")

    if datos.titulo is not None:
        comunicado.titulo = datos.titulo.strip()
    if datos.fecha_evento is not None:
        comunicado.fecha_evento = datos.fecha_evento

    await db.commit()
    await db.refresh(comunicado)
    return {
        "mensaje": "Comunicado actualizado",
        "comunicado_id": str(comunicado.comunicado_id),
        "titulo": comunicado.titulo,
        "fecha_evento": str(comunicado.fecha_evento),
    }


@router.delete(
    "/comunicados/{comunicado_id}",
    status_code=status.HTTP_200_OK,
    tags=["Comunicación Escolar"],
)
async def eliminar_comunicado(
    comunicado_id: uuid.UUID,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Comunicado).where(Comunicado.comunicado_id == comunicado_id))
    comunicado = res.scalar_one_or_none()
    if not comunicado:
        raise HTTPException(status_code=404, detail="El comunicado especificado no existe.")

    await db.delete(comunicado)
    await db.commit()
    return {"mensaje": "Comunicado eliminado correctamente", "comunicado_id": str(comunicado_id)}


# 5. CARGA, LISTADO, EDICIÓN Y ELIMINACIÓN DE GUÍAS PDF EN SERVIDOR + PGVECTOR (CU-02 / HU-03 y HU-04)
@router.post(
    "/documentos/subir-y-vectorizar",
    response_model=DocumentoCurricularOut,
    status_code=status.HTTP_201_CREATED,
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def subir_y_vectorizar_guia_pdf(
    asignatura_id: uuid.UUID = Form(...),
    titulo_guia: str = Form(...),
    objetivo_oa: str = Form(..., description="Ej: OA 04 - Pueblos Originarios"),
    activo_rag: bool = Form(True),
    archivo_pdf: UploadFile = File(...),
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    if not archivo_pdf.filename or not archivo_pdf.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Solo se permiten documentos en formato PDF.")

    res_asig = await db.execute(select(Asignatura).where(Asignatura.asignatura_id == asignatura_id))
    if not res_asig.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="La asignatura especificada no existe.")

    contenido_bytes = await archivo_pdf.read()
    hash_archivo = PDFProcessorService.compute_sha256(contenido_bytes)
    chunks = PDFProcessorService.extract_and_chunk_pdf(contenido_bytes)

    nombre_seguro = f"{uuid.uuid4()}_{archivo_pdf.filename.replace(' ', '_')}"
    ruta_fisica = settings.STORAGE_DIR / nombre_seguro

    try:
        async with aiofiles.open(ruta_fisica, "wb") as f:
            await f.write(contenido_bytes)

        nuevo_doc = DocumentoCurricular(
            asignatura_id=asignatura_id,
            titulo_guia=titulo_guia.strip(),
            objetivo_oa=objetivo_oa.strip(),
            nombre_archivo=archivo_pdf.filename,
            ruta_servidor=str(ruta_fisica),
            peso_bytes=len(contenido_bytes),
            hash_sha256=hash_archivo,
            activo_rag=activo_rag,
        )
        db.add(nuevo_doc)
        await db.flush()

        for item in chunks:
            vector_768 = await HybridRAGEngine.generate_embedding_768(item["texto_fragmento"])
            nuevo_emb = EmbeddingVectorial(
                documento_id=nuevo_doc.documento_id,
                chunk_index=item["chunk_index"],
                pagina_origen=item["pagina_origen"],
                texto_fragmento=item["texto_fragmento"],
                embedding=vector_768,
                hash_sha256=item["hash_sha256"],
            )
            db.add(nuevo_emb)

        await db.commit()
        await db.refresh(nuevo_doc)
    except Exception:
        await db.rollback()
        if ruta_fisica.exists():
            try:
                ruta_fisica.unlink()
            except OSError:
                pass
        raise

    respuesta = DocumentoCurricularOut.model_validate(nuevo_doc)
    respuesta.total_chunks_vectorizados = len(chunks)
    return respuesta


@router.get(
    "/documentos",
    response_model=list[DocumentoCurricularOut],
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def listar_documentos(
    asignatura_id: uuid.UUID | None = Query(default=None),
    _usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    stmt = select(DocumentoCurricular)
    if asignatura_id:
        stmt = stmt.where(DocumentoCurricular.asignatura_id == asignatura_id)
    res = await db.execute(stmt)
    docs = res.scalars().all()
    return [DocumentoCurricularOut.model_validate(d) for d in docs]


@router.patch(
    "/documentos/{documento_id}",
    response_model=DocumentoCurricularOut,
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def actualizar_documento(
    documento_id: uuid.UUID,
    datos: DocumentoUpdate,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(DocumentoCurricular).where(DocumentoCurricular.documento_id == documento_id)
    )
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Guía curricular no encontrada.")

    if datos.titulo_guia is not None:
        doc.titulo_guia = datos.titulo_guia.strip()
    if datos.objetivo_oa is not None:
        doc.objetivo_oa = datos.objetivo_oa.strip()
    if datos.activo_rag is not None:
        doc.activo_rag = datos.activo_rag

    await db.commit()
    await db.refresh(doc)
    return DocumentoCurricularOut.model_validate(doc)


@router.delete(
    "/documentos/{documento_id}",
    status_code=status.HTTP_200_OK,
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def eliminar_documento(
    documento_id: uuid.UUID,
    _docente: Usuario = Depends(require_docente),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(DocumentoCurricular).where(DocumentoCurricular.documento_id == documento_id)
    )
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Guía curricular no encontrada.")

    ruta_archivo = doc.ruta_servidor
    await db.delete(doc)
    await db.commit()

    if ruta_archivo and os.path.exists(ruta_archivo):
        try:
            os.remove(ruta_archivo)
        except OSError:
            pass

    return {
        "mensaje": "Guía curricular y vectores eliminados correctamente",
        "documento_id": str(documento_id),
    }


# 6. DESCARGA DE PDF PARA MODO OFFLINE-FIRST EN SQLITE (CU-06 / HU-08 y HU-09)
@router.get("/documentos/{documento_id}/descargar", tags=["Sincronización Offline-First"])
async def descargar_guia_pdf(
    documento_id: uuid.UUID,
    _usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(DocumentoCurricular).where(DocumentoCurricular.documento_id == documento_id)
    )
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Guía curricular no encontrada.")
    if not doc.ruta_servidor or not os.path.exists(doc.ruta_servidor):
        raise HTTPException(
            status_code=404, detail="El archivo físico del PDF no se encuentra en el servidor."
        )
    return FileResponse(
        path=doc.ruta_servidor, filename=doc.nombre_archivo, media_type="application/pdf"
    )


# 7. CONSULTA AL TUTOR IA SOCRÁTICO Y MODO "AYÚDAME A AYUDAR" (CU-05 y CU-08)
@router.post(
    "/rag/consultar",
    response_model=ConsultaRAGResponse,
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def consultar_tutor_rag(
    datos: ConsultaRAGRequest,
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    modo_normalizado = datos.modo_consulta.strip().upper()
    hash_anonimo = generate_anonymous_session_hash(
        str(usuario.usuario_id), str(datos.curso_id)
    )

    es_seguro, estado_guardrail, msg_contencion = ChildSafetyGuardrails.validate_prompt(
        datos.pregunta
    )
    if not es_seguro:
        log_bloq = HistorialInteraccionRAG(
            curso_id=datos.curso_id,
            asignatura_id=datos.asignatura_id,
            hash_sesion_anon=hash_anonimo,
            modo_consulta=modo_normalizado,
            topico_detectado="FILTRO_GUARDRAIL",
            similitud_coseno=0.0,
            guardrail_status=estado_guardrail,
        )
        db.add(log_bloq)
        await db.commit()
        return ConsultaRAGResponse(
            respuesta_tutor=msg_contencion,
            similitud_coseno_max=0.0,
            guardrail_status=estado_guardrail,
            motor_utilizado="GUARDRAIL_DETERMINISTA",
            fuentes_curriculares=[],
        )

    texto_busqueda = await HybridRAGEngine.build_retrieval_query(
        db=db,
        asignatura_id=datos.asignatura_id,
        pregunta_usuario=datos.pregunta,
    )
    vector_pregunta = await HybridRAGEngine.generate_embedding_768(texto_busqueda)
    chunks_relevantes = await HybridRAGEngine.retrieve_relevant_chunks(
        db=db,
        asignatura_id=datos.asignatura_id,
        query_vector=vector_pregunta,
        top_k=3,
    )

    max_sim = max([c["similitud"] for c in chunks_relevantes], default=0.0)
    umbral_efectivo = (
        min(settings.RAG_SIMILARITY_THRESHOLD, 0.45)
        if modo_normalizado == "PADRE"
        else settings.RAG_SIMILARITY_THRESHOLD
    )

    if not chunks_relevantes or max_sim < umbral_efectivo:
        msg_fuera_contexto = (
            "Revisé con mucho cuidado todas las guías que ha subido tu profesor, "
            "pero esa información no aparece en el material de la asignatura. "
            "¡Te recomiendo anotar esta duda para preguntársela al profesor en la próxima clase!"
        )
        log_fuera = HistorialInteraccionRAG(
            curso_id=datos.curso_id,
            asignatura_id=datos.asignatura_id,
            hash_sesion_anon=hash_anonimo,
            modo_consulta=modo_normalizado,
            topico_detectado="FUERA_DE_CONTEXTO_DOCENTE",
            similitud_coseno=max_sim,
            guardrail_status="BLOQUEADO_SIN_CONTEXTO",
        )
        db.add(log_fuera)
        await db.commit()
        return ConsultaRAGResponse(
            respuesta_tutor=msg_fuera_contexto,
            similitud_coseno_max=round(max_sim, 4),
            guardrail_status="BLOQUEADO_SIN_CONTEXTO",
            motor_utilizado="PGVECTOR_THRESHOLD_FILTER",
            fuentes_curriculares=[],
        )

    topico_oa = chunks_relevantes[0]["objetivo_oa"]
    respuesta_ia, motor_usado = await HybridRAGEngine.generate_socratic_response(
        pregunta_usuario=datos.pregunta,
        chunks_recuperados=chunks_relevantes,
        modo=modo_normalizado,
    )

    log_ok = HistorialInteraccionRAG(
        curso_id=datos.curso_id,
        asignatura_id=datos.asignatura_id,
        hash_sesion_anon=hash_anonimo,
        modo_consulta=modo_normalizado,
        topico_detectado=topico_oa,
        similitud_coseno=max_sim,
        guardrail_status="APROBADO",
    )
    db.add(log_ok)
    await db.commit()

    return ConsultaRAGResponse(
        respuesta_tutor=respuesta_ia,
        similitud_coseno_max=round(max_sim, 4),
        guardrail_status="APROBADO",
        motor_utilizado=motor_usado,
        fuentes_curriculares=[
            {
                "guia": c["titulo_guia"],
                "oa": c["objetivo_oa"],
                "pagina": c["pagina_origen"],
                "similitud": round(c["similitud"], 3),
            }
            for c in chunks_relevantes
        ],
    )


# 8. AUDITORÍA ANÓNIMA Y KPI-03 PARA EL DOCENTE Y UTP (CU-04 / HU-06)
@router.get("/rag/metricas-curso/{curso_id}", tags=["Auditoría Docente y KPIs"])
async def obtener_metricas_anonimas_curso(
    curso_id: uuid.UUID,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res_total = await db.execute(
        select(func.count(HistorialInteraccionRAG.interaccion_id)).where(
            HistorialInteraccionRAG.curso_id == curso_id
        )
    )
    total_consultas = res_total.scalar() or 0

    res_aprobadas = await db.execute(
        select(func.count(HistorialInteraccionRAG.interaccion_id)).where(
            HistorialInteraccionRAG.curso_id == curso_id,
            HistorialInteraccionRAG.guardrail_status == "APROBADO",
        )
    )
    aprobadas = res_aprobadas.scalar() or 0

    res_topicos = await db.execute(
        select(
            HistorialInteraccionRAG.topico_detectado,
            func.count(HistorialInteraccionRAG.interaccion_id),
        )
        .where(HistorialInteraccionRAG.curso_id == curso_id)
        .group_by(HistorialInteraccionRAG.topico_detectado)
    )
    desglose_oa = {fila[0]: fila[1] for fila in res_topicos.all() if fila[0]}

    return {
        "curso_id": curso_id,
        "total_interacciones_procesadas": total_consultas,
        "consultas_contextualizadas_exitosas": aprobadas,
        "kpi_03_tasa_precision_rag_porcentaje": round((aprobadas / total_consultas * 100), 2)
        if total_consultas > 0
        else 100.0,
        "objetivos_aprendizaje_mas_consultados": desglose_oa,
    }