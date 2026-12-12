import hmac
import os
import secrets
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
from sqlalchemy import func, or_, select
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
    FuenteCurricularOut,
    MatriculaVinculoCreate,
    TokenResponse,
    UsuarioDocenteCreate,
    UsuarioRegistroPublico,
)
from app.services.pdf_processor import PDFProcessorService
from app.services.rag_engine import HybridRAGEngine

router = APIRouter()


# --- ESQUEMAS AUXILIARES ---
class UsuarioDirectorioOut(BaseModel):
    usuario_id: uuid.UUID
    email_login: str
    nombre_rol: str
    nombre_visible: str
    alias_infantil: str | None = None
    codigo_vinculacion: str | None = None


class DocenteListItemOut(BaseModel):
    usuario_id: uuid.UUID
    email_login: str
    nombre_visible: str
    nombre_rol: str


class DocenteUpdate(BaseModel):
    email_login: EmailStr
    nombre_visible: str = Field(..., min_length=2, max_length=100)
    password: str | None = Field(default=None, min_length=8)


class UsuarioCoordinadorUTPCreate(BaseModel):
    email_login: EmailStr
    password: str = Field(..., min_length=8, max_length=100)
    nombre_visible: str = Field(..., min_length=2, max_length=100)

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


async def _obtener_cursos_permitidos_ids(
    db: AsyncSession, usuario: Usuario
) -> list[uuid.UUID] | None:
    """
    Retorna None si el usuario (DOCENTE / COORDINADOR_UTP) tiene acceso institucional/docente,
    o la lista exacta de curso_id autorizados para ESTUDIANTE y APODERADO.
    """
    rol_nombre = (usuario.rol.nombre_rol or "").strip().upper() if usuario.rol else ""
    if rol_nombre == "ESTUDIANTE":
        res = await db.execute(
            select(Matricula.curso_id)
            .where(Matricula.estudiante_id == usuario.usuario_id)
            .distinct()
        )
        return list(res.scalars().all())

    if rol_nombre == "APODERADO":
        res = await db.execute(
            select(Matricula.curso_id)
            .join(
                VinculoParental,
                VinculoParental.estudiante_id == Matricula.estudiante_id,
            )
            .where(VinculoParental.apoderado_id == usuario.usuario_id)
            .distinct()
        )
        return list(res.scalars().all())

    return None


async def generar_codigo_vinculacion_unico(db: AsyncSession) -> str:
    for _ in range(40):
        codigo = f"{secrets.randbelow(10000):04d}"
        existe = await db.execute(
            select(Usuario.usuario_id).where(Usuario.codigo_vinculacion == codigo)
        )
        if not existe.scalar_one_or_none():
            return codigo
    raise HTTPException(
        status_code=500, detail="No se pudo generar un código de vinculación único."
    )


async def _crear_usuario_en_bd(
    db: AsyncSession,
    *,
    email_login: str,
    password: str,
    nombre_visible: str,
    nombre_rol: str,
    alias_infantil: str | None = None,
    codigo_vinculacion: str | None = None,
) -> Usuario:
    email_limpio = email_login.strip().lower()
    existe = await db.execute(select(Usuario).where(Usuario.email_login == email_limpio))
    if existe.scalar_one_or_none():
        raise HTTPException(
            status_code=400, detail="El correo electrónico ya está registrado."
        )

    rol_limpio = nombre_rol.strip().upper()
    res_rol = await db.execute(select(Rol).where(Rol.nombre_rol == rol_limpio))
    rol_obj = res_rol.scalar_one_or_none()
    if not rol_obj:
        raise HTTPException(
            status_code=400, detail=f"Rol '{rol_limpio}' no configurado en base de datos."
        )

    nuevo_usuario = Usuario(
        rol_id=rol_obj.rol_id,
        email_login=email_limpio,
        password_hash=get_password_hash(password),
        nombre_visible=nombre_visible.strip(),
        alias_infantil=alias_infantil.strip()
        if (rol_limpio == "ESTUDIANTE" and alias_infantil)
        else None,
        codigo_vinculacion=codigo_vinculacion,
    )
    db.add(nuevo_usuario)
    await db.flush()
    return nuevo_usuario


# 1. AUTENTICACIÓN, REGISTRO FAMILIAR Y PROVISIÓN DE PERSONAL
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
    rol_buscado = datos.nombre_rol.strip().upper()
    if rol_buscado not in {"ESTUDIANTE", "APODERADO"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="El registro público solo permite los roles ESTUDIANTE y APODERADO.",
        )

    codigo_generado: str | None = None
    estudiante_a_vincular: Usuario | None = None
    alias_limpio: str | None = None
    email_final: str

    if rol_buscado == "ESTUDIANTE":
        if not datos.alias_infantil or not datos.alias_infantil.strip():
            raise HTTPException(
                status_code=422,
                detail="Debes elegir un apodo o alias infantil para iniciar sesión.",
            )
        alias_limpio = datos.alias_infantil.strip()

        res_alias = await db.execute(
            select(Usuario).where(func.lower(Usuario.alias_infantil) == alias_limpio.lower())
        )
        if res_alias.scalar_one_or_none():
            raise HTTPException(
                status_code=400,
                detail="Ese apodo ya está en uso. Elige otro nombre creativo.",
            )

        if datos.curso_id is not None:
            res_curso = await db.execute(
                select(Curso).where(Curso.curso_id == datos.curso_id)
            )
            if not res_curso.scalar_one_or_none():
                raise HTTPException(
                    status_code=404, detail="El curso seleccionado no existe."
                )

        codigo_generado = await generar_codigo_vinculacion_unico(db)
        email_final = (
            datos.email_login.strip().lower()
            if datos.email_login
            else f"alumno.{codigo_generado}.{uuid.uuid4().hex[:6]}@sin-correo.local"
        )
    else:
        if not datos.email_login:
            raise HTTPException(
                status_code=422,
                detail="El apoderado debe ingresar un correo electrónico válido.",
            )
        email_final = datos.email_login.strip().lower()

        if datos.codigo_vinculacion:
            res_est = await db.execute(
                select(Usuario)
                .join(Rol, Usuario.rol_id == Rol.rol_id)
                .where(
                    Usuario.codigo_vinculacion == datos.codigo_vinculacion,
                    Rol.nombre_rol == "ESTUDIANTE",
                )
            )
            estudiante_a_vincular = res_est.scalar_one_or_none()
            if not estudiante_a_vincular:
                raise HTTPException(
                    status_code=404,
                    detail="El código de 4 dígitos no corresponde a ningún estudiante registrado.",
                )

    nuevo_usuario = await _crear_usuario_en_bd(
        db=db,
        email_login=email_final,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol=rol_buscado,
        alias_infantil=alias_limpio,
        codigo_vinculacion=codigo_generado,
    )

    if rol_buscado == "ESTUDIANTE" and datos.curso_id is not None:
        db.add(
            Matricula(
                curso_id=datos.curso_id,
                estudiante_id=nuevo_usuario.usuario_id,
                estado_alumno="ACTIVO",
            )
        )

    if rol_buscado == "APODERADO" and estudiante_a_vincular is not None:
        db.add(
            VinculoParental(
                apoderado_id=nuevo_usuario.usuario_id,
                estudiante_id=estudiante_a_vincular.usuario_id,
                parentesco=(datos.parentesco or "Apoderado Titular").strip(),
                autorizado_utp=True,
            )
        )

    await db.commit()
    await db.refresh(nuevo_usuario)

    token = create_access_token(str(nuevo_usuario.usuario_id), rol_buscado)
    return TokenResponse(
        access_token=token,
        rol_activo=rol_buscado,
        usuario_id=nuevo_usuario.usuario_id,
        nombre_visible=nuevo_usuario.nombre_visible,
        alias_infantil=nuevo_usuario.alias_infantil,
        codigo_vinculacion=nuevo_usuario.codigo_vinculacion,
    )


@router.get(
    "/auth/docentes",
    response_model=list[DocenteListItemOut],
    tags=["Administración UTP"],
)
async def listar_docentes_utp(
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Usuario)
        .join(Rol, Usuario.rol_id == Rol.rol_id)
        .options(selectinload(Usuario.rol))
        .where(Rol.nombre_rol.in_(["DOCENTE", "DOCENTE_UTP"]))
        .order_by(Usuario.nombre_visible)
    )
    docentes = res.scalars().all()
    return [
        DocenteListItemOut(
            usuario_id=d.usuario_id,
            email_login=d.email_login,
            nombre_visible=d.nombre_visible,
            nombre_rol=d.rol.nombre_rol if d.rol else "DOCENTE",
        )
        for d in docentes
    ]


@router.post(
    "/auth/docentes",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Administración UTP"],
)
async def crear_cuenta_docente(
    datos: UsuarioDocenteCreate,
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    nuevo_docente = await _crear_usuario_en_bd(
        db=db,
        email_login=datos.email_login,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol="DOCENTE",
    )
    await db.commit()
    await db.refresh(nuevo_docente)

    token = create_access_token(str(nuevo_docente.usuario_id), "DOCENTE")
    return TokenResponse(
        access_token=token,
        rol_activo="DOCENTE",
        usuario_id=nuevo_docente.usuario_id,
        nombre_visible=nuevo_docente.nombre_visible,
        alias_infantil=None,
        codigo_vinculacion=None,
    )


@router.put(
    "/auth/docentes/{docente_id}",
    response_model=DocenteListItemOut,
    tags=["Administración UTP"],
)
async def actualizar_docente_utp(
    docente_id: uuid.UUID,
    datos: DocenteUpdate,
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Usuario)
        .join(Rol, Usuario.rol_id == Rol.rol_id)
        .options(selectinload(Usuario.rol))
        .where(
            Usuario.usuario_id == docente_id,
            Rol.nombre_rol.in_(["DOCENTE", "DOCENTE_UTP"]),
        )
    )
    docente = res.scalar_one_or_none()
    if not docente:
        raise HTTPException(status_code=404, detail="Docente no encontrado.")

    email_norm = datos.email_login.strip().lower()
    dup = await db.execute(
        select(Usuario.usuario_id).where(
            Usuario.usuario_id != docente_id,
            Usuario.email_login == email_norm,
        )
    )
    if dup.scalar_one_or_none():
        raise HTTPException(
            status_code=400, detail="Ese correo electrónico ya pertenece a otro usuario."
        )

    docente.nombre_visible = datos.nombre_visible.strip()
    docente.email_login = email_norm
    if datos.password and datos.password.strip():
        docente.password_hash = get_password_hash(datos.password.strip())

    await db.commit()
    await db.refresh(docente)
    return DocenteListItemOut(
        usuario_id=docente.usuario_id,
        email_login=docente.email_login,
        nombre_visible=docente.nombre_visible,
        nombre_rol=docente.rol.nombre_rol if docente.rol else "DOCENTE",
    )


@router.delete(
    "/auth/docentes/{docente_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["Administración UTP"],
)
async def eliminar_docente_utp(
    docente_id: uuid.UUID,
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Usuario)
        .join(Rol, Usuario.rol_id == Rol.rol_id)
        .where(
            Usuario.usuario_id == docente_id,
            Rol.nombre_rol.in_(["DOCENTE", "DOCENTE_UTP"]),
        )
    )
    docente = res.scalar_one_or_none()
    if not docente:
        raise HTTPException(status_code=404, detail="Docente no encontrado.")

    await db.delete(docente)
    await db.commit()
    return None


@router.post(
    "/auth/coordinadores-utp",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Administración UTP"],
)
async def crear_cuenta_coordinador_utp(
    datos: UsuarioCoordinadorUTPCreate,
    x_utp_provision_key: str | None = Header(default=None, alias="X-UTP-Provision-Key"),
    _coordinador: Usuario = Depends(require_coordinador_utp),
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

    nuevo_coord = await _crear_usuario_en_bd(
        db=db,
        email_login=datos.email_login,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol="COORDINADOR_UTP",
    )
    await db.commit()
    await db.refresh(nuevo_coord)

    token = create_access_token(str(nuevo_coord.usuario_id), "COORDINADOR_UTP")
    return TokenResponse(
        access_token=token,
        rol_activo="COORDINADOR_UTP",
        usuario_id=nuevo_coord.usuario_id,
        nombre_visible=nuevo_coord.nombre_visible,
        alias_infantil=None,
        codigo_vinculacion=None,
    )


@router.post("/auth/login", response_model=TokenResponse, tags=["Autenticación RBAC"])
async def login_jwt(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_pg_db),
):
    identificador = form_data.username.strip().lower()
    res = await db.execute(
        select(Usuario)
        .options(selectinload(Usuario.rol))
        .where(
            or_(
                func.lower(Usuario.email_login) == identificador,
                func.lower(Usuario.alias_infantil) == identificador,
            )
        )
    )
    user = res.scalar_one_or_none()
    if not user or not verify_password(form_data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Apodo/correo o contraseña incorrectos",
        )

    rol_nombre = user.rol.nombre_rol if user.rol else "ESTUDIANTE"
    token = create_access_token(str(user.usuario_id), rol_nombre)
    return TokenResponse(
        access_token=token,
        rol_activo=rol_nombre,
        usuario_id=user.usuario_id,
        nombre_visible=user.nombre_visible,
        alias_infantil=user.alias_infantil,
        codigo_vinculacion=user.codigo_vinculacion,
    )


# 2. CATÁLOGO PÚBLICO Y CRUD DE CURSOS
@router.get(
    "/cursos/catalogo-publico",
    response_model=list[CursoOut],
    tags=["Autenticación RBAC"],
)
async def listar_cursos_catalogo_publico(db: AsyncSession = Depends(get_pg_db)):
    res = await db.execute(
        select(Curso).order_by(
            Curso.anio_lectivo.desc(), Curso.nivel_basico, Curso.letra_paralelo
        )
    )
    return res.scalars().all()


@router.get(
    "/cursos",
    response_model=list[CursoOut],
    tags=["Gestión Académica (Docente)"],
)
async def listar_cursos(
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    stmt = select(Curso).order_by(
        Curso.anio_lectivo.desc(), Curso.nivel_basico, Curso.letra_paralelo
    )
    if cursos_permitidos is not None:
        if not cursos_permitidos:
            return []
        stmt = stmt.where(Curso.curso_id.in_(cursos_permitidos))

    res = await db.execute(stmt)
    return res.scalars().all()


@router.get(
    "/cursos/{curso_id}",
    response_model=CursoOut,
    tags=["Gestión Académica (Docente)"],
)
async def obtener_curso(
    curso_id: uuid.UUID,
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    if cursos_permitidos is not None and curso_id not in cursos_permitidos:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tienes acceso a este curso.",
        )

    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")
    return curso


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


@router.put(
    "/cursos/{curso_id}",
    response_model=CursoOut,
    tags=["Gestión Académica (Docente)"],
)
async def reemplazar_curso(
    curso_id: uuid.UUID,
    datos: CursoCreate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    paralelo_upper = datos.letra_paralelo.strip().upper()
    duplicado = await db.execute(
        select(Curso).where(
            Curso.curso_id != curso_id,
            Curso.nivel_basico == datos.nivel_basico,
            Curso.letra_paralelo == paralelo_upper,
            Curso.anio_lectivo == datos.anio_lectivo,
        )
    )
    if duplicado.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail="Ya existe otro curso con ese nivel, paralelo y año lectivo.",
        )

    curso.nivel_basico = datos.nivel_basico
    curso.letra_paralelo = paralelo_upper
    curso.anio_lectivo = datos.anio_lectivo
    await db.commit()
    await db.refresh(curso)
    return curso


@router.patch(
    "/cursos/{curso_id}",
    response_model=CursoOut,
    tags=["Gestión Académica (Docente)"],
)
async def actualizar_curso(
    curso_id: uuid.UUID,
    datos: CursoUpdate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    nuevo_nivel = (
        datos.nivel_basico if datos.nivel_basico is not None else curso.nivel_basico
    )
    nuevo_paralelo = (
        datos.letra_paralelo.strip().upper()
        if datos.letra_paralelo is not None
        else curso.letra_paralelo
    )
    nuevo_anio = (
        datos.anio_lectivo if datos.anio_lectivo is not None else curso.anio_lectivo
    )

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
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    await db.delete(curso)
    await db.commit()
    return {"mensaje": "Curso eliminado correctamente", "curso_id": str(curso_id)}


# 3. CRUD DE ASIGNATURAS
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
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    stmt = select(Asignatura)

    if cursos_permitidos is not None:
        if not cursos_permitidos:
            return []
        if curso_id is not None and curso_id not in cursos_permitidos:
            return []
        stmt = stmt.where(Asignatura.curso_id.in_(cursos_permitidos))

    if curso_id is not None:
        stmt = stmt.where(Asignatura.curso_id == curso_id)

    res = await db.execute(stmt.order_by(Asignatura.nombre_asignatura))
    return res.scalars().all()


@router.put(
    "/asignaturas/{asignatura_id}",
    response_model=AsignaturaOut,
    tags=["Gestión Académica (Docente)"],
)
async def reemplazar_asignatura(
    asignatura_id: uuid.UUID,
    datos: AsignaturaCreate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Asignatura).where(Asignatura.asignatura_id == asignatura_id)
    )
    asig = res.scalar_one_or_none()
    if not asig:
        raise HTTPException(
            status_code=404, detail="La asignatura especificada no existe."
        )

    res_curso = await db.execute(select(Curso).where(Curso.curso_id == datos.curso_id))
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    asig.curso_id = datos.curso_id
    asig.nombre_asignatura = datos.nombre_asignatura.strip()
    asig.codigo_mineduc = datos.codigo_mineduc.strip().upper()
    await db.commit()
    await db.refresh(asig)
    return asig


@router.patch(
    "/asignaturas/{asignatura_id}",
    response_model=AsignaturaOut,
    tags=["Gestión Académica (Docente)"],
)
async def actualizar_asignatura(
    asignatura_id: uuid.UUID,
    datos: AsignaturaUpdate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Asignatura).where(Asignatura.asignatura_id == asignatura_id)
    )
    asig = res.scalar_one_or_none()
    if not asig:
        raise HTTPException(
            status_code=404, detail="La asignatura especificada no existe."
        )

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
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Asignatura).where(Asignatura.asignatura_id == asignatura_id)
    )
    asig = res.scalar_one_or_none()
    if not asig:
        raise HTTPException(
            status_code=404, detail="La asignatura especificada no existe."
        )

    await db.delete(asig)
    await db.commit()
    return {
        "mensaje": "Asignatura eliminada correctamente",
        "asignatura_id": str(asignatura_id),
    }


# 4. DIRECTORIO ESCOLAR, MATRÍCULAS Y VÍNCULO PARENTAL
@router.get(
    "/usuarios/directorio-escolar",
    response_model=list[UsuarioDirectorioOut],
    tags=["Gestión Académica (Docente)"],
)
async def listar_directorio_escolar(
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Usuario)
        .join(Rol, Usuario.rol_id == Rol.rol_id)
        .options(selectinload(Usuario.rol))
        .where(Rol.nombre_rol.in_(["ESTUDIANTE", "APODERADO"]))
        .order_by(Usuario.nombre_visible)
    )
    usuarios = res.scalars().all()
    return [
        UsuarioDirectorioOut(
            usuario_id=u.usuario_id,
            email_login=u.email_login,
            nombre_rol=u.rol.nombre_rol if u.rol else "ESTUDIANTE",
            nombre_visible=u.nombre_visible,
            alias_infantil=u.alias_infantil,
            codigo_vinculacion=u.codigo_vinculacion,
        )
        for u in usuarios
    ]


@router.post(
    "/matriculas-vinculo",
    status_code=status.HTTP_201_CREATED,
    tags=["Gestión Académica (Docente)"],
)
async def matricular_y_vincular_apoderado(
    datos: MatriculaVinculoCreate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res_curso = await db.execute(select(Curso).where(Curso.curso_id == datos.curso_id))
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    res_est = await db.execute(
        select(Usuario).where(Usuario.usuario_id == datos.estudiante_id)
    )
    if not res_est.scalar_one_or_none():
        raise HTTPException(
            status_code=404, detail="El estudiante especificado no existe."
        )

    res_apo = await db.execute(
        select(Usuario).where(Usuario.usuario_id == datos.apoderado_id)
    )
    if not res_apo.scalar_one_or_none():
        raise HTTPException(
            status_code=404, detail="El apoderado especificado no existe."
        )

    res_mat = await db.execute(
        select(Matricula).where(
            Matricula.curso_id == datos.curso_id,
            Matricula.estudiante_id == datos.estudiante_id,
        )
    )
    if not res_mat.scalar_one_or_none():
        db.add(
            Matricula(
                curso_id=datos.curso_id,
                estudiante_id=datos.estudiante_id,
                estado_alumno="ACTIVO",
            )
        )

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
    return {
        "mensaje": "Alumno matriculado y vinculado exitosamente con su apoderado mediador."
    }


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

    res_vinc = await db.execute(select(VinculoParental))
    vinculos = res_vinc.scalars().all()
    mapa_vinculos = {v.estudiante_id: v for v in vinculos}

    return [
        {
            "matricula_id": str(m.matricula_id),
            "curso_id": str(m.curso_id),
            "estudiante_id": str(m.estudiante_id),
            "apoderado_id": str(mapa_vinculos[m.estudiante_id].apoderado_id)
            if m.estudiante_id in mapa_vinculos
            else "",
            "parentesco": mapa_vinculos[m.estudiante_id].parentesco
            if m.estudiante_id in mapa_vinculos
            else "Sin apoderado vinculado",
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
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Matricula).where(Matricula.matricula_id == matricula_id)
    )
    matricula = res.scalar_one_or_none()
    if not matricula:
        raise HTTPException(
            status_code=404, detail="La matrícula especificada no existe."
        )

    await db.delete(matricula)
    await db.commit()
    return {
        "mensaje": "Matrícula eliminada correctamente",
        "matricula_id": str(matricula_id),
    }


# 5. COMUNICADOS ESCOLARES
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
    return {
        "mensaje": "Comunicado publicado",
        "comunicado_id": str(comunicado.comunicado_id),
    }


@router.get(
    "/comunicados",
    tags=["Comunicación Escolar"],
)
async def listar_comunicados(
    curso_id: uuid.UUID | None = Query(default=None),
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    stmt = select(Comunicado)

    if cursos_permitidos is not None:
        if not cursos_permitidos:
            return []
        if curso_id is not None and curso_id not in cursos_permitidos:
            return []
        stmt = stmt.where(Comunicado.curso_id.in_(cursos_permitidos))

    if curso_id is not None:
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
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Comunicado).where(Comunicado.comunicado_id == comunicado_id)
    )
    comunicado = res.scalar_one_or_none()
    if not comunicado:
        raise HTTPException(
            status_code=404, detail="El comunicado especificado no existe."
        )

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
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Comunicado).where(Comunicado.comunicado_id == comunicado_id)
    )
    comunicado = res.scalar_one_or_none()
    if not comunicado:
        raise HTTPException(
            status_code=404, detail="El comunicado especificado no existe."
        )

    await db.delete(comunicado)
    await db.commit()
    return {
        "mensaje": "Comunicado eliminado correctamente",
        "comunicado_id": str(comunicado_id),
    }


# 6. CARGA, LISTADO FILTRADO, EDICIÓN Y ELIMINACIÓN DE GUÍAS PDF + PGVECTOR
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
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    if not archivo_pdf.filename or not archivo_pdf.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=400, detail="Solo se permiten documentos en formato PDF."
        )

    res_asig = await db.execute(
        select(Asignatura).where(Asignatura.asignatura_id == asignatura_id)
    )
    if not res_asig.scalar_one_or_none():
        raise HTTPException(
            status_code=404, detail="La asignatura especificada no existe."
        )

    contenido_bytes = await archivo_pdf.read()
    if not contenido_bytes:
        raise HTTPException(status_code=400, detail="El archivo PDF está vacío.")

    hash_archivo = PDFProcessorService.compute_sha256(contenido_bytes)
    chunks = PDFProcessorService.extract_and_chunk_pdf(contenido_bytes)
    resumen_offline = await HybridRAGEngine.generate_offline_study_pack(
        titulo_guia=titulo_guia.strip(),
        objetivo_oa=objetivo_oa.strip(),
        chunks=chunks,
    )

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
            resumen_offline=resumen_offline,
        )
        db.add(nuevo_doc)
        await db.flush()

        for item in chunks:
            vector_768 = await HybridRAGEngine.generate_embedding_768(
                item["texto_fragmento"]
            )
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
    curso_id: uuid.UUID | None = Query(default=None),
    asignatura_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None, max_length=120),
    solo_activos: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    rol_actual = (
        usuario.rol.nombre_rol.strip().upper()
        if usuario.rol and usuario.rol.nombre_rol
        else ""
    )
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)

    stmt = (
        select(DocumentoCurricular)
        .join(
            Asignatura, DocumentoCurricular.asignatura_id == Asignatura.asignatura_id
        )
        .join(Curso, Asignatura.curso_id == Curso.curso_id)
    )

    if cursos_permitidos is not None:
        if not cursos_permitidos:
            return []
        stmt = stmt.where(Curso.curso_id.in_(cursos_permitidos))

    if rol_actual in ("ESTUDIANTE", "APODERADO") or solo_activos:
        stmt = stmt.where(DocumentoCurricular.activo_rag == True)

    if curso_id is not None:
        stmt = stmt.where(Curso.curso_id == curso_id)

    if asignatura_id is not None:
        stmt = stmt.where(DocumentoCurricular.asignatura_id == asignatura_id)

    if q and q.strip():
        patron = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                DocumentoCurricular.titulo_guia.ilike(patron),
                DocumentoCurricular.objetivo_oa.ilike(patron),
                DocumentoCurricular.nombre_archivo.ilike(patron),
            )
        )

    stmt = (
        stmt.order_by(DocumentoCurricular.subido_en.desc())
        .offset(offset)
        .limit(limit)
    )

    res = await db.execute(stmt)
    docs = res.scalars().all()

    salida: list[DocumentoCurricularOut] = []
    for doc in docs:
        res_cnt = await db.execute(
            select(func.count(EmbeddingVectorial.embedding_id)).where(
                EmbeddingVectorial.documento_id == doc.documento_id
            )
        )
        total_chunks = int(res_cnt.scalar() or 0)
        item = DocumentoCurricularOut.model_validate(doc)
        item.total_chunks_vectorizados = total_chunks
        salida.append(item)
    return salida


@router.patch(
    "/documentos/{documento_id}",
    response_model=DocumentoCurricularOut,
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def actualizar_documento(
    documento_id: uuid.UUID,
    datos: DocumentoUpdate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(DocumentoCurricular).where(
            DocumentoCurricular.documento_id == documento_id
        )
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
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(DocumentoCurricular).where(
            DocumentoCurricular.documento_id == documento_id
        )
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


# 7. DESCARGA DE PDF PARA MODO OFFLINE-FIRST EN SQLITE
@router.get(
    "/documentos/{documento_id}/descargar", tags=["Sincronización Offline-First"]
)
async def descargar_guia_pdf(
    documento_id: uuid.UUID,
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(DocumentoCurricular, Asignatura.curso_id)
        .join(
            Asignatura, DocumentoCurricular.asignatura_id == Asignatura.asignatura_id
        )
        .where(DocumentoCurricular.documento_id == documento_id)
    )
    fila = res.first()
    if not fila:
        raise HTTPException(status_code=404, detail="Guía curricular no encontrada.")

    doc, curso_doc_id = fila
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    if cursos_permitidos is not None and curso_doc_id not in cursos_permitidos:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tienes acceso a guías de un curso en el que no estás matriculado.",
        )

    if not doc.ruta_servidor or not os.path.exists(doc.ruta_servidor):
        raise HTTPException(
            status_code=404,
            detail="El archivo físico del PDF no se encuentra en el servidor.",
        )

    return FileResponse(
        path=doc.ruta_servidor, filename=doc.nombre_archivo, media_type="application/pdf"
    )


# 8. CONSULTA AL TUTOR IA SOCRÁTICO Y MODO "AYÚDAME A AYUDAR"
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
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    if cursos_permitidos is not None and datos.curso_id not in cursos_permitidos:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tienes permiso para consultar asignaturas de un curso no asignado.",
        )

    res_asig = await db.execute(
        select(Asignatura).where(
            Asignatura.asignatura_id == datos.asignatura_id,
            Asignatura.curso_id == datos.curso_id,
        )
    )
    if not res_asig.scalar_one_or_none():
        raise HTTPException(
            status_code=404,
            detail="La asignatura no existe o no pertenece al curso seleccionado.",
        )

    modo_normalizado = datos.modo_consulta.strip().upper()
    hash_anonimo = generate_anonymous_session_hash(
        str(usuario.usuario_id), str(datos.curso_id)
    )

    es_seguro, estado_guardrail, msg_contencion = ChildSafetyGuardrails.validate_prompt(
        datos.pregunta
    )
    if not es_seguro:
        db.add(
            HistorialInteraccionRAG(
                curso_id=datos.curso_id,
                asignatura_id=datos.asignatura_id,
                hash_sesion_anon=hash_anonimo,
                modo_consulta=modo_normalizado,
                topico_detectado="FILTRO_GUARDRAIL",
                similitud_coseno=0.0,
                guardrail_status=estado_guardrail,
            )
        )
        await db.commit()
        return ConsultaRAGResponse(
            respuesta_tutor=msg_contencion,
            similitud_coseno_max=0.0,
            guardrail_status=estado_guardrail,
            motor_utilizado="GUARDRAIL_DETERMINISTA",
            fuentes_curriculares=[],
        )

    historial_dicts = [
        {"rol": turno.rol, "texto": turno.texto}
        for turno in datos.historial_chat[-6:]
    ]

    texto_busqueda = await HybridRAGEngine.build_retrieval_query(
        db=db,
        asignatura_id=datos.asignatura_id,
        pregunta_usuario=datos.pregunta,
        historial_chat=historial_dicts,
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
        db.add(
            HistorialInteraccionRAG(
                curso_id=datos.curso_id,
                asignatura_id=datos.asignatura_id,
                hash_sesion_anon=hash_anonimo,
                modo_consulta=modo_normalizado,
                topico_detectado="FUERA_DE_CONTEXTO_DOCENTE",
                similitud_coseno=max_sim,
                guardrail_status="BLOQUEADO_SIN_CONTEXTO",
            )
        )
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
        historial_chat=historial_dicts,
    )

    db.add(
        HistorialInteraccionRAG(
            curso_id=datos.curso_id,
            asignatura_id=datos.asignatura_id,
            hash_sesion_anon=hash_anonimo,
            modo_consulta=modo_normalizado,
            topico_detectado=topico_oa,
            similitud_coseno=max_sim,
            guardrail_status="APROBADO",
        )
    )
    await db.commit()

    fuentes: list[FuenteCurricularOut] = [
        FuenteCurricularOut(
            guia=str(c["titulo_guia"]),
            oa=str(c["objetivo_oa"]),
            pagina=int(c["pagina_origen"]),
            similitud=round(float(c["similitud"]), 3),
        )
        for c in chunks_relevantes
    ]

    return ConsultaRAGResponse(
        respuesta_tutor=respuesta_ia,
        similitud_coseno_max=round(max_sim, 4),
        guardrail_status="APROBADO",
        motor_utilizado=motor_usado,
        fuentes_curriculares=fuentes,
    )


# 9. AUDITORÍA ANÓNIMA Y KPI-03 PARA EL DOCENTE Y UTP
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
    total_consultas = int(res_total.scalar() or 0)

    res_aprobadas = await db.execute(
        select(func.count(HistorialInteraccionRAG.interaccion_id)).where(
            HistorialInteraccionRAG.curso_id == curso_id,
            HistorialInteraccionRAG.guardrail_status == "APROBADO",
        )
    )
    total_aprobadas = int(res_aprobadas.scalar() or 0)

    res_topicos = await db.execute(
        select(
            HistorialInteraccionRAG.topico_detectado,
            func.count(HistorialInteraccionRAG.interaccion_id).label("cantidad"),
        )
        .where(
            HistorialInteraccionRAG.curso_id == curso_id,
            HistorialInteraccionRAG.guardrail_status == "APROBADO",
        )
        .group_by(HistorialInteraccionRAG.topico_detectado)
        .order_by(func.count(HistorialInteraccionRAG.interaccion_id).desc())
    )

    tasa_exito_rag = (
        round((total_aprobadas / total_consultas * 100), 2)
        if total_consultas > 0
        else 100.0
    )

    return {
        "curso_id": str(curso_id),
        "total_interacciones_procesadas": total_consultas,
        "consultas_contextualizadas_exitosas": total_aprobadas,
        "kpi_03_tasa_precision_rag_porcentaje": tasa_exito_rag,
        "objetivos_aprendizaje_mas_consultados": {
            row.topico_detectado: row.cantidad for row in res_topicos.all()
        },
    }